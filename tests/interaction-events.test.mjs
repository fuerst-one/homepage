import assert from "node:assert/strict";
import { test } from "node:test";
import { loadTs } from "./helpers/load-ts.mjs";

const { parseInteraction, buildInteractionEvent } = loadTs(
  new URL(
    "../apps/web/src/server/analytics/interactionEvents.ts",
    import.meta.url,
  ),
);
const { buildPageView } = loadTs(
  new URL("../apps/web/src/server/analytics/pageView.ts", import.meta.url),
);
const { clickInteraction } = loadTs(
  new URL(
    "../apps/web/src/components/Analytics/InteractionTracker.tsx",
    import.meta.url,
  ),
);

const config = { websiteId: "site-1", saltSecret: "secret" };
const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const day = new Date("2026-11-26T10:00:00Z");

function request(path, headers = {}) {
  return {
    method: "POST",
    nextUrl: new URL(path, "https://fuerst.one"),
    headers: new Headers({
      "user-agent": browser,
      "x-real-ip": "203.0.113.7",
      referer: "https://fuerst.one/en/projects?facet=ai",
      ...headers,
    }),
  };
}

test("only known click events with well-formed data are accepted", () => {
  assert.deepEqual(
    parseInteraction({
      name: "outbound",
      data: { url: "https://github.com/fuerst-one?tab=repositories#top" },
    }),
    { name: "outbound", data: { url: "https://github.com/fuerst-one" } },
  );
  assert.deepEqual(
    parseInteraction({ name: "download", data: { file: "png" } }),
    { name: "download", data: { file: "png" } },
  );
  assert.deepEqual(
    parseInteraction({ name: "explorer-used", data: { demo: "explorer" } }),
    { name: "explorer-used", data: { demo: "explorer" } },
  );
  for (const input of [
    null,
    "outbound",
    { name: "enquiry-sent" },
    { name: "outbound", data: { url: "javascript:alert(1)" } },
    { name: "outbound", data: { url: "https://x.dev/" + "a".repeat(300) } },
    { name: "download", data: { file: "../etc/passwd" } },
    { name: "explorer-used", data: { demo: "anything" } },
    { name: "outbound", data: { url: "https://github.com", extra: 1 } },
  ])
    assert.equal(parseInteraction(input), null, JSON.stringify(input));
});

test("an interaction joins the page view's session on the referring page", () => {
  const send = buildInteractionEvent(
    request("/api/analytics/events"),
    { name: "outbound", data: { url: "https://github.com/fuerst-one" } },
    config,
    day,
  );
  const pageView = buildPageView(
    {
      method: "GET",
      nextUrl: new URL("https://fuerst.one/en/projects"),
      headers: new Headers({
        "user-agent": browser,
        "x-real-ip": "203.0.113.7",
        "sec-fetch-dest": "document",
      }),
    },
    config,
    day,
  );
  assert.deepEqual(send.payload, {
    website: "site-1",
    hostname: "fuerst.one",
    url: "/en/projects",
    name: "outbound",
    data: { url: "https://github.com/fuerst-one" },
    salt: pageView.payload.salt,
  });
  assert.deepEqual(send.headers, { "user-agent": browser });
});

test("enquiry-sent carries the enquiry's offering, never its content", () => {
  const send = buildInteractionEvent(
    request("/api/enquiries", { referer: "https://fuerst.one/de/contact" }),
    {
      name: "enquiry-sent",
      data: {
        source: "service",
        service: "ai-automation",
        offer: "assessment",
        intent: "production",
      },
    },
    config,
    day,
  );
  assert.equal(send.payload.name, "enquiry-sent");
  assert.equal(send.payload.url, "/de/contact");
  assert.deepEqual(send.payload.data, {
    source: "service",
    service: "ai-automation",
    offer: "assessment",
    intent: "production",
  });
});

test("enquiry progress events accept only the enquiry's offering selection", () => {
  assert.deepEqual(
    parseInteraction({
      name: "enquiry-started",
      data: {
        source: "service",
        service: "product-interfaces",
        offer: "review",
      },
    }),
    {
      name: "enquiry-started",
      data: {
        source: "service",
        service: "product-interfaces",
        offer: "review",
      },
    },
  );
  assert.deepEqual(
    parseInteraction({ name: "enquiry-reviewed", data: { intent: "team" } }),
    { name: "enquiry-reviewed", data: { intent: "team" } },
  );
  assert.deepEqual(parseInteraction({ name: "enquiry-started", data: {} }), {
    name: "enquiry-started",
    data: {},
  });
  for (const input of [
    { name: "enquiry-started", data: { service: "anything" } },
    {
      name: "enquiry-started",
      data: { service: "ai-products", offer: "review" },
    },
    { name: "enquiry-reviewed", data: { intent: "hack" } },
    { name: "enquiry-reviewed", data: { email: "a@b.c" } },
    { name: "enquiry-started", data: { projectId: "homebears" } },
  ])
    assert.equal(parseInteraction(input), null, JSON.stringify(input));
});

test("email and call-to-action clicks are accepted with fixed data only", () => {
  assert.deepEqual(parseInteraction({ name: "email-click", data: {} }), {
    name: "email-click",
  });
  assert.deepEqual(parseInteraction({ name: "email-click" }), {
    name: "email-click",
  });
  for (const cta of ["enquiry", "offer", "collaboration"])
    assert.deepEqual(parseInteraction({ name: "cta-click", data: { cta } }), {
      name: "cta-click",
      data: { cta },
    });
  for (const input of [
    { name: "email-click", data: { to: "hello@example.com" } },
    { name: "cta-click", data: { cta: "anything" } },
    { name: "cta-click", data: {} },
  ])
    assert.equal(parseInteraction(input), null, JSON.stringify(input));
});

test("interactions are not counted without a page, a browser or with GPC", () => {
  const event = { name: "download", data: { file: "png" } };
  const built = (headers) =>
    buildInteractionEvent(
      request("/api/analytics/events", headers),
      event,
      config,
      day,
    );
  assert.equal(built({ referer: "https://evil.example/en" }), null);
  assert.equal(built({ referer: "https://fuerst.one/api/projects" }), null);
  assert.equal(built({ referer: "" }), null);
  assert.equal(built({ "user-agent": "" }), null);
  assert.equal(built({ "sec-gpc": "1" }), null);
});

test("clicks on outbound and download links become interactions", () => {
  const click = (href, download = "") =>
    clickInteraction({ href, download }, "fuerst.one");
  assert.deepEqual(click("https://github.com/fuerst-one?tab=stars"), {
    name: "outbound",
    data: { url: "https://github.com/fuerst-one" },
  });
  assert.deepEqual(click("blob:https://fuerst.one/1234", "plasma-2026.PNG"), {
    name: "download",
    data: { file: "png" },
  });
  assert.equal(click("https://fuerst.one/en/contact"), null);
  assert.deepEqual(click("mailto:hello@example.com?subject=Hi"), {
    name: "email-click",
  });
  assert.equal(click("https://fuerst.one/en", "no-extension"), null);
});

test("marked call-to-action links become cta clicks", () => {
  const click = (href, cta) =>
    clickInteraction(
      { href, download: "", dataset: { analyticsCta: cta } },
      "fuerst.one",
    );
  assert.deepEqual(
    click("https://fuerst.one/en/contact?source=service", "enquiry"),
    { name: "cta-click", data: { cta: "enquiry" } },
  );
  assert.deepEqual(
    click("https://fuerst.one/en/services/ai-automation/assessment", "offer"),
    { name: "cta-click", data: { cta: "offer" } },
  );
  assert.equal(click("https://fuerst.one/en/contact", "unknown"), null);
});

test("analytics beacons use their own rate-limit budget", () => {
  const { checkRateLimit, RATE_LIMIT_PER_MINUTE } = loadTs(
    new URL("../apps/web/src/server/api/rateLimit.ts", import.meta.url),
  );
  const visitor = {
    headers: new Headers({ "x-real-ip": "198.51.100.9" }),
  };
  for (let i = 0; i < RATE_LIMIT_PER_MINUTE; i++)
    checkRateLimit(visitor, "analytics");
  assert.equal(checkRateLimit(visitor, "analytics").allowed, false);
  assert.equal(checkRateLimit(visitor).allowed, true);
});

test("a client-supplied X-Forwarded-For cannot buy a fresh rate-limit budget", () => {
  const { checkRateLimit, RATE_LIMIT_PER_MINUTE } = loadTs(
    new URL("../apps/web/src/server/api/rateLimit.ts", import.meta.url),
  );
  const spoofed = (n) => ({
    headers: new Headers({
      "x-real-ip": "198.51.100.10",
      "x-forwarded-for": `192.0.2.${n}`,
    }),
  });
  for (let i = 0; i < RATE_LIMIT_PER_MINUTE; i++)
    checkRateLimit(spoofed(i), "spoof");
  assert.equal(checkRateLimit(spoofed(99), "spoof").allowed, false);
});

test("project, gallery, filter and search events accept only fixed shapes", () => {
  const accepted = [
    { name: "project-viewed", data: { project: "homebears", via: "dialog" } },
    {
      name: "project-viewed",
      data: { project: "homebears", via: "case-study" },
    },
    {
      name: "gallery-used",
      data: { project: "homebears", action: "fullscreen" },
    },
    { name: "filter-applied", data: { filter: "industries:Fintech" } },
    { name: "filter-applied", data: { filter: "lens:scale" } },
    { name: "search-used", data: { area: "projects", results: "1-5" } },
    { name: "search-used", data: { area: "meaning", results: "0" } },
  ];
  for (const input of accepted)
    assert.deepEqual(parseInteraction(input), input, JSON.stringify(input));
  for (const input of [
    { name: "project-viewed", data: { project: "home bears", via: "dialog" } },
    { name: "project-viewed", data: { project: "homebears", via: "email" } },
    { name: "gallery-used", data: { project: "homebears", action: "zoom" } },
    { name: "filter-applied", data: { filter: "x".repeat(201) } },
    { name: "search-used", data: { area: "projects", results: "7" } },
    {
      name: "search-used",
      data: { area: "projects", results: "0", query: "Alex" },
    },
  ])
    assert.equal(parseInteraction(input), null, JSON.stringify(input));
});

test("project and filter events must name real projects, terms and lenses", () => {
  const { resolveCatalogInteraction } = loadTs(
    new URL(
      "../apps/web/src/server/analytics/interactionEvents.ts",
      import.meta.url,
    ),
  );
  const catalog = {
    projects: [{ id: "homebears", name: "Homebears", href: "/", terms: [] }],
    terms: [
      { id: "industries:Fintech", facet: "industries", value: "Fintech" },
    ],
  };
  const resolve = (interaction) =>
    resolveCatalogInteraction(interaction, catalog);
  assert.deepEqual(
    resolve({
      name: "project-viewed",
      data: { project: "homebears", via: "page" },
    }),
    {
      name: "project-viewed",
      data: { project: "homebears", title: "Homebears", via: "page" },
    },
  );
  assert.deepEqual(
    resolve({
      name: "gallery-used",
      data: { project: "homebears", action: "fullscreen" },
    }),
    {
      name: "gallery-used",
      data: { project: "homebears", title: "Homebears", action: "fullscreen" },
    },
  );
  assert.equal(
    resolve({
      name: "gallery-used",
      data: { project: "unknown", action: "browse" },
    }),
    null,
  );
  const filter = {
    name: "filter-applied",
    data: { filter: "industries:Fintech" },
  };
  assert.deepEqual(resolve(filter), filter);
  for (const unknown of ["industries:Alex Smith", "lens:anything"])
    assert.equal(
      resolve({ name: "filter-applied", data: { filter: unknown } }),
      null,
    );
  assert.deepEqual(
    resolve({ name: "filter-applied", data: { filter: "lens:product" } }),
    { name: "filter-applied", data: { filter: "lens:product" } },
  );
  const search = {
    name: "search-used",
    data: { area: "landing", results: "6+" },
  };
  assert.equal(resolve(search), search);
});

test("a beacon cannot supply its own project title", () => {
  assert.equal(
    parseInteraction({
      name: "project-viewed",
      data: { project: "homebears", via: "page", title: "Spoofed" },
    }),
    null,
  );
});

test("search results are reported as coarse buckets", () => {
  const { resultBucket } = loadTs(
    new URL("../apps/web/src/lib/analyticsEvents.ts", import.meta.url),
  );
  assert.deepEqual([0, 1, 5, 6, 40].map(resultBucket), [
    "0",
    "1-5",
    "1-5",
    "6+",
    "6+",
  ]);
});
