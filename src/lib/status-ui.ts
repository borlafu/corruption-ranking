import { Briefcase, Handshake, Landmark, Users, Vote, type LucideIcon } from "lucide-react";
import { STATUS_SEVERITY, amounts, type ActType, type Allegiance, type CaseStatus, type ChangeKind, type Clemency, type Party, type SuspectAct } from "@/lib/schema";

// Class names are spelled out in full so Tailwind can detect them.
export const statusConfig: Record<CaseStatus, { label: string; className: string }> = {
  investigado: { label: "Investigado/a", className: "border-status-investigado/40 bg-status-investigado/10 text-status-investigado" },
  procesado: { label: "Procesado/a", className: "border-status-procesado/40 bg-status-procesado/10 text-status-procesado" },
  condenado: { label: "Condenado/a", className: "border-status-condenado/40 bg-status-condenado/15 text-status-condenado" },
  absuelto: { label: "Absuelto/a", className: "border-status-absuelto/40 bg-status-absuelto/10 text-status-absuelto" },
  sobreseido: { label: "Sobreseído/a", className: "border-border bg-muted text-status-sobreseido" },
};

export const categoryConfig: Record<Allegiance, { label: string; icon: LucideIcon }> = {
  gobierno: { label: "Gobierno", icon: Briefcase },
  familia: { label: "Familia", icon: Users },
  partido: { label: "Partido", icon: Vote },
  institucional: { label: "Institucional", icon: Landmark },
  entorno: { label: "Entorno", icon: Handshake },
};

// Text only in the table: no party logos, and no colour on a badge or a label.
// Charts need to tell series apart, so they use the --party-* tokens in globals.css:
// hues that evoke the party, desaturated to the site's register, never its brand colour.
export const partyLabel: Record<Party, string> = {
  psoe: "PSOE",
  pp: "PP",
  vox: "Vox",
  podemos: "Podemos",
  sumar: "Sumar",
  iu: "IU",
  junts: "Junts",
  erc: "ERC",
  pnv: "PNV",
  cs: "Cs",
  um: "UM",
  compromis: "Compromís",
  cdc: "CDC",
  udc: "UDC",
  psc: "PSC",
  upn: "UPN",
  cc: "CC",
  cpm: "CpM",
  bcomu: "BComú",
  fac: "Foro",
  do: "DO",
  icv: "ICV",
  bng: "BNG",
  salf: "SALF",
};

const UTC_DATE: Intl.DateTimeFormatOptions = { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" };

/** Formats an ISO date (YYYY-MM-DD) without shifting it to the visitor's time zone. */
export function formatDate(iso: string, options: Intl.DateTimeFormatOptions = UTC_DATE): string {
  return new Date(iso).toLocaleDateString("es-ES", { ...options, timeZone: "UTC" });
}

/** A date cut to what is known ("2014", "2014-06", "2014-06-03"), shown at that precision. */
export function formatPartialDate(date: string): string {
  if (date.length === 4) return date;
  return date.length === 7 ? formatDate(`${date}-01`, { month: "short", year: "numeric" }) : formatDate(date);
}

export const ACT_LABEL: Record<ActType, string> = {
  imputacion: "Imputación",
  procesamiento: "Procesamiento",
  sentencia: "Sentencia",
  recurso: "Recurso",
  firmeza: "Firmeza",
  sobreseimiento: "Sobreseimiento",
  reapertura: "Reapertura",
  extincion: "Extinción de la responsabilidad",
  indulto: "Indulto",
  amnistia: "Amnistía",
};

/** What an act left one person with, beyond what its type already says; empty when nothing. */
export function actOutcome(act: SuspectAct): string {
  return [
    act.status && statusConfig[act.status].label,
    act.penalty && amounts(act.penalty, act.penalty.suspended),
    // Beside a penalty, no word on firmness means an appeal is pending.
    act.firm ? "firme" : act.penalty && "no firme",
    act.scope,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "1 condenado/a", "5 condenados/as": every status label ends in "o/a". */
export function statusCount(status: CaseStatus, n: number): string {
  const label = statusConfig[status].label.toLowerCase();
  return `${n} ${n === 1 ? label : label.replace(/o\/a$/, "os/as")}`;
}

/** How many hold each status, most severe first, absent statuses dropped. */
export const statusTally = (statuses: readonly CaseStatus[]): { status: CaseStatus; n: number }[] =>
  STATUS_SEVERITY.map((status) => ({ status, n: statuses.filter((s) => s === status).length })).filter(({ n }) => n > 0);

export function formatEur(amount: number): string {
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(amount);
}

export const KIND_LABEL: Record<ChangeKind, string> = { nuevo: "Alta", actualizado: "Actualización", eliminado: "Baja" };

/** Anchor of a changelog entry on /cambios. */
export const entryId = (date: string) => `r-${date}`;

/** Neutral, not a status colour: clemency never changes the status shown beside it. */
export const clemencyClassName = "border-border bg-muted text-foreground";

/** "Indultado/a (parcial)", "Amnistiado/a". */
export function clemencyLabel(c: Clemency): string {
  return c.kind === "indulto" ? `Indultado/a (${c.scope})` : "Amnistiado/a";
}

/**
 * Short suffix for the penalty column. Names the measure, not the penalty: a partial indulto
 * may have remitted a part (prison) that the displayed penalty no longer shows.
 */
export function clemencySuffix(c: Clemency): string {
  return c.kind === "indulto" ? `indulto ${c.scope}` : "amnistía";
}
