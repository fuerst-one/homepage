"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import {
  isCtaKind,
  resultBucket,
  type BeaconInteraction,
} from "../../lib/analyticsEvents";

const ENDPOINT = "/api/analytics/events";
const DEMO_ATTRIBUTE = "data-analytics-demo";
const FILE_EXTENSION = /\.([a-z0-9]{1,8})$/i;

type AnchorLike = {
  href: string;
  download: string;
  dataset?: { analyticsCta?: string };
};

export function clickInteraction(
  anchor: AnchorLike,
  pageHost: string,
): BeaconInteraction | null {
  let url: URL;
  try {
    url = new URL(anchor.href);
  } catch {
    return null;
  }
  if (url.protocol === "mailto:") return { name: "email-click" };
  const cta = anchor.dataset?.analyticsCta;
  if (cta !== undefined)
    return isCtaKind(cta) ? { name: "cta-click", data: { cta } } : null;
  if (anchor.download) {
    const file = FILE_EXTENSION.exec(anchor.download)?.[1]?.toLowerCase();
    return file ? { name: "download", data: { file } } : null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.host === pageHost) return null;
  return { name: "outbound", data: { url: url.origin + url.pathname } };
}

const hasGlobalPrivacyControl = () =>
  Boolean(
    (navigator as Navigator & { globalPrivacyControl?: boolean })
      .globalPrivacyControl,
  );

function post(body: unknown) {
  // keepalive lets the request finish when an outbound click leaves the page.
  fetch(ENDPOINT, {
    method: "POST",
    keepalive: true,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => {});
}

/** Reports an interaction unless the visitor sends Global Privacy Control. */
export function sendInteraction(interaction: BeaconInteraction) {
  if (!hasGlobalPrivacyControl()) post(interaction);
}

let onceKeysPage = "";
const onceKeys = new Set<string>();
/** Reports an interaction at most once per page, e.g. a project reopened in a dialog. */
export function sendInteractionOncePerPage(interaction: BeaconInteraction) {
  if (onceKeysPage !== location.pathname) {
    onceKeysPage = location.pathname;
    onceKeys.clear();
  }
  const key = JSON.stringify(interaction);
  if (onceKeys.has(key)) return;
  onceKeys.add(key);
  sendInteraction(interaction);
}

/** Reports a project opened inside a page, once per project and page. */
export function useProjectViewed(
  project: string | null | undefined,
  via: "dialog" | "explorer",
) {
  useEffect(() => {
    if (project)
      sendInteractionOncePerPage({
        name: "project-viewed",
        data: { project, via },
      });
  }, [project, via]);
}

const SEARCH_PAUSE_MS = 1500;

/**
 * Reports a typed search once the visitor pauses, with a coarse result count.
 * The search text itself never leaves the page.
 */
export function useSearchReport(
  area: "projects" | "landing",
  query: string,
  results: number,
) {
  const latestResults = useRef(results);
  latestResults.current = results;
  const trimmed = query.trim();
  useEffect(() => {
    if (!trimmed) return;
    const timer = window.setTimeout(
      () =>
        sendInteraction({
          name: "search-used",
          data: { area, results: resultBucket(latestResults.current) },
        }),
      SEARCH_PAUSE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [area, trimmed]);
}

const PROJECT_PAGE = /^\/(en|de)\/projects\/[^/]+(\/case-study)?$/;
const PROJECT_MARKER = "main [data-profile-project]";

/** Project pages use a slug in the URL; the page marks the real project id. */
function useProjectPageViews() {
  const pathname = usePathname();
  useEffect(() => {
    const page = pathname && PROJECT_PAGE.exec(pathname);
    if (!page) return;
    const via = page[2] ? "case-study" : "page";
    const report = () => {
      const project = document
        .querySelector(PROJECT_MARKER)
        ?.getAttribute("data-profile-project");
      if (project)
        sendInteractionOncePerPage({
          name: "project-viewed",
          data: { project, via },
        });
      return Boolean(project);
    };
    if (report()) return;
    const retry = window.setTimeout(report, 500);
    return () => window.clearTimeout(retry);
  }, [pathname]);
}

// Module scope outlives the [locale] layout, which remounts on a language
// switch; the server already counted the path the document was loaded with.
let lastCountedPath = typeof location === "undefined" ? "" : location.pathname;

/** Counts client navigations, which never reach the server as page loads. */
function useClientPageViews() {
  const pathname = usePathname();
  useEffect(() => {
    if (!pathname || pathname === lastCountedPath) return;
    lastCountedPath = pathname;
    if (!hasGlobalPrivacyControl()) post({ type: "pageview", path: pathname });
  }, [pathname]);
}

/** Counts client navigations, link clicks, downloads and explorer use; renders nothing. */
export function InteractionTracker() {
  useClientPageViews();
  useProjectPageViews();
  useEffect(() => {
    if (hasGlobalPrivacyControl()) return;

    let page = location.pathname;
    const usedDemos = new Set<string>();

    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const interaction = clickInteraction(anchor, location.host);
      if (interaction) sendInteraction(interaction);
    };
    const onDemoUse = (event: Event) => {
      const demo = (event.target as Element | null)
        ?.closest?.(`[${DEMO_ATTRIBUTE}]`)
        ?.getAttribute(DEMO_ATTRIBUTE);
      if (demo !== "explorer") return;
      if (location.pathname !== page) {
        page = location.pathname;
        usedDemos.clear();
      }
      if (usedDemos.has(demo)) return;
      usedDemos.add(demo);
      sendInteraction({ name: "explorer-used", data: { demo } });
    };

    document.addEventListener("click", onClick, true);
    document.addEventListener("pointerdown", onDemoUse, true);
    document.addEventListener("keydown", onDemoUse, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("pointerdown", onDemoUse, true);
      document.removeEventListener("keydown", onDemoUse, true);
    };
  }, []);
  return null;
}
