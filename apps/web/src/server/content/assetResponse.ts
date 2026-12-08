import { assetVersion } from "@homepage/content/models";

const IMMUTABLE = "public, max-age=31536000, immutable";
// A withdrawn image must stop being served by the shared CDN within a day.
const CDN_IMMUTABLE = "public, max-age=86400";
// Unversioned and outdated URLs still reach the function, but at most once a minute per edge.
const SHORT_SHARED =
  "public, max-age=60, s-maxage=60, stale-while-revalidate=300";

/** Images are published by the worker; this path never resolves a Notion URL. */
export function assetResponse(
  asset: { id: string; content: Buffer; contentType: string } | null,
  requestedVersion: string | null,
) {
  if (!asset)
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": SHORT_SHARED },
    });
  const current = requestedVersion === assetVersion(asset.id);
  return new Response(new Uint8Array(asset.content), {
    headers: {
      "Content-Type": asset.contentType,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cache-Control": current ? IMMUTABLE : SHORT_SHARED,
      ...(current && { "CDN-Cache-Control": CDN_IMMUTABLE }),
    },
  });
}
