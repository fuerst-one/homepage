import {
  parseEnquiryEventData,
  type EnquiryEventData,
} from "@homepage/content/enquiry";
import type { ProfileCatalog } from "@homepage/content/visitorProfile";
import {
  GALLERY_ACTIONS,
  PROJECT_VIEW_SOURCES,
  RESULT_BUCKETS,
  SEARCH_AREAS,
  isCtaKind,
  type BeaconInteraction,
} from "../../lib/analyticsEvents";
import { SPACE_RECIPES } from "../../components/ExperienceAtlas/spaceTypes";
import { isPagePath, visitorIdentity } from "./pageView";
import type { AnalyticsConfig, UmamiSend } from "./umami";

/** Only the server reports these, so the beacon endpoint never accepts them. */
type ServerInteraction = { name: "enquiry-sent"; data: EnquiryEventData };
type ProjectInteraction = Extract<
  BeaconInteraction,
  { name: "project-viewed" | "gallery-used" }
>;
/** The server adds the project's public title so Umami lists readable names. */
type TitledProjectInteraction = {
  [Name in ProjectInteraction["name"]]: {
    name: Name;
    data: Extract<ProjectInteraction, { name: Name }>["data"] & {
      title: string;
    };
  };
}[ProjectInteraction["name"]];
export type Interaction =
  BeaconInteraction | ServerInteraction | TitledProjectInteraction;

const URL_MAX_LENGTH = 200;
const PROJECT_ID = /^[a-zA-Z0-9-]{1,100}$/;
const FILTER_MAX_LENGTH = 200;
const EXPLORER_LENSES = new Set<string>([
  ...SPACE_RECIPES.map((recipe) => recipe.id),
  "scale",
]);
const FILE_TYPE = /^[a-z0-9]{1,8}$/;

type InteractionRequest = Pick<Request, "headers"> & { nextUrl: URL };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const hasOnlyKey = (data: Record<string, unknown>, key: string) =>
  Object.keys(data).length === 1 && typeof data[key] === "string";

const hasOnlyKeys = (data: Record<string, unknown>, ...keys: string[]) =>
  Object.keys(data).length === keys.length &&
  keys.every((key) => typeof data[key] === "string");

const oneOf = <T extends string>(values: readonly T[], value: unknown) =>
  values.includes(value as T) ? (value as T) : null;

/** Origin and path only: queries and fragments can carry personal data. */
function outboundDestination(href: string) {
  try {
    const { protocol, origin, pathname } = new URL(href);
    if (protocol !== "https:" && protocol !== "http:") return null;
    const destination = origin + pathname;
    return destination.length <= URL_MAX_LENGTH ? destination : null;
  } catch {
    return null;
  }
}

export function parseInteraction(input: unknown): BeaconInteraction | null {
  if (!isRecord(input)) return null;
  const { name, data = {} } = input;
  if (!isRecord(data)) return null;
  if (name === "email-click")
    return Object.keys(data).length === 0 ? { name } : null;
  if (name === "cta-click" && hasOnlyKey(data, "cta"))
    return isCtaKind(data.cta) ? { name, data: { cta: data.cta } } : null;
  if (name === "enquiry-started" || name === "enquiry-reviewed") {
    const offering = parseEnquiryEventData(data);
    return offering ? { name, data: offering } : null;
  }
  if (name === "project-viewed" && hasOnlyKeys(data, "project", "via")) {
    const via = oneOf(PROJECT_VIEW_SOURCES, data.via);
    const project = data.project as string;
    return via && PROJECT_ID.test(project)
      ? { name, data: { project, via } }
      : null;
  }
  if (name === "gallery-used" && hasOnlyKeys(data, "project", "action")) {
    const action = oneOf(GALLERY_ACTIONS, data.action);
    const project = data.project as string;
    return action && PROJECT_ID.test(project)
      ? { name, data: { project, action } }
      : null;
  }
  if (name === "filter-applied" && hasOnlyKey(data, "filter")) {
    const filter = data.filter as string;
    return filter.length <= FILTER_MAX_LENGTH
      ? { name, data: { filter } }
      : null;
  }
  if (name === "search-used" && hasOnlyKeys(data, "area", "results")) {
    const area = oneOf(SEARCH_AREAS, data.area);
    const results = oneOf(RESULT_BUCKETS, data.results);
    return area && results ? { name, data: { area, results } } : null;
  }
  if (name === "outbound" && hasOnlyKey(data, "url")) {
    const url = outboundDestination(data.url as string);
    return url ? { name, data: { url } } : null;
  }
  if (name === "download" && hasOnlyKey(data, "file")) {
    const file = data.file as string;
    return FILE_TYPE.test(file) ? { name, data: { file } } : null;
  }
  if (name === "explorer-used" && hasOnlyKey(data, "demo"))
    return data.demo === "explorer"
      ? { name, data: { demo: "explorer" } }
      : null;
  return null;
}

/** True for events that need the public catalog to check what they name. */
export const namesCatalogEntry = (interaction: BeaconInteraction) =>
  interaction.name === "project-viewed" ||
  interaction.name === "gallery-used" ||
  interaction.name === "filter-applied";

/**
 * Projects and filter values must exist in the public catalog, so a crafted
 * beacon cannot place arbitrary text into the statistics. Project events get
 * the catalog's title; null means the event names something unknown.
 */
export function resolveCatalogInteraction(
  interaction: BeaconInteraction,
  catalog: ProfileCatalog,
): Interaction | null {
  if (
    interaction.name === "project-viewed" ||
    interaction.name === "gallery-used"
  ) {
    const project = catalog.projects.find(
      ({ id }) => id === interaction.data.project,
    );
    if (!project) return null;
    const { project: id, ...rest } = interaction.data;
    return {
      name: interaction.name,
      data: { project: id, title: project.name, ...rest },
    } as TitledProjectInteraction;
  }
  if (interaction.name === "filter-applied") {
    const { filter } = interaction.data;
    const known = filter.startsWith("lens:")
      ? EXPLORER_LENSES.has(filter.slice("lens:".length))
      : catalog.terms.some(({ id }) => id === filter);
    return known ? interaction : null;
  }
  return interaction;
}

function referringPagePath(referer: string | null, ownHost: string) {
  if (!referer) return null;
  try {
    const { host, pathname } = new URL(referer);
    return host === ownHost && isPagePath(pathname) ? pathname : null;
  } catch {
    return null;
  }
}

/** Null unless the interaction happened on one of our pages and may be counted. */
export function buildInteractionEvent(
  request: InteractionRequest,
  interaction: Interaction,
  config: Pick<AnalyticsConfig, "websiteId" | "saltSecret">,
  now = new Date(),
): UmamiSend | null {
  const url = referringPagePath(
    request.headers.get("referer"),
    request.nextUrl.host,
  );
  const visitor = url && visitorIdentity(request, config, now);
  if (!visitor) return null;
  return {
    payload: {
      website: config.websiteId,
      hostname: request.nextUrl.hostname,
      url,
      name: interaction.name,
      ...("data" in interaction &&
        Object.keys(interaction.data).length > 0 && { data: interaction.data }),
      salt: visitor.salt,
    },
    headers: visitor.headers,
  };
}
