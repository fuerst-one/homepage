import type { EnquiryEventData } from "@homepage/content/enquiry";

export const CTA_KINDS = ["enquiry", "offer", "collaboration"] as const;
export type CtaKind = (typeof CTA_KINDS)[number];

export const isCtaKind = (value: unknown): value is CtaKind =>
  CTA_KINDS.includes(value as CtaKind);

/** Events the browser may report to /api/analytics/events. */
export type BeaconInteraction =
  | { name: "outbound"; data: { url: string } }
  | { name: "download"; data: { file: string } }
  | { name: "explorer-used"; data: { demo: "explorer" } }
  | { name: "email-click" }
  | { name: "cta-click"; data: { cta: CtaKind } }
  | { name: "enquiry-started" | "enquiry-reviewed"; data: EnquiryEventData };
