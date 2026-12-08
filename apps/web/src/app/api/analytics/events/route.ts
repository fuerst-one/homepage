import { after, NextRequest } from "next/server";
import { checkRateLimit } from "../../../../server/api/rateLimit";
import {
  buildInteractionEvent,
  resolveCatalogInteraction,
  namesCatalogEntry,
  parseInteraction,
} from "../../../../server/analytics/interactionEvents";
import { getProfileCatalog } from "../../../../server/content/getProfileCatalog";
import type { BeaconInteraction } from "../../../../lib/analyticsEvents";
import {
  buildClientPageView,
  parsePageViewBeacon,
} from "../../../../server/analytics/pageView";
import {
  getAnalyticsConfig,
  sendToUmami,
} from "../../../../server/analytics/umami";
import { isSameOrigin } from "@/server/api/sameOrigin";

export const runtime = "nodejs";
const MAX_BODY_LENGTH = 1024;
const CATALOG_TTL_MS = 5 * 60_000;

let catalog: {
  at: number;
  value: ReturnType<typeof getProfileCatalog>;
} | null = null;
/** Project and filter beacons are frequent; the catalog changes only on publish. */
function cachedCatalog() {
  if (!catalog || Date.now() - catalog.at > CATALOG_TTL_MS) {
    const value = getProfileCatalog();
    catalog = { at: Date.now(), value };
    value.catch(() => (catalog = null));
  }
  return catalog.value;
}

async function countable(interaction: BeaconInteraction) {
  if (!namesCatalogEntry(interaction)) return interaction;
  try {
    return resolveCatalogInteraction(interaction, await cachedCatalog());
  } catch {
    return null;
  }
}

const reply = (status: number) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/** Stops reading as soon as the limit is passed; null means too large. */
async function readLimitedBody(request: NextRequest) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    length += value.byteLength;
    if (length > MAX_BODY_LENGTH) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return reply(403);
  if (!checkRateLimit(request, "analytics").allowed) return reply(429);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return reply(415);
  const body = await readLimitedBody(request);
  if (body === null) return reply(413);
  let input: unknown;
  try {
    input = JSON.parse(body);
  } catch {
    return reply(400);
  }
  const pagePath = parsePageViewBeacon(input);
  const interaction = pagePath ? null : parseInteraction(input);
  if (!pagePath && !interaction) return reply(400);

  const config = getAnalyticsConfig();
  if (!config) return reply(204);
  if (pagePath) {
    const view = buildClientPageView(request, pagePath, config);
    if (view) after(() => sendToUmami(config, view));
  } else if (interaction) {
    const receivedAt = new Date();
    after(async () => {
      const resolved = await countable(interaction);
      const send =
        resolved &&
        buildInteractionEvent(request, resolved, config, receivedAt);
      if (send) await sendToUmami(config, send);
    });
  }
  return reply(204);
}
