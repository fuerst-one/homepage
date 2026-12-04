# Analytics (Umami at stats.fuerst.one)

How visitor statistics for fuerst.one work and are operated. Design and reasoning:
[server-side analytics design](plans/2026-11-24-server-side-analytics-design.md).

## Principles

- **Server-side, no Umami script.** Full page loads are reported from
  `apps/web/src/proxy.ts`. Client navigations often reuse a page Next.js prefetched and
  never reach the server, so `InteractionTracker` reports every pathname change as a
  page-view beacon (`{type: "pageview", path}`) and the proxy counts only
  `sec-fetch-dest: document` requests.
  A few interactions are reported by our own small script to our own API, which forwards
  them. The browser never contacts `stats.fuerst.one` and nothing is stored on the device,
  so no consent banner is needed (legitimate interest, Art. 6(1)(f) GDPR). The privacy
  pages (`privacy`, `datenschutz`) list every field and event; add new ones there first.
- **Daily sessions.** Umami's session id comes from a keyed hash of IP, user agent and the
  UTC date (`ANALYTICS_SALT_SECRET`). Umami receives a fixed placeholder IP. Visitors are
  only recognised within one UTC day, so funnels only join steps on the same day.
- **Global Privacy Control** is honoured: such visits send nothing.
- **Bots:** Umami drops user agents on its bot list (for example `LinkVizBot`, Googlebot).
  Scrapers posing as browsers get through; see "Temporary header fingerprint".

## Events

| Event              | Sent by                                                                                                                                                 | Data                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| page view          | `proxy.ts`                                                                                                                                              | path + UTM, referrer domain, language, country                                                  |
| page view (client) | `InteractionTracker` on pathname change → `/api/analytics/events`                                                                                       | path only, language, country; no referrer or fingerprint                                        |
| `outbound`         | `InteractionTracker` → `/api/analytics/events`                                                                                                          | `url`: destination origin + path                                                                |
| `download`         | same                                                                                                                                                    | `file`: file type (Plasma exports)                                                              |
| `explorer-used`    | same, once per page                                                                                                                                     | `demo`: `explorer`                                                                              |
| `email-click`      | same, any `mailto:` link                                                                                                                                | none (the page URL shows where)                                                                 |
| `cta-click`        | same, links with `data-analytics-cta`                                                                                                                   | `cta`: `enquiry`, `offer` or `collaboration`                                                    |
| `project-viewed`   | `InteractionTracker` (project page / case study via `data-profile-project` in `main`), `ProjectDetailDialog`, both explorers; once per project and page | `project`: id, `title` (added by the server), `via`: `page`, `case-study`, `dialog`, `explorer` |
| `gallery-used`     | `ProjectScreenshots`, once per project, action and page                                                                                                 | `project`, `title` (server), `action`: `browse` or `fullscreen`                                 |
| `filter-applied`   | project filters (tags, charts, console, presets), explorer lens and sector                                                                              | `filter`: `<facet>:<value>` or `lens:<id>`                                                      |
| `search-used`      | project search and landing search after a 1.5 s pause; "search by meaning" on result                                                                    | `area`: `projects`, `meaning`, `landing`; `results`: `0`, `1-5`, `6+`                           |
| `enquiry-started`  | `EnquiryFlow`, first edit of the form                                                                                                                   | offering: `source`, `service`, `offer`, `intent` (each only when set)                           |
| `enquiry-reviewed` | `EnquiryFlow`, summary step or first send                                                                                                               | offering                                                                                        |
| `enquiry-sent`     | `api/enquiries` after a successful save                                                                                                                 | offering                                                                                        |
| `profile_<kind>`   | `api/profile/events` (shared profile signals)                                                                                                           | subject, strength, preference; own random salt, not joined to sessions                          |

"Offering" is `enquiryEventData` in `packages/content/src/enquiry.ts`: the enquiry's
selected service, offer, entry source and intent. Never the project id, the brief, contact
details or the enquiry id, so statistics cannot be joined to a stored enquiry.

`project-viewed`, `gallery-used` and `filter-applied` are checked against the public
profile catalog (`getProfileCatalog`, cached 5 minutes in the beacon route) after the 204
reply, and project events get the catalog's English `title` there (a beacon cannot send its own); unknown projects, filter values outside the profile facets (e.g. `status`,
`featured`) and unknown lenses are dropped. Search text never leaves the page.

Mark a call to action with `data-analytics-cta="enquiry|offer|collaboration"`; new kinds
go into `CTA_KINDS` (`apps/web/src/lib/analyticsEvents.ts`) and the privacy pages first.
Mark a further demo area with `data-analytics-demo="<name>"` only after adding the name
to `parseInteraction` and to the privacy pages.

## Saved reports and segments (set up 2026-11-26, extended 2026-12-04)

Created by SQL in the Umami database (tables `report`, `segment`; owner `admin`, website
"fuerst.one" `68ed8bd4-4f24-497a-a752-e6b9e8431d4a`). Edit them in the Umami UI.

- **Goals:** Enquiries (`enquiry-sent`), Outbound clicks, Downloads, Explorer use,
  Email clicks (`email-click`), CTA clicks (`cta-click`), Project views (`project-viewed`),
  Searches (`search-used`).
- **Funnels** (path steps: any `*` becomes a SQL `LIKE` wildcard; event steps can filter
  on event data, which only exists for enquiries sent since 2026-12-04):
  - "Contact page to enquiry" (`/*/contact` → `enquiry-sent`, 1 hour)
  - "Explorer to enquiry" (`explorer-used` → `/*/contact` → `enquiry-sent`, 1 day)
  - "Review offer to enquiry" / "Assessment offer to enquiry": offer page →
    `/*/contact` → `enquiry-sent` with `offer` = `review` / `assessment` (1 day)
  - "Product interfaces / AI automation / AI products to enquiry": service page →
    `/*/services/<service>/*` (offer or collaboration page) → `/*/contact` →
    `enquiry-sent` with that `service` (1 day)
  - "Enquiry form drop-off": `/*/contact` → `enquiry-started` → `enquiry-reviewed` →
    `enquiry-sent` (1 hour)
  - "Home to enquiry (EN)" / "(DE)": `/en` → `/en/services/*` → `/en/contact` →
    `enquiry-sent` (1 day); one per locale because a glob for `/en` or `/de` alone
    would match every page.
- **Segments:** "German pages" / "English pages" (path regex `^/de(/|$)`, `^/en(/|$)`).
- **Deliberately off:** performance, heatmaps, session replays, errors and revenue would
  record more than the privacy pages list.

## Retention

Raw data is deleted after 13 months by the Coolify scheduled task "Delete raw stats older
than 13 months" (03:40 daily) calling `prune_raw_data(interval '13 months')` in the Umami
database. It covers `event_data`, `session_data`, `revenue`, `error_event`,
`heatmap_event`, `session_replay`, `session_link` and `website_event`, then orphaned
sessions. Add new raw-data tables there when Umami gains them.

## Temporary header fingerprint (since 2026-11-26)

To find a signal that separates scrapers from browsers, page views carry request headers
as event data (`headerFingerprint` in `server/analytics/pageView.ts`: `accept*`,
`sec-ch-ua*`, `sec-fetch-*`, `priority`, `upgrade-insecure-requests`, and a list of
header names without `x-*`). It is not in the privacy pages by decision: it stays only
until a scraper burst has been analysed. Then remove the code and delete the rows,
page views only (profile events use `event_data` too):

```sql
delete from event_data d
using website_event e
where d.website_event_id = e.event_id
  and e.event_type = 1
  and e.website_id = '68ed8bd4-4f24-497a-a752-e6b9e8431d4a';
```

## Operations

- Umami: Coolify service 8 `umami-fuerst-one` (containers `umami-w1l3yv…`,
  `postgresql-w1l3yv…`), needs `ENABLE_CLIENT_SALT=1` and
  `CLIENT_IP_HEADER=x-analytics-client-ip`.
- Vercel production env: `UMAMI_URL`, `UMAMI_WEBSITE_ID`, `ANALYTICS_SALT_SECRET`.
  Unset anywhere else, so local and preview builds send nothing.
- Quick check that data arrives:
  `select date_trunc('day', created_at), event_type, count(*) from website_event group by 1, 2 order by 1;`
