import { graphJsonLd } from "@/lib/jsonld";
import { graph, suspects } from "@/lib/records";

// Required by `output: 'export'`: emitted once at build time as out/datos/graph.jsonld.
export const dynamic = "force-static";

/** The same data as linked data. Hosting sets the type again in firebase.json: this header is build-time only. */
export function GET() {
  return new Response(JSON.stringify(graphJsonLd(graph, suspects)), {
    headers: { "Content-Type": "application/ld+json; charset=utf-8" },
  });
}
