"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { errorMessageOf, keyOf, read, useDataVersion, type Query } from "@/lib/api/api-client";
import { changedSince, getDataVersion } from "@/lib/api/data-version";
import type { Page } from "@/lib/api/types";

/** The API's largest page. Several loaded pages are read again in blocks of this size. */
const BLOCK = 200;
/** Lists longer than this ignore the regular refresh; only a real change loads them again. */
const LIVE_LIMIT = 1000;

type Job = "first" | "refresh" | "more";
type State<T> = {
  path: string | null; key: string | null; items: T[]; pages: number; data?: Page<T>
  /** Data version the items were read at. */
  version: number; loadingMore: boolean; failed?: { job: Job; message: string }
};
const EMPTY = { path: null, key: null, items: [], pages: 0, version: -1, loadingMore: false };

export type InfiniteList<T> = {
  items: T[]; total: number
  /** The answer that came last, for what a list sends besides its items (report columns). */
  data: Page<T> | undefined
  /** Nothing to show yet. */
  loading: boolean
  /** Another search, filter or order is loading; the old rows are still on screen. */
  stale: boolean
  loadingMore: boolean; hasMore: boolean; error: string | undefined
  /** Changes when the list starts again from the top. */
  listKey: string | null
  loadMore: () => void; retry: () => void
};

/**
 * Reads a paged list piece by piece. Only one request counts at a time: a newer one makes the answer of an older one
 * worthless. When the total changed meanwhile, positions have moved, so everything loaded so far is read again instead
 * of adding a page that would repeat or skip records.
 */
export function useInfiniteQuery<T>(path: string | null, query: Query, pageSize: number, idOf: (row: T) => string | undefined): InfiniteList<T> {
  const version = useDataVersion();
  const key = path === null ? null : keyOf(path, query);
  const [state, setState] = useState<State<T>>(EMPTY);
  // The same as `state`, but always current inside requests.
  const live = useRef<State<T>>(EMPTY);
  const wanted = useRef({ path, key, query, idOf });
  const run = useRef(0);
  const job = useRef<Job | null>(null);

  const load = useCallback(async (next: Job) => {
    const { path, key, query, idOf } = wanted.current;
    if (path === null) return;
    const mine = ++run.current;
    const put = (patch: Partial<State<T>>) => setState((live.current = { ...live.current, ...patch }));
    const get = (page: number, page_size: number, fresh = false) => read<Page<T>>(path, { ...query, page, page_size }, fresh).promise as Promise<Page<T>>;
    // A page that was on its way when a refresh starts is loaded with it.
    const pages = next === "first" ? 1 : live.current.pages + (next === "more" || job.current === "more" ? 1 : 0);
    const started = getDataVersion();
    job.current = next;
    if (next === "more") put({ loadingMore: true, failed: undefined });

    const from = (count: number, fresh = false) => async () => {
      const size = count === 1 ? pageSize : BLOCK;
      const answers: Page<T>[] = [];
      for (let page = 1; (page - 1) * size < count * pageSize; page++) {
        const answer = await get(page, size, fresh);
        if (mine !== run.current) return null;
        answers.push(answer);
        if (page * size >= answer.total) break;
      }
      return { items: unique(answers.flatMap((a) => a.items), idOf).slice(0, count * pageSize), data: answers.at(-1)! };
    };
    const append = async () => {
      const answer = await get(pages, pageSize);
      if (mine !== run.current) return null;
      const now = live.current;
      return answer.total === now.data?.total ? { items: unique([...now.items, ...answer.items], idOf), data: answer } : from(pages, true)();
    };

    try {
      const result = await (next === "more" ? append() : from(pages)());
      if (!result || mine !== run.current) return;
      job.current = null;
      put({ ...result, path, key, pages, version: next === "more" ? live.current.version : started, loadingMore: false, failed: undefined });
    } catch (error) {
      if (mine !== run.current) return;
      job.current = null;
      const failed = { job: next, message: errorMessageOf(error) };
      // Rows that are still right stay on screen; those of another search don't.
      put(next === "first" ? { path, key, items: [], pages: 0, data: undefined, loadingMore: false, failed } : { loadingMore: false, failed });
    }
  }, [pageSize]);

  useEffect(() => {
    wanted.current = { path, key, query, idOf };
  });
  useEffect(() => {
    const now = live.current;
    if (now.key !== key || !now.pages) void load("first");
    else if (now.items.length <= LIVE_LIMIT || changedSince(now.version)) void load("refresh");
  }, [key, version, load]);
  useEffect(() => () => void run.current++, []);

  const loadMore = useCallback(() => {
    const now = live.current;
    if (job.current || now.failed || now.key !== wanted.current.key || now.items.length >= (now.data?.total ?? 0)) return;
    void load("more");
  }, [load]);
  const retry = useCallback(() => {
    const failed = live.current.failed?.job ?? "first";
    if (failed === "first") setState((live.current = { ...live.current, failed: undefined }));
    void load(failed);
  }, [load]);

  const shown = state.path === path ? state : (EMPTY as State<T>);
  return useMemo(() => {
    const total = shown.data?.total ?? 0;
    const stale = shown.key !== key;
    return {
      items: shown.items, total, data: shown.data, loading: path !== null && !shown.data && (!shown.failed || stale), stale: !!shown.data && stale,
      loadingMore: shown.loadingMore, hasMore: !stale && shown.items.length < total, error: stale ? undefined : shown.failed?.message, listKey: shown.key, loadMore, retry,
    };
  }, [shown, key, path, loadMore, retry]);
}

/** The first of each record. Rows without an id are kept. */
function unique<T>(rows: T[], idOf: (row: T) => string | undefined): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const id = idOf(row);
    if (id === undefined) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
