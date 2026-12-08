import assert from "node:assert/strict";
import { test } from "node:test";
import { loadTs } from "./helpers/load-ts.mjs";

const { assetResponse } = loadTs(
  new URL("../apps/web/src/server/content/assetResponse.ts", import.meta.url),
);
const asset = {
  id: "0123456789abcdef0123",
  content: Buffer.from("image"),
  contentType: "image/png",
};

test("a request for the current asset version is cached immutably by browsers and the CDN", () => {
  const response = assetResponse(asset, "0123456789abcdef");
  assert.equal(
    response.headers.get("Cache-Control"),
    "public, max-age=31536000, immutable",
  );
});

test("withdrawn versions leave the shared CDN within a day while browsers keep them", () => {
  const response = assetResponse(asset, "0123456789abcdef");
  assert.equal(
    response.headers.get("CDN-Cache-Control"),
    "public, max-age=86400",
  );
});

test("unversioned or outdated requests get the current image under a short shared cache", () => {
  for (const version of [null, "outdatedversion0"]) {
    const cacheControl = assetResponse(asset, version).headers.get(
      "Cache-Control",
    );
    assert.match(cacheControl, /s-maxage=60\b/);
    assert.doesNotMatch(cacheControl, /immutable/);
  }
});

test("missing assets are cached briefly so repeated misses stay at the CDN", () => {
  const response = assetResponse(null, null);
  assert.equal(response.status, 404);
  assert.match(response.headers.get("Cache-Control"), /s-maxage=60\b/);
});
