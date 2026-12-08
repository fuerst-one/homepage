/**
 * Compares the browser's Origin with the Host the visitor requested. A
 * self-hosted Next.js server's own `nextUrl.origin` is its listening address
 * (http://0.0.0.0:3000), not the public site, so it cannot be used here.
 */
export function isSameOrigin({ headers }: Pick<Request, "headers">) {
  const origin = headers.get("origin");
  const host = headers.get("host");
  if (!origin || !host) return false;
  const protocol = headers.get("x-forwarded-proto")?.includes("https")
    ? "https:"
    : "http:";
  try {
    const url = new URL(origin);
    return url.host === host && url.protocol === protocol;
  } catch {
    return false;
  }
}
