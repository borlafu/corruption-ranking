import { checkGraph } from "../src/lib/load";
import { normalize } from "../src/lib/schema";

// Fetches every source a verified act cites and checks that its quote is on the page.
// Network-bound, so it runs from the update-data skill, never in CI. Exits 1 on a quote that
// is not found; a page that cannot be fetched or is not HTML (a PDF) is reported apart, since sites block scripts.
// Usage: npm run verify-quotes [-- <cause-id>...]

const TIMEOUT_MS = 20_000;
const CONCURRENCY = 6;

/** Page text as a reader sees it: no scripts, no tags, entities decoded, punctuation and spacing flattened. */
export function flatten(html: string): string {
  const text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    // &oacute; -> o, &ntilde; -> n: accents are dropped below anyway. Any other named entity is punctuation.
    .replace(/&([a-z])(acute|grave|uml|tilde|circ|cedil);/gi, "$1")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/&#(\d+);/g, (_, code) => character(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => character(parseInt(code, 16)));
  return normalize(text).replace(/[^a-z0-9]+/g, " ");
}

const MAX_CODE_POINT = 0x10ffff;
/** A numeric entity out of Unicode's range is junk on the page, not a reason to give the page up. */
const character = (code: number) => (code <= MAX_CODE_POINT ? String.fromCodePoint(code) : " ");

/** Whether the quote is on the page; a quote with no letters or digits would match any page, so it is reported instead. */
export function quoteOn(html: string, quote: string): "ok" | "missing" | "quote has no searchable text" {
  const wanted = flatten(quote).trim();
  if (wanted === "") return "quote has no searchable text";
  return flatten(html).includes(wanted) ? "ok" : "missing";
}

/** The page decoded in the charset its header declares: older regional sites still serve ISO-8859-1. */
async function pageText(response: Response): Promise<string> {
  const charset = /charset=["']?([\w-]+)/i.exec(response.headers.get("content-type") ?? "")?.[1] ?? "utf-8";
  const bytes = await response.arrayBuffer();
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    // An unknown charset label: UTF-8 is what the web defaults to.
    return new TextDecoder().decode(bytes);
  }
}

type Cited = { cause: string; date: string; url: string; quote: string };

async function check({ url, quote }: Cited): Promise<string> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "user-agent": "Mozilla/5.0 (quote check)" } });
    if (!response.ok) return `HTTP ${response.status}`;
    if (!/html|text/i.test(response.headers.get("content-type") ?? "")) return "not a web page (PDF?): check by hand";
    return quoteOn(await pageText(response), quote);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

async function main() {
  const only = new Set(process.argv.slice(2));
  const graph = checkGraph();
  if (!graph.value) throw new Error(graph.issues.join("\n"));
  const { causes } = graph.value;
  const unknown = [...only].filter((id) => !causes.some((c) => c.id === id));
  if (unknown.length > 0) throw new Error(`no such cause: ${unknown.join(", ")}`);
  const cited: Cited[] = causes
    .filter((c) => only.size === 0 || only.has(c.id))
    .flatMap((c) =>
      c.acts.flatMap((a) => (a.verified ? a.sources.flatMap((s) => (s.quote ? [{ cause: c.id, date: a.date ?? "", url: s.url, quote: s.quote }] : [])) : [])),
    );

  const results: { cited: Cited; result: string }[] = [];
  const queue = [...cited];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) results.push({ cited: next, result: await check(next) });
    }),
  );

  const missing = results.filter((r) => r.result === "missing");
  const unreachable = results.filter((r) => r.result !== "ok" && r.result !== "missing");
  const line = ({ cited: c, result }: (typeof results)[number]) => `  ${c.cause} ${c.date} ${c.url}\n    ${result === "missing" ? `"${c.quote}"` : result}`;
  if (missing.length > 0) console.log(`quote not on the page: ${missing.length}\n${missing.map(line).join("\n")}\n`);
  if (unreachable.length > 0) console.log(`could not fetch: ${unreachable.length}\n${unreachable.map(line).join("\n")}\n`);
  console.log(`quotes checked: ${results.length}, found ${results.length - missing.length - unreachable.length}, missing ${missing.length}, unreachable ${unreachable.length}`);
  if (missing.length > 0) process.exitCode = 1;
}

// Runs only as a script, so the test can import `flatten` without touching the network.
if (process.argv[1]?.endsWith("verify-quotes.ts")) void main();
