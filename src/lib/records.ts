import { changelog } from "@/lib/changelog";
import { loadSuspects } from "@/lib/load";
import type { Suspect } from "@/lib/schema";

/**
 * Every record, compiled from `src/lib/data` and validated once at build time. Server-only: it
 * reads the file system, so a client component that imports it fails the build.
 */
export const suspects: Suspect[] = loadSuspects(changelog);
