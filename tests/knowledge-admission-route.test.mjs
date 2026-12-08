import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { loadTs } from "./helpers/load-ts.mjs";

function route(
  name,
  admit,
  healthy = true,
  text = "Relevant projects?",
  { allowance = true } = {},
) {
  const calls = [];
  const rawRequests = [];
  const privacy = loadTs(
    new URL("../apps/web/src/lib/knowledgeConsent.ts", import.meta.url),
  );
  const fallback = { answer: "Browse projects.", sources: [], actions: [] };
  class KnowledgeQuotaError extends Error {}
  const dependencies = {
    "next/server": {
      NextResponse: { json: (body, options) => Response.json(body, options) },
      after: () => calls.push("probe-scheduled"),
    },
    "@homepage/content/knowledge": loadTs(
      new URL("../packages/content/src/knowledge.ts", import.meta.url),
    ),
    "@/lib/knowledgeConsent": privacy,
    "@/server/api/sameOrigin": loadTs(
      new URL("../apps/web/src/server/api/sameOrigin.ts", import.meta.url),
    ),
    "@/server/siteFeatures": {
      getSiteFeatures: () => ({ assistantEnabled: true }),
    },
    "@homepage/knowledge/usage": { KnowledgeQuotaError },
    "@homepage/knowledge/policy": { recordKnowledgeAdmission: async () => {} },
    "@/server/knowledge/admission": {
      getKnowledgeAdmission: async () => {
        calls.push("admission");
        return { allowed: admit, retryAt: Date.now() + 60000 };
      },
      knowledgeClientAddress: () => "local",
      hasKnowledgeAllowance: async () => {
        calls.push("allowance");
        return allowance;
      },
    },
  };
  for (const prefix of ["../../../", "../../../../"]) {
    dependencies[`${prefix}lib/knowledgeFallback`] = {
      knowledgeFallback: () => fallback,
    };
    dependencies[`${prefix}server/knowledge/chat`] = {
      answerKnowledge: async (...args) => {
        if (!allowance) throw new KnowledgeQuotaError("allowance reached");
        calls.push("paid");
        rawRequests.push(args);
        return fallback;
      },
    };
    dependencies[`${prefix}server/knowledge/availability`] = {
      knowledgeAvailability: () => ({
        status: () => ({ available: healthy, verified: healthy, retryAt: 0 }),
        run: async (work, fallback, shouldTrip) => {
          try {
            return await work(new AbortController().signal);
          } catch (error) {
            shouldTrip(error);
            return fallback();
          }
        },
      }),
      probeKnowledgeServices: async () => {},
    };
  }
  const exports = {};
  const source = readFileSync(
    new URL(`../apps/web/src/app/api/assistant/${name}`, import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  new Function("exports", "require", outputText)(exports, (name) => {
    assert.ok(dependencies[name], `Unexpected import ${name}`);
    return dependencies[name];
  });
  const request = new Request("https://example.test/api/assistant", {
    method: "POST",
    headers: {
      host: "example.test",
      origin: "https://example.test",
      "x-forwarded-proto": "https",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      message: text,
      locale: "en",
      consent: {
        version: privacy.KNOWLEDGE_CONSENT_VERSION,
        decidedAt: Date.now(),
        allowed: true,
        remember: false,
      },
    }),
  });
  request.nextUrl = new URL(request.url);
  return { exports, request, calls, rawRequests };
}
test("assistant forwards original submitted whitespace for raw storage without changing retrieval", async () => {
  const text = "  Relevant   projects?\n";
  const { exports, request, rawRequests } = route("route.ts", true, true, text);
  assert.equal((await exports.POST(request)).status, 200);
  assert.equal(rawRequests[0][0], text.trim());
  assert.equal(rawRequests[0][5], text);
});
test("excluded direct POSTs use local fallback without paid calls or probes", async () => {
  const { exports, request, calls } = route("route.ts", false);
  const result = await (await exports.POST(request)).json();
  assert.equal(result.mode, "fallback");
  assert.equal(result.availability.available, false);
  assert.equal(result.availability.eligible, false);
  assert.deepEqual(calls, ["admission"]);
});
test("excluded status checks cannot initiate paid recovery probes", async () => {
  process.env.KNOWLEDGE_DATABASE_URL = "postgres://localhost/test";
  process.env.OPENROUTER_API_KEY = "fixture";
  const { exports, calls } = route("status/route.ts", false);
  const result = await (
    await exports.GET(new Request("https://example.test/api/assistant/status"))
  ).json();
  assert.equal(result.available, false);
  assert.equal(result.eligible, false);
  assert.deepEqual(calls, ["admission"]);
});
test("selected direct POSTs dispatch only after admission", async () => {
  const { exports, request, calls } = route("route.ts", true);
  const result = await (await exports.POST(request)).json();
  assert.equal(result.mode, "answer");
  assert.deepEqual(calls, ["admission", "paid"]);
});

for (const healthy of [true, false]) {
  test(`selected status reports eligibility independently of service health (${healthy})`, async () => {
    process.env.KNOWLEDGE_DATABASE_URL = "postgres://localhost/test";
    process.env.OPENROUTER_API_KEY = "fixture";
    const { exports } = route("status/route.ts", true, healthy);
    const result = await (
      await exports.GET(
        new Request("https://example.test/api/assistant/status"),
      )
    ).json();
    assert.equal(result.eligible, true);
    assert.ok(result.eligibleUntil > Date.now());
    assert.equal(result.available, healthy);
  });
}

for (const healthy of [true, false]) {
  test(`selected status reports AI unavailable while the allowance is used up, without a paid probe (${healthy})`, async () => {
    process.env.KNOWLEDGE_DATABASE_URL = "postgres://localhost/test";
    process.env.OPENROUTER_API_KEY = "fixture";
    const { exports, calls } = route("status/route.ts", true, healthy, "", {
      allowance: false,
    });
    const result = await (
      await exports.GET(
        new Request("https://example.test/api/assistant/status"),
      )
    ).json();
    assert.equal(result.eligible, true);
    assert.ok(result.eligibleUntil > Date.now());
    assert.equal(result.available, false);
    assert.equal(result.verified, false);
    assert.ok(result.retryAt > Date.now());
    assert.deepEqual(calls, ["admission", "allowance"]);
  });
}
test("a question refused by the allowance tells the browser that AI is unavailable", async () => {
  const { exports, request } = route("route.ts", true, true, undefined, {
    allowance: false,
  });
  const result = await (await exports.POST(request)).json();
  assert.equal(result.mode, "fallback");
  assert.equal(result.availability.available, false);
  assert.equal(result.availability.verified, false);
  assert.ok(result.availability.retryAt > Date.now());
});

function clientAddress(nodeEnv, headers) {
  const { outputText } = ts.transpileModule(
    readFileSync(
      new URL("../apps/web/src/server/knowledge/admission.ts", import.meta.url),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  );
  const exports = {};
  const dependencies = {
    "node:crypto": {},
    "next/server": { after: () => {} },
    "@homepage/knowledge/policy": {},
    "@homepage/knowledge/usage": {},
    "@/server/api/rateLimit": loadTs(
      new URL("../apps/web/src/server/api/rateLimit.ts", import.meta.url),
    ),
  };
  new Function("exports", "require", outputText)(exports, (name) => {
    assert.ok(dependencies[name], `Unexpected import ${name}`);
    return dependencies[name];
  });
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = nodeEnv;
  try {
    return exports.knowledgeClientAddress(
      new Request("https://fuerst.one/api/assistant", { headers }),
    );
  } finally {
    process.env.NODE_ENV = previous;
  }
}

test("the assistant identifies visitors by the proxy-set address only", () => {
  assert.equal(
    clientAddress("production", {
      "x-real-ip": "203.0.113.7",
      "x-forwarded-for": "192.0.2.1",
    }),
    "203.0.113.7",
  );
  assert.equal(
    clientAddress("production", { "x-forwarded-for": "192.0.2.1" }),
    null,
  );
  assert.equal(clientAddress("development", {}), "local");
});
