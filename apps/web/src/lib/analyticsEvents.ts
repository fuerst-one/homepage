import type { EnquiryEventData } from "@homepage/content/enquiry";

export const CTA_KINDS = ["enquiry", "offer", "collaboration"] as const;
export type CtaKind = (typeof CTA_KINDS)[number];

export const isCtaKind = (value: unknown): value is CtaKind =>
  CTA_KINDS.includes(value as CtaKind);

export const PROJECT_VIEW_SOURCES = [
  "page",
  "case-study",
  "dialog",
  "explorer",
] as const;
export const GALLERY_ACTIONS = ["browse", "fullscreen"] as const;
export const SEARCH_AREAS = ["projects", "meaning", "landing"] as const;
export const RESULT_BUCKETS = ["0", "1-5", "6+"] as const;
export type ResultBucket = (typeof RESULT_BUCKETS)[number];

/** Counts only coarsely, so a result count never hints at what was searched. */
export const resultBucket = (count: number): ResultBucket =>
  count === 0 ? "0" : count <= 5 ? "1-5" : "6+";

/** Events the browser may report to /api/analytics/events. */
export type BeaconInteraction =
  | { name: "outbound"; data: { url: string } }
  | { name: "download"; data: { file: string } }
  | { name: "explorer-used"; data: { demo: "explorer" } }
  | { name: "email-click" }
  | { name: "cta-click"; data: { cta: CtaKind } }
  | { name: "enquiry-started" | "enquiry-reviewed"; data: EnquiryEventData }
  | {
      name: "project-viewed";
      data: { project: string; via: (typeof PROJECT_VIEW_SOURCES)[number] };
    }
  | {
      name: "gallery-used";
      data: { project: string; action: (typeof GALLERY_ACTIONS)[number] };
    }
  | { name: "filter-applied"; data: { filter: string } }
  | {
      name: "search-used";
      data: { area: (typeof SEARCH_AREAS)[number]; results: ResultBucket };
    };
