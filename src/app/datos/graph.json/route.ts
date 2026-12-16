import { openData } from "@/lib/jsonld";
import { graph } from "@/lib/records";

// Required by `output: 'export'`: emitted once at build time as out/datos/graph.json.
export const dynamic = "force-static";

/** The stored model as one file: people, courts and each cause's acts, with their sources and quotes. */
export function GET() {
  return Response.json(openData(graph));
}
