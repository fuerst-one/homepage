import assert from "node:assert/strict";
import { test } from "node:test";
const base = process.env.SEO_TEST_BASE_URL || "http://localhost:6888";

const PNG_SIGNATURE = "89504e470d0a1a0a";
const pngSize = (bytes) => {
  assert.equal(bytes.subarray(0, 8).toString("hex"), PNG_SIGNATURE);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
};
const getPng = async (path) => {
  const response = await fetch(`${base}${path}`);
  assert.equal(response.status, 200, `${path} must render`);
  assert.equal(response.headers.get("content-type"), "image/png");
  return pngSize(Buffer.from(await response.arrayBuffer()));
};

test("pages link the favicon, PNG icons, apple touch icon and web manifest", async () => {
  const body = await (await fetch(`${base}/en`)).text();
  assert.match(body, /<link rel="icon" href="\/favicon\.ico[^"]*"/);
  assert.match(
    body,
    /<link rel="icon" href="\/icon\/32[^"]*"[^>]*sizes="32x32"/,
  );
  assert.match(
    body,
    /<link rel="apple-touch-icon" href="\/apple-icon[^"]*"[^>]*sizes="180x180"/,
  );
  assert.match(body, /<link rel="manifest" href="\/manifest\.webmanifest"/);
});

test("icon routes render PNGs at their declared sizes", async () => {
  for (const size of [32, 192, 512])
    assert.deepEqual(await getPng(`/icon/${size}`), {
      width: size,
      height: size,
    });
  assert.deepEqual(await getPng("/apple-icon"), { width: 180, height: 180 });
});

test("favicon.ico is an icon file", async () => {
  const response = await fetch(`${base}/favicon.ico`);
  assert.equal(response.status, 200);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.readUInt16LE(2), 1, "ICO type");
  assert.ok(bytes.readUInt16LE(4) >= 3, "16, 32 and 48 px entries");
});

test("web manifest installs FUERST.ONE with home-screen and maskable icons", async () => {
  const response = await fetch(`${base}/manifest.webmanifest`);
  assert.equal(response.status, 200);
  const manifest = await response.json();
  assert.equal(manifest.name, "FUERST.ONE");
  assert.equal(manifest.short_name, "FUERST.ONE");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/en");
  for (const purpose of ["any", "maskable"])
    for (const size of [192, 512]) {
      const icon = manifest.icons.find(
        (entry) =>
          entry.purpose === purpose && entry.sizes === `${size}x${size}`,
      );
      assert.ok(icon, `${purpose} ${size} icon`);
      assert.deepEqual(await getPng(icon.src), { width: size, height: size });
    }
});
