# España Corrupta

Unofficial static leaderboard of Spanish corruption court cases: suspects, charges, procedural status and sentences, across all parties, national and regional level, for causes open or resolved since 2018-01-01. The site is in Spanish.

Live site: <https://corruption-ranking.web.app>

## Editorial criteria

- Only causes opened by a court qualify (`investigado`, `procesado`, `condenado`, `absuelto`, `sobreseido`). Complaints (querellas, denuncias) alone do not.
- A status is a judicial stage, not a finding of guilt. `investigado` never means convicted.
- Dismissals and acquittals are kept with their true status.
- One bar for every party: same sources, same scepticism. Only crimes in the `CRIMES` enum count; political offences are out of scope. Municipal-only cases are out of scope.
- Every record cites HTTPS sources, at least one not Wikipedia.
- Every data run, with or without record changes, is logged in a public changelog at `/cambios`, also available as RSS at `/cambios/feed.xml`.

## Features

- Leaderboard with filters kept in the URL (`?cat&partido&estado&anio&delito&caso&q`). `cat`, `partido`, `estado`, `anio` and `delito` accept several comma-separated values (OR within a facet, AND across facets).
- Suspect detail: causes, charges, convictions, sentences, amount, sources, related suspects and a per-suspect change history. The open suspect is deep-linkable (`#s-<id>`).
- Insights panel: charts of the filtered set (recharts, lazy-loaded only when the panel is open).
- Changelog page and RSS feed.
- SEO: canonical URLs, Open Graph, `robots.txt`, sitemap, `Dataset` JSON-LD.

## Stack

- Next.js 16 (static export), React 19, TypeScript 7 (`tsc`; TypeScript 6 is aliased as `typescript` for typescript-eslint and Next's type check)
- Tailwind CSS v4, Radix UI / shadcn, lucide-react, recharts
- Zod 4 for the data schema
- ESLint 9 (flat config, `eslint-config-next`), tests with `node:test` through `tsx`
- Firebase Hosting, GitHub Actions

## Getting started

Prerequisite: Node.js 20.9 or newer (the minimum Next.js 16 declares; CI uses the runner's default Node).

```bash
npm ci
npm run dev
```

Open <http://localhost:9002>.

| Script | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server with Turbopack on port 9002 |
| `npm run build` | Production static export to `out/` |
| `npm run start` | `next start`; does not work with `output: 'export'`. Serve `out/` with any static file server instead |
| `npm run lint` | ESLint, including jsx-a11y rules |
| `npm test` | Unit tests, `src/lib/*.test.ts` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run audit-data` | Print consistency warnings on the records, grouped by cause; never fails |
| `npm run verify-quotes` | Fetch the sources of verified acts and check each quote is on its page; needs network |
| `npm run validate-data` | Validate the data graph in `src/lib/data/`, the records compiled from it and `changelog.json` against the Zod schemas and cross-file rules |

## Project structure

```text
src/
  app/
    page.tsx            Leaderboard (parses data at build time, Dataset JSON-LD)
    layout.tsx          Metadata, canonical, Open Graph
    cambios/page.tsx    Public changelog (/cambios)
    cambios/feed.xml/   RSS route handler
    robots.ts, sitemap.ts
    globals.css         Design tokens (@theme)
  components/           Leaderboard, filters, insights, nav links; ui/ holds shadcn primitives
  lib/
    data/               The dataset: people.json, courts.json, causes/<id>.json
    graph.ts            Schema of the stored graph, cross-file rules, compile() into records
    load.ts, records.ts Read and check the graph; the compiled records every page uses
    schema.ts           Schema of the compiled record, types, view derivation
    changelog.json      Public changelog, newest entry first
    changelog.ts        Parses changelog.json
    filters.ts          URL filter parsing and patches
    insights.ts         Counts behind the charts
    status-ui.ts        Status/category labels, icons, classes
    site.ts             Canonical origin, shared description, content dates
scripts/validate-data.ts   Data validation entry point
.claude/skills/update-data/SKILL.md   Data update procedure
.github/workflows/      Firebase Hosting deploys
firebase.json           Hosting config (public dir: out, cleanUrls)
```

## Data model

The dataset is stored as a graph in `src/lib/data/`; `src/lib/graph.ts` holds its schema and JSDoc.

- `people.json`: one entry per person (`id`, `name`, `title`, `categories`, optional `party`, `causes` as cause ids in display order, `summary` up to 300 characters, `sourceUrls`).
- `courts.json`: the courts acts refer to, one spelling each.
- `causes/<id>.json`: one file per cause (`id`, `name`, optional `amount` in EUR for the whole case, `acts[]`).
- `acts[]` are the facts, oldest first: `type` (`imputacion`, `procesamiento`, `sentencia`, `recurso`, `firmeza`, `sobreseimiento`, `reapertura`, `extincion`, `indulto`, `amnistia`), `date` (year, month or day), `court`, `sources[]` (URL and an optional verbatim quote), `verified`, and `effects[]` naming each person the act affects with their `charges`, `status` (on a sentencia or recurso), `convictions`, `penalty`, `firm` or indulto `scope`.
- `verified: false` marks an act carried over from the old per-person records: approximate date, no source of its own.

`compile` (`graph.ts`) folds the acts into one record per suspect, which is what the site reads and `src/lib/schema.ts` describes: `status` (`investigado`, `procesado`, `condenado`, `absuelto` or `sobreseido`), `charges[]`, `convictions[]`, `sentence`, `clemency[]`, `court`, `startYear` (first act) and `lastUpdated` (newest changelog entry naming the record). None of these is stored. Counts shown in the UI are derived in `deriveView`.

- `categories` are roles (`gobierno`, `familia`, `partido`, `institucional`, `entorno`); `party` comes from the `PARTIES` enum and is separate.
- `changelog.json` entries: `date`, `summary`, `changes[]` (`nuevo`, `actualizado` or `eliminado`, with record `ids`, `description`, optional `rationale` and `sourceUrls`), `notAdded[]`, `unverifiable[]`, `watchlist[]`, `prs[]`. Text is Spanish.

`npm run validate-data` enforces, among others:

- no unknown keys; unique ids; a cause file named after its id, the slug of its name; every court and person an act names exists, and every court is used;
- a person's `causes` match the cause files whose acts name them; verified acts have a date and a source and are oldest first;
- on the compiled records: convictions and sentence present if and only if the cause is `condenado`; convictions are a subset of charges; a sentence has prison, disqualification or a fine;
- HTTPS-only, non-duplicate sources, at least one not Wikipedia;
- changelog entries newest first with unique dates and known record ids; every record named by at least one entry.

## Workflows

### Weekly data update

The `/update-data` Claude Code skill (`.claude/skills/update-data/SKILL.md`) is run weekly by a local Claude Code scheduled task:

1. Research per cause (not per suspect). Active causes every run, settled causes monthly. One discovery pass for new qualifying causes.
2. Append acts to the cause files in `src/lib/data/causes/`; add people and courts as needed.
3. Prepend an entry to `src/lib/changelog.json`. This happens on every run, even when no record changed.
4. Run `npm run validate-data && npm run typecheck && npm run build`.
5. Open a PR (`chore(data): case update YYYY-MM-DD`, or `case review` when only the changelog changed).

A human reviews and merges. The skill never merges.

### CI/CD

Both workflows run `npm ci && npm run validate-data && npm run lint && npm test && npm run build`. `npm run typecheck` is not a separate step; Next's build type-checks and type errors fail the build.

- Pull request (`firebase-hosting-pull-request.yml`): a `build` job runs the checks; a `preview` job then repeats them and deploys a Firebase Hosting preview channel. It is skipped for Dependabot and for PRs from forks.
- Push to `main` (`firebase-hosting-merge.yml`): runs the same checks and deploys to the `live` channel of the `corruption-ranking` project.

### Contributing a data correction

1. Add or correct the act in the cause's file under `src/lib/data/causes/`, following the rules above. Cite the source on the act, mark it `verified: true`, and do not upgrade a status beyond what a court has done.
2. Prepend an entry to `src/lib/changelog.json` describing the change and listing the ids of the records it changed, and only those: that entry's date becomes their `lastUpdated`.
3. Run `npm run validate-data`.
4. Open a PR.

## Disclaimer

No license file is present in the repository. Data comes from press and judicial sources. Statuses describe judicial stages, not findings of guilt.
