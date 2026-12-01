import { DataSchema, deriveView, type SuspectDetail } from "@/lib/schema";
import { changelog } from "@/lib/changelog";
import { detailPath } from "@/lib/suspects";
import data from "@/lib/data.json";

// Required by `output: 'export'`: one out/detalle/<id>.json per record, written at build time.
export const dynamic = "force-static";
export const dynamicParams = false;

const fileOf = (id: number) => detailPath(id).split("/").at(-1)!;

const details = new Map<string, SuspectDetail>(
  deriveView(DataSchema.parse(data), changelog).map((c) => [
    fileOf(c.id),
    { summary: c.summary, sourceUrls: c.sourceUrls, history: c.history },
  ]),
);

export function generateStaticParams() {
  return [...details.keys()].map((file) => ({ file }));
}

/** The fields the leaderboard leaves out of the root HTML, for one record. */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const detail = details.get((await params).file);
  return detail ? Response.json(detail) : new Response("Not found", { status: 404 });
}
