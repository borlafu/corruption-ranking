"use client";

import { useState, useMemo, useEffect, useCallback, useRef, useSyncExternalStore } from "react";
import { PARTIES, STATUSES, deriveFromCauses, type RowView, type SuspectRow } from "@/lib/schema";
import { applyPatch, filterCases, findCause, parseFilters, slug, toSearch, type Filters } from "@/lib/filters";
import { LeaderboardTable } from "@/components/leaderboard-table";
import { FilterBar } from "@/components/filter-bar";
import { CaseBanner } from "@/components/case-banner";
import { InsightsPanel } from "@/components/insights-panel";
import { FilterLink, NavContext, SuspectLink, type Nav } from "@/components/nav";
import { partyLabel } from "@/lib/status-ui";
import { pagePath, suspectPath } from "@/lib/suspects";

type Props = {
  rows: SuspectRow[];
  /** Pre-formatted at build time. */
  lastUpdated: string;
  /** Pre-formatted date of the newest changelog entry. */
  lastReviewed: string;
};

type HistoryMode = "push" | "replace";

const HASH_PREFIX = "#s-";

/**
 * Table rows in the static HTML. The rest render once hydrated: at ~900 records the full table's
 * markup alone would be several MB. The suspect index keeps every record linked from that HTML.
 */
const PRERENDERED_ROWS = 25;

const noSubscribe = () => () => {};
/** False in the static HTML and during hydration, true afterwards. */
const useHydrated = () => useSyncExternalStore(noSubscribe, () => true, () => false);

/** No filters, the view option kept: clearing the filters does not change which penalty is shown. */
const cleared = (f: Filters): Filters => (f.pena ? { pena: f.pena } : {});

const urlFor = (f: Filters, openId: number | null) =>
  `${toSearch(f) || "?"}${openId ? `${HASH_PREFIX}${openId}` : ""}`;

export function CaseLeaderboardPage({ rows, lastUpdated, lastReviewed }: Props) {
  // Derived here rather than shipped: the root HTML carries each record once, in its slim form.
  const cases: RowView[] = useMemo(() => rows.map((r) => ({ ...r, ...deriveFromCauses(r.causes) })), [rows]);
  const byName = useMemo(() => [...cases].sort((a, b) => a.suspect.localeCompare(b.suspect, "es")), [cases]);
  const causeNames = useMemo(() => {
    const bySlug = new Map(cases.flatMap((c) => c.causes.map((k) => [slug(k.name), k.name] as const)));
    return [...bySlug].sort(([, a], [, b]) => a.localeCompare(b, "es"));
  }, [cases]);
  const [filters, setFilters] = useState<Filters>({});
  const [openId, setOpenId] = useState<number | null>(null);
  const hydrated = useHydrated();
  // Suspect to scroll to and focus once its row has rendered.
  const pendingFocus = useRef<number | null>(null);

  // The static HTML renders unfiltered; the URL is applied once mounted and on back/forward.
  useEffect(() => {
    const sync = () => {
      setFilters(parseFilters(window.location.search));
      const { hash } = window.location;
      const id = hash.startsWith(HASH_PREFIX) ? Number(hash.slice(HASH_PREFIX.length)) || null : null;
      setOpenId(id);
      pendingFocus.current = id;
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);


  const commit = useCallback((f: Filters, id: number | null, mode: HistoryMode) => {
    setFilters(f);
    setOpenId(id);
    const url = urlFor(f, id);
    if (mode === "push") window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  }, []);

  const parties = useMemo(() => PARTIES.filter((p) => cases.some((c) => c.party === p)), [cases]);
  const statuses = useMemo(() => STATUSES.filter((st) => cases.some((c) => c.status === st)), [cases]);
  const years = useMemo(() => [...new Set(cases.map((c) => c.startYear))].sort((a, b) => b - a), [cases]);
  const crimes = useMemo(
    () => [...new Set(cases.flatMap((c) => c.crimes))].sort((a, b) => a.localeCompare(b, "es")),
    [cases]
  );
  const pathById = useMemo(() => new Map(cases.map((c) => [c.id, suspectPath(c.suspect)])), [cases]);
  const filteredCases = useMemo(() => filterCases(cases, filters), [cases, filters]);
  const cause = useMemo(() => (filters.caso ? findCause(cases, filters.caso) : undefined), [cases, filters.caso]);

  useEffect(() => {
    const id = pendingFocus.current;
    if (id === null) return;
    const row = document.getElementById(`s-${id}`);
    // Past the prerendered rows, the target appears only once the full table has rendered.
    if (!row && !hydrated) return;
    pendingFocus.current = null;
    row?.scrollIntoView({ block: "center" });
    row?.querySelector<HTMLButtonElement>("[data-toggle]")?.focus({ preventScroll: true });
  }, [openId, filteredCases, hydrated]);

  const nav: Nav = useMemo(
    () => ({
      filters,
      // A lone cause or party links its own page, so this HTML passes crawlers on to them; a plain
      // click is still intercepted and filters the table in place.
      filterHref: (patch) => {
        const f = applyPatch(filters, patch);
        return pagePath(f) ?? urlFor(f, null);
      },
      // The suspect's own page, so every record is crawlable from this HTML (via the index below:
      // the table prerenders only its first rows); a plain click still expands the row in place.
      suspectHref: (id) => pathById.get(id) ?? urlFor({}, id),
      applyFilters: (patch) => commit(applyPatch(filters, patch), null, "push"),
      openSuspect: (id) => {
        // Clear filters only if they hide the target suspect.
        const visible = filteredCases.some((c) => c.id === id);
        pendingFocus.current = id;
        commit(visible ? filters : cleared(filters), id, "push");
      },
    }),
    [filters, filteredCases, commit, pathById]
  );

  return (
    <NavContext.Provider value={nav}>
      <main className="container mx-auto px-4 py-8 md:py-12">
        <header className="mb-8 text-center">
          <h1 className="font-headline text-6xl lg:text-8xl font-bold uppercase tracking-wider">
            <a href="?" onClick={(e) => { e.preventDefault(); commit(cleared(filters), null, "push"); }} className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm">
              España <span className="text-primary">Corrupta</span>
            </a>
          </h1>
          <p className="text-muted-foreground mt-2 max-w-2xl mx-auto">
            Seguimiento independiente de las causas judiciales por corrupción en España: quién está investigado, procesado o condenado, en qué caso y con qué pena.
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {lastUpdated && <>Última actualización: {lastUpdated} · </>}
            <a href="/cambios" className="underline underline-offset-2 hover:text-foreground rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Registro de cambios
            </a>
            {lastReviewed && <> (revisado el {lastReviewed})</>}
          </p>
        </header>

        <FilterBar
          filters={filters}
          years={years}
          parties={parties}
          statuses={statuses}
          crimes={crimes}
          caseName={cause?.name}
          onChange={nav.applyFilters}
          onSearch={(q) => commit(applyPatch(filters, { q }), null, "replace")}
          onClear={() => commit(cleared(filters), null, "push")}
        />

        {cause && <CaseBanner cause={cause} />}

        <p role="status" className="mb-2 text-center text-sm text-muted-foreground">
          {filteredCases.length} de {cases.length} sospechosos
        </p>

        <InsightsPanel cases={filteredCases} />

        <div className="rounded-lg border shadow-lg overflow-hidden bg-card/80">
          <LeaderboardTable
            cases={filteredCases}
            allCases={cases}
            openId={openId}
            rowLimit={hydrated ? undefined : PRERENDERED_ROWS}
            onToggle={(id) => commit(filters, openId === id ? null : id, "replace")}
          />
        </div>

        {/* Every suspect as a plain link in the static HTML, which prerenders only the table's first
            rows. A plain click opens the row like any other SuspectLink. */}
        <details className="mt-6 rounded-lg border bg-card/40">
          <summary className="cursor-pointer px-4 py-2 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Índice de sospechosos ({cases.length})
          </summary>
          <ul className="columns-2 md:columns-4 gap-4 px-4 pb-4 text-sm">
            {byName.map((c) => (
              <li key={c.id}>
                <SuspectLink id={c.id} className="hover:underline">
                  {c.suspect}
                </SuspectLink>
              </li>
            ))}
          </ul>
        </details>

        {/* Every cause and party page as a plain link in the static HTML; the prerendered rows reach
            only some of them. A plain click filters the table like any other FilterLink. */}
        <details className="mt-2 rounded-lg border bg-card/40">
          <summary className="cursor-pointer px-4 py-2 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Índice de causas ({causeNames.length}) y partidos ({parties.length})
          </summary>
          <ul className="columns-2 md:columns-4 gap-4 px-4 pb-2 text-sm">
            {causeNames.map(([key, name]) => (
              <li key={key}>
                <FilterLink patch={{ caso: key }} className="hover:underline">
                  {name}
                </FilterLink>
              </li>
            ))}
          </ul>
          <ul className="flex flex-wrap gap-x-4 px-4 pb-4 text-sm">
            {parties.map((p) => (
              <li key={p}>
                <FilterLink patch={{ partido: [p] }} className="hover:underline">
                  {partyLabel[p]}
                </FilterLink>
              </li>
            ))}
          </ul>
        </details>

        <footer className="text-center mt-12 text-muted-foreground text-sm">
          <p>Los datos se basan en informaciones publicadas por medios de comunicación e instituciones judiciales.</p>
        </footer>
      </main>
    </NavContext.Provider>
  );
}
