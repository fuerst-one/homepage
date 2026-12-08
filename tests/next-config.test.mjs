import assert from "node:assert/strict";
import { test } from "node:test";

import nextConfig from "../apps/web/next.config.mjs";

test("leaves response compression to the reverse proxy so it can serve brotli", () => {
  assert.equal(nextConfig.compress, false);
});

test("tells browsers to keep using HTTPS on every path", async () => {
  const rules = await nextConfig.headers();
  const everyPath = rules.find((rule) => rule.source === "/:path*");

  assert.deepEqual(
    everyPath?.headers.find(
      (header) => header.key === "Strict-Transport-Security",
    ),
    { key: "Strict-Transport-Security", value: "max-age=63072000" },
  );
});
