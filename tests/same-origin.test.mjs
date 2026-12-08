import assert from "node:assert/strict";
import { test } from "node:test";
import { loadTs } from "./helpers/load-ts.mjs";

const { isSameOrigin } = loadTs(
  new URL("../apps/web/src/server/api/sameOrigin.ts", import.meta.url),
);

const request = (headers) => ({ headers: new Headers(headers) });

test("a browser request from the public site is same-origin behind a proxy", () => {
  assert.equal(
    isSameOrigin(
      request({
        host: "fuerst.one",
        origin: "https://fuerst.one",
        "x-forwarded-proto": "https",
      }),
    ),
    true,
  );
  assert.equal(
    isSameOrigin(
      request({ host: "localhost:6888", origin: "http://localhost:6888" }),
    ),
    true,
  );
});

test("other sites, ports, schemes and missing origins are rejected", () => {
  for (const headers of [
    { host: "fuerst.one", origin: "https://evil.example" },
    { host: "fuerst.one", origin: "https://fuerst.one.evil.example" },
    { host: "localhost:6888", origin: "http://localhost:3000" },
    {
      host: "fuerst.one",
      origin: "http://fuerst.one",
      "x-forwarded-proto": "https",
    },
    { host: "fuerst.one" },
    { host: "fuerst.one", origin: "null" },
    { origin: "https://fuerst.one" },
  ])
    assert.equal(
      isSameOrigin(request(headers)),
      false,
      JSON.stringify(headers),
    );
});
