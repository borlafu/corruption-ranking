"use client";

import { useEffect, useState } from "react";
import type { SuspectDetail } from "@/lib/schema";
import { detailPath } from "@/lib/suspects";

// One request per record per visit; a failed one is dropped so the next open retries.
const cache = new Map<number, Promise<SuspectDetail>>();

function loadDetail(id: number): Promise<SuspectDetail> {
  const cached = cache.get(id);
  if (cached) return cached;
  const pending = fetch(detailPath(id)).then((r) => {
    if (!r.ok) throw new Error(`${detailPath(id)}: HTTP ${r.status}`);
    return r.json() as Promise<SuspectDetail>;
  });
  pending.catch(() => cache.delete(id));
  cache.set(id, pending);
  return pending;
}

type State = { id: number; detail?: SuspectDetail; failed: boolean };

/** A record's `SuspectDetail`: undefined while loading, `failed` if the request failed. */
export function useDetail(id: number): Omit<State, "id"> {
  const [state, setState] = useState<State>({ id, failed: false });
  useEffect(() => {
    let live = true;
    loadDetail(id).then(
      (detail) => live && setState({ id, detail, failed: false }),
      () => live && setState({ id, failed: true }),
    );
    return () => {
      live = false;
    };
  }, [id]);
  return state.id === id ? state : { failed: false };
}
