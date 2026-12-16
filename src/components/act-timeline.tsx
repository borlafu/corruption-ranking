import { hostname } from "@/components/source-list";
import type { CauseAct } from "@/lib/filters";
import type { SuspectAct } from "@/lib/schema";
import { ACT_LABEL, actOutcome, formatPartialDate } from "@/lib/status-ui";

const linkClass =
  "text-primary hover:underline underline-offset-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** When, what and where: the part of an act every person it names shares. */
function ActHead({ act }: { act: SuspectAct }) {
  return (
    <>
      <span className="font-medium text-foreground">
        {act.date ? <time dateTime={act.date}>{formatPartialDate(act.date)}</time> : "Sin fecha"}
      </span>
      {" · "}
      {ACT_LABEL[act.type]}
      {act.piece && ` (${act.piece})`}
      {act.court && ` · ${act.court}`}
    </>
  );
}

/** The act's own sources, or the note that it has none yet. */
function ActSources({ act }: { act: SuspectAct }) {
  // An act carried over from the old records: its year, if any, is approximate and its sources are in the record's list.
  if (!act.verified) return <> · sin verificar ({act.date && "fecha aproximada, "}sin fuente propia)</>;
  return (
    <>
      {act.sourceUrls.map((url) => (
        <span key={url}>
          {" · "}
          <a href={url} target="_blank" rel="noopener noreferrer" className={linkClass}>
            {hostname(url)}
            <span className="sr-only"> (abre en nueva pestaña)</span>
          </a>
        </span>
      ))}
    </>
  );
}

/** One person's acts in one cause, oldest first, each with the source that backs it. */
export function PersonTimeline({ acts }: { acts: SuspectAct[] }) {
  if (acts.length === 0) return null;
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground mb-1">Actos judiciales</p>
      <ol className="space-y-1 text-xs text-muted-foreground">
        {acts.map((act) => {
          const outcome = actOutcome(act);
          return (
            <li key={act.index}>
              <ActHead act={act} />
              {outcome && ` · ${outcome}`}
              <ActSources act={act} />
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Names sharing one outcome of an act, in the order given. */
function byOutcome(people: CauseAct["people"]): { outcome: string; names: string[] }[] {
  const groups = new Map<string, string[]>();
  for (const { name, act } of people) groups.set(actOutcome(act), [...(groups.get(actOutcome(act)) ?? []), name]);
  return [...groups].map(([outcome, names]) => ({ outcome, names }));
}

/** A cause's acts, each once, with the people it names grouped by what it left them with. */
export function CauseTimeline({ acts }: { acts: CauseAct[] }) {
  if (acts.length === 0) return null;
  return (
    <section className="mb-6 rounded-lg border bg-card/80 p-4">
      <h2 className="text-sm font-semibold mb-2">Actos judiciales</h2>
      <ol className="space-y-2 text-sm text-muted-foreground">
        {acts.map(({ act, people }) => (
          <li key={act.index}>
            <p>
              <ActHead act={act} />
              <ActSources act={act} />
            </p>
            <ul className="mt-0.5 pl-4 text-xs">
              {byOutcome(people).map(({ outcome, names }) => (
                <li key={outcome}>
                  {outcome && <span className="text-foreground">{outcome}: </span>}
                  {names.join(", ")}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}
