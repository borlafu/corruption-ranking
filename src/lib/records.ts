import { changelog } from "@/lib/changelog";
import type { Graph } from "@/lib/graph";
import { loadData } from "@/lib/load";
import type { Suspect } from "@/lib/schema";

const data = loadData(changelog);

/**
 * Every record, compiled from `src/lib/data` and validated once at build time. Server-only: it
 * reads the file system, so a client component that imports it fails the build.
 */
export const suspects: Suspect[] = data.suspects;

/** The stored model those records are compiled from: people, courts and each cause's acts. */
export const graph: Graph = data.graph;
