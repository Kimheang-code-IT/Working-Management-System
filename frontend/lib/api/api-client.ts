"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { bumpVersion, getDataVersion, subscribeData } from "@/lib/api/data-version";
import { ApiHttpError, http, type HttpRequest } from "@/lib/api/http-client";
import { RUNTIME } from "@/lib/config/runtime";
import { clearProblem, showProblem } from "@/lib/problem";

/**
 * The one way screens talk to the API: `api.get("/projects")`, `useQuery("/projects")`.
 *
 * Paths are those of the REST API without the /api/v1 prefix. In mock mode the same request goes to the in-browser
 * server in lib/mock, which answers with the same shapes, permissions and errors. A failed request to the real API
 * never falls back to the mock.
 */

export type Query = NonNullable<HttpRequest["query"]>;

const PREFIX = "/api/v1";
const MAX_AGE_MS = 30_000;

async function send<T>(path: string, options: HttpRequest): Promise<T> {
  if (RUNTIME.mode === "mock") return (await import("@/lib/mock/server")).handle<T>(path, options);
  return http<T>(`${PREFIX}${path}`, options);
}

/** Every change makes open screens load again. */
async function change<T>(method: HttpRequest["method"], path: string, body?: unknown): Promise<T> {
  const result = await send<T>(path, { method, body });
  clearProblem();
  clearApiCache();
  bumpVersion();
  return result;
}

export const api = {
  get: <T,>(path: string, query?: Query) => send<T>(path, { query }),
  post: <T = void,>(path: string, body?: unknown) => change<T>("POST", path, body),
  patch: <T = void,>(path: string, body: unknown) => change<T>("PATCH", path, body),
  put: <T = void,>(path: string, body: unknown) => change<T>("PUT", path, body),
  delete: <T = void,>(path: string) => change<T>("DELETE", path),
  /** Files: document contents and report exports. */
  blob: (path: string, query?: Query) => send<Blob>(path, { query, blob: true }),
};

// ── Reads ──────────────────────────────────────────────────────────────────

type Entry = { promise: Promise<unknown>; at: number; version: number; value?: unknown };
const cache = new Map<string, Entry>();

/** Another account must never see what the last one loaded. */
export function clearApiCache(): void {
  cache.clear();
}

export const keyOf = (path: string, query?: Query) =>
  `${path}?${JSON.stringify(Object.entries(query ?? {}).filter(([, value]) => value !== undefined && value !== null && value !== ""))}`;

/** One request per address and data version, however many screens ask. `fresh` skips what is remembered. */
export function read<T>(path: string, query?: Query, fresh = false): Entry {
  const key = keyOf(path, query);
  const hit = cache.get(key);
  if (!fresh && hit && hit.version === getDataVersion() && Date.now() - hit.at < MAX_AGE_MS) return hit;
  if (cache.size > 300) cache.clear();
  const entry: Entry = { promise: api.get<T>(path, query), at: Date.now(), version: getDataVersion() };
  cache.set(key, entry);
  entry.promise.then(
    (value) => (entry.value = value),
    () => cache.get(key) === entry && cache.delete(key), // errors are never remembered
  );
  return entry;
}

export function useDataVersion(): number {
  return useSyncExternalStore(subscribeData, getDataVersion, getDataVersion);
}

/** Loads every open query again: Refresh buttons and display settings. */
export function refreshQueries(): void {
  clearApiCache();
  bumpVersion();
}

/** The same for timers, when nothing is known to have changed. Very long lists skip it. */
export function lookForNews(): void {
  clearApiCache();
  bumpVersion(true);
}

export type QueryState<T> = { data: T | undefined; error: string | undefined; status: number | undefined; loading: boolean };

/**
 * Reads `path` and reads it again when anything changes. Pass null to wait. While a new page or filter loads, the
 * previous result stays on screen as long as the path is the same.
 */
export function useQuery<T>(path: string | null, query?: Query): QueryState<T> {
  const version = useDataVersion();
  const key = path === null ? null : keyOf(path, query);
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string; status?: number }>({ path: null });
  const latest = useRef(query);
  useEffect(() => {
    latest.current = query;
  });

  useEffect(() => {
    if (path === null) return;
    let alive = true;
    read<T>(path, latest.current).promise.then(
      (data) => alive && setState({ path, data: data as T }),
      (error: unknown) => alive && setState({ path, error: errorMessageOf(error), status: errorStatusOf(error) }),
    );
    return () => {
      alive = false;
    };
  }, [path, key, version]);

  const current = state.path === path ? state : undefined;
  return {
    data: current?.data,
    error: current?.error,
    status: current?.status,
    loading: path !== null && current === undefined,
  };
}

// ── Errors and actions ─────────────────────────────────────────────────────

export function errorMessageOf(error: unknown): string {
  // The reference lets support find the request in server logs.
  if (error instanceof ApiHttpError) return error.requestId && error.status >= 500 ? `${error.message} (ref ${error.requestId})` : error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Try again.";
}

export function errorCodeOf(error: unknown): string | undefined {
  return error instanceof ApiHttpError ? error.code : undefined;
}

export function errorStatusOf(error: unknown): number | undefined {
  return error instanceof ApiHttpError ? error.status : undefined;
}

/** Runs a button's action: tracks pending and shows a failure in the problem line. True when it worked. */
export function useAction(): { pending: boolean; run: (action: () => Promise<unknown>) => Promise<boolean> } {
  const [pending, setPending] = useState(false);
  const run = useCallback(async (action: () => Promise<unknown>) => {
    setPending(true);
    try {
      await action();
      return true;
    } catch (error) {
      showProblem(errorMessageOf(error));
      return false;
    } finally {
      setPending(false);
    }
  }, []);
  return { pending, run };
}

/** Saves a file that may be too large for the browser's memory: the real API sends it straight to the disk. */
export async function downloadFile(path: string, filename: string): Promise<void> {
  if (RUNTIME.mode === "mock") return saveBlob(await api.blob(path), filename);
  const link = document.createElement("a");
  link.href = `${RUNTIME.apiBaseUrl}${PREFIX}${path}`;
  // A new tab closes by itself when the download starts, and shows the reason if it can't.
  link.target = "_blank";
  link.rel = "noopener";
  link.click();
}

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
