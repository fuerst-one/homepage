import { createHmac } from "node:crypto";
import { getClientIp } from "../api/rateLimit";
import type { AnalyticsConfig, UmamiSend } from "./umami";

type PageRequest = Pick<Request, "method" | "headers"> & { nextUrl: URL };

const PAGE_PATH = /^\/(en|de)(\/[^.]*)?$/;
const UTM_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
];
const LANGUAGE_TAG = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i;
const COUNTRY = /^[A-Z]{2}$/;
// Temporary: scrapers posing as browsers pass Umami's user-agent bot check, so
// we record browser-set headers to find a signal that tells them apart.
const FINGERPRINT_HEADERS = [
  "accept",
  "accept-encoding",
  "priority",
  "sec-ch-ua",
  "sec-ch-ua-mobile",
  "sec-ch-ua-platform",
  "sec-fetch-dest",
  "sec-fetch-mode",
  "sec-fetch-site",
  "sec-fetch-user",
  "upgrade-insecure-requests",
];
const FINGERPRINT_VALUE_LENGTH = 200;
const PAGE_PATH_MAX_LENGTH = 200;
const BARE_PATH = /^[A-Za-z0-9/_-]+$/;

/**
 * Full page loads only. Client navigations often reuse a prefetched page and
 * never reach the server, so the browser reports all of them as beacons instead.
 */
function isPageLoad({ method, nextUrl: url, headers }: PageRequest) {
  if (method !== "GET" || !isPagePath(url.pathname)) return false;
  if (
    headers.has("next-router-prefetch") ||
    headers.get("sec-purpose")?.includes("prefetch") ||
    headers.get("purpose") === "prefetch"
  )
    return false;
  return headers.get("sec-fetch-dest") === "document";
}

function campaignQuery(url: URL) {
  const kept = new URLSearchParams();
  for (const name of UTM_PARAMS) {
    const value = url.searchParams.get(name);
    if (value) kept.set(name, value);
  }
  const query = kept.toString();
  return query ? `?${query}` : "";
}

function externalReferrerOrigin(referer: string | null, ownHost: string) {
  if (!referer) return undefined;
  try {
    const { protocol, host } = new URL(referer);
    if (!["http:", "https:"].includes(protocol) || host === ownHost)
      return undefined;
    return `${protocol}//${host}/`;
  } catch {
    return undefined;
  }
}

function primaryLanguage(acceptLanguage: string | null) {
  const tag = acceptLanguage?.split(",")[0]?.split(";")[0]?.trim();
  return tag && tag.length <= 35 && LANGUAGE_TAG.test(tag) ? tag : undefined;
}

function headerFingerprint(headers: Headers) {
  const fingerprint: Record<string, string> = {};
  for (const name of FINGERPRINT_HEADERS) {
    const value = headers.get(name);
    if (value) fingerprint[name] = value.slice(0, FINGERPRINT_VALUE_LENGTH);
  }
  // Names only, and no x-* names: those carry proxy and IP details, not browser behaviour.
  const names = [...headers.keys()].filter((name) => !name.startsWith("x-"));
  fingerprint["header-names"] = names
    .join(",")
    .slice(0, FINGERPRINT_VALUE_LENGTH);
  return fingerprint;
}

function dailyVisitorSalt(
  secret: string,
  ip: string,
  userAgent: string,
  now: Date,
) {
  const day = now.toISOString().slice(0, 10);
  return createHmac("sha256", secret)
    .update(`${day}|${ip}|${userAgent}`)
    .digest("hex");
}

type VisitorRequest = Pick<Request, "headers">;
type SaltConfig = Pick<AnalyticsConfig, "saltSecret">;

export const isPagePath = (pathname: string) => PAGE_PATH.test(pathname);

/**
 * The daily salt and forwarded headers that put a visitor's page views and
 * interactions into one Umami session. Null when the visit must not be counted.
 */
export function visitorIdentity(
  request: VisitorRequest,
  config: SaltConfig,
  now: Date,
): { salt: string; headers: Record<string, string> } | null {
  const { headers } = request;
  const userAgent = headers.get("user-agent");
  if (!userAgent || headers.get("sec-gpc") === "1") return null;
  const country = headers.get("x-vercel-ip-country");
  return {
    salt: dailyVisitorSalt(
      config.saltSecret,
      getClientIp(request),
      userAgent,
      now,
    ),
    headers: {
      "user-agent": userAgent,
      ...(country &&
        COUNTRY.test(country) && { "x-vercel-ip-country": country }),
    },
  };
}

/** Returns null for anything that is not a counted page view. */
export function buildPageView(
  request: PageRequest,
  config: Pick<AnalyticsConfig, "websiteId" | "saltSecret">,
  now = new Date(),
): UmamiSend | null {
  const visitor = visitorIdentity(request, config, now);
  if (!visitor || !isPageLoad(request)) return null;

  const { nextUrl: url, headers } = request;
  const referrer = externalReferrerOrigin(headers.get("referer"), url.host);
  const language = primaryLanguage(headers.get("accept-language"));
  return {
    payload: {
      website: config.websiteId,
      hostname: url.hostname,
      url: url.pathname + campaignQuery(url),
      ...(referrer && { referrer }),
      ...(language && { language }),
      data: headerFingerprint(headers),
      salt: visitor.salt,
    },
    headers: visitor.headers,
  };
}

/** The path of a client navigation beacon; null unless it is a bare page path. */
export function parsePageViewBeacon(input: unknown): string | null {
  if (typeof input !== "object" || input === null || Array.isArray(input))
    return null;
  const { type, path, ...rest } = input as Record<string, unknown>;
  if (type !== "pageview" || Object.keys(rest).length) return null;
  return typeof path === "string" &&
    path.length <= PAGE_PATH_MAX_LENGTH &&
    BARE_PATH.test(path) &&
    isPagePath(path)
    ? path
    : null;
}

/** A page view the browser reported after a client navigation. */
export function buildClientPageView(
  request: VisitorRequest & { nextUrl: URL },
  path: string,
  config: Pick<AnalyticsConfig, "websiteId" | "saltSecret">,
  now = new Date(),
): UmamiSend | null {
  const visitor = visitorIdentity(request, config, now);
  if (!visitor) return null;
  const language = primaryLanguage(request.headers.get("accept-language"));
  return {
    payload: {
      website: config.websiteId,
      hostname: request.nextUrl.hostname,
      url: path,
      ...(language && { language }),
      salt: visitor.salt,
    },
    headers: visitor.headers,
  };
}
