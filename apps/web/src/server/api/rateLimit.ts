import { NextRequest, NextResponse } from "next/server";

export const RATE_LIMIT_PER_MINUTE = 30;
const WINDOW_MS = 60_000;

type Bucket = { count: number; resetAt: number };

// Per-process token bucket. Sufficient for accidental loops; not a defense
// against adversarial load.
const buckets = new Map<string, Bucket>();

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
};

// Traefik discards client-sent X-Real-IP and sets it to the connecting address;
// X-Forwarded-For can carry entries the visitor wrote themselves.
export const getClientIp = ({ headers }: Pick<Request, "headers">) =>
  headers.get("x-real-ip");

const evaluate = (ip: string): RateLimitResult => {
  const now = Date.now();
  const bucket = buckets.get(ip);

  if (!bucket || bucket.resetAt <= now) {
    const fresh: Bucket = { count: 1, resetAt: now + WINDOW_MS };
    buckets.set(ip, fresh);
    pruneIfNeeded(now);
    return {
      allowed: true,
      limit: RATE_LIMIT_PER_MINUTE,
      remaining: RATE_LIMIT_PER_MINUTE - 1,
      resetAt: fresh.resetAt,
      retryAfterSeconds: 0,
    };
  }

  if (bucket.count >= RATE_LIMIT_PER_MINUTE) {
    return {
      allowed: false,
      limit: RATE_LIMIT_PER_MINUTE,
      remaining: 0,
      resetAt: bucket.resetAt,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  bucket.count += 1;
  return {
    allowed: true,
    limit: RATE_LIMIT_PER_MINUTE,
    remaining: RATE_LIMIT_PER_MINUTE - bucket.count,
    resetAt: bucket.resetAt,
    retryAfterSeconds: 0,
  };
};

let lastPruneAt = 0;
const PRUNE_INTERVAL_MS = 5 * 60_000;

const pruneIfNeeded = (now: number) => {
  if (now - lastPruneAt < PRUNE_INTERVAL_MS) return;
  lastPruneAt = now;
  for (const [ip, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(ip);
  }
};

/** A named budget keeps high-volume callers from using up the shared API budget. */
export const checkRateLimit = (
  request: Pick<NextRequest, "headers">,
  budget = "api",
): RateLimitResult => {
  return evaluate(`${budget}|${getClientIp(request) ?? "unknown"}`);
};

export const buildRateLimitedResponse = (
  result: RateLimitResult,
): NextResponse => {
  const body = {
    error: "rate_limit",
    message: `Rate limit exceeded (${RATE_LIMIT_PER_MINUTE} requests/minute). Retry in ${result.retryAfterSeconds}s.`,
    retryAfter: result.retryAfterSeconds,
  };
  return NextResponse.json(body, {
    status: 429,
    headers: {
      "Retry-After": String(result.retryAfterSeconds),
      "X-RateLimit-Limit": String(result.limit),
      "X-RateLimit-Remaining": "0",
      "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
    },
  });
};
