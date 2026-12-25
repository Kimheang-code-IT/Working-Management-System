import { RUNTIME, UNAVAILABLE_MESSAGE } from "@/lib/config/runtime";

/**
 * Minimal fetch wrapper for the FastAPI backend.
 *
 * - Sends the session cookie (`credentials: "include"`); no token is ever
 *   kept in localStorage.
 * - Turns every non-2xx response into an `ApiHttpError` carrying the status,
 *   the backend's error `code` and `request_id` (unified error body).
 * - Never falls back to mock data: a missing configuration, a network error
 *   or a server error is reported as an error, not hidden.
 */

/** Every failed response has this body. */
type ApiErrorBody = { error: { code: string; message: string; request_id?: string; fields?: Record<string, string[]> } };

export class ApiHttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string | null;
  readonly fields?: Record<string, string[]>;

  constructor(status: number, code: string, message: string, requestId: string | null = null, fields?: Record<string, string[]>) {
    super(message);
    this.name = "ApiHttpError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.fields = fields;
  }
}

export type HttpRequest = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Sent as JSON; FormData is sent as a multipart upload and a file as it is. */
  body?: unknown;
  /** Extra request headers (e.g. the reauthentication grant). */
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Return the raw file instead of JSON. */
  blob?: boolean;
};

export type HttpClientConfig = {
  baseUrl: string | null;
  configError: string | null;
  fetch?: typeof fetch;
};

const STATUS_FALLBACK: Record<number, string> = {
  400: "The request was not valid.",
  401: "Your session has ended. Sign in again.",
  403: "You don't have permission to do that.",
  404: "Not found.",
  409: "That conflicts with the current state. Refresh and try again.",
  413: "The upload is too large.",
  422: "Some fields are not valid.",
  429: "Too many requests. Wait a moment and try again.",
};

function isErrorBody(value: unknown): value is ApiErrorBody {
  const error = (value as ApiErrorBody | null)?.error;
  return !!error && typeof error.code === "string" && typeof error.message === "string";
}

/** Builds an error from a failed response; tolerates non-JSON bodies. */
async function errorFromResponse(response: Response): Promise<ApiHttpError> {
  const requestId = response.headers.get("x-request-id");
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Not JSON (proxy error page, empty body…) — fall through to the status text.
  }
  if (isErrorBody(body)) {
    return new ApiHttpError(response.status, body.error.code, body.error.message, body.error.request_id ?? requestId, body.error.fields);
  }
  // FastAPI's default `{"detail": "..."}` shape, until the unified handler exists.
  const detail = (body as { detail?: unknown } | null)?.detail;
  const message = typeof detail === "string" ? detail : (STATUS_FALLBACK[response.status] ?? `Request failed (${response.status}).`);
  return new ApiHttpError(response.status, `http_${response.status}`, message, requestId);
}

/** The API sets a readable `wms_csrf` cookie; changes must send it back. */
function csrfHeader(method = "GET"): Record<string, string> {
  if (method === "GET" || typeof document === "undefined") return {};
  const token = /(?:^|; )wms_csrf=([^;]+)/.exec(document.cookie)?.[1];
  return token ? { "X-CSRF-Token": decodeURIComponent(token) } : {};
}

export function createHttpClient(config: HttpClientConfig) {
  const doFetch = config.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));

  return async function request<T>(path: string, options: HttpRequest = {}): Promise<T> {
    if (!config.baseUrl) {
      throw new ApiHttpError(503, "api_not_configured", config.configError ?? "The API is not configured.");
    }
    const url = new URL(path, `${config.baseUrl}/`);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
    }

    const multipart = options.body instanceof FormData;
    const file = options.body instanceof Blob;
    let response: Response;
    try {
      response = await doFetch(url.toString(), {
        method: options.method ?? "GET",
        credentials: "include",
        headers: {
          Accept: "application/json",
          ...(options.body !== undefined && !multipart ? { "Content-Type": file ? "application/octet-stream" : "application/json" } : {}),
          ...csrfHeader(options.method),
          ...options.headers,
        },
        body: multipart || file
          ? (options.body as FormData | Blob)
          : options.body !== undefined
            ? JSON.stringify(options.body)
            : undefined,
        signal: options.signal,
      });
    } catch (error) {
      if ((error as Error)?.name === "AbortError") throw error;
      throw new ApiHttpError(0, "network_error", "Can't reach the server. Check your connection and try again.");
    }

    if (!response.ok) throw await errorFromResponse(response);
    if (response.status === 204) return undefined as T;
    if (options.blob) return (await response.blob()) as T;
    try {
      return (await response.json()) as T;
    } catch {
      throw new ApiHttpError(response.status, "invalid_response", "The API returned a response that could not be read.");
    }
  };
}

export type HttpClient = ReturnType<typeof createHttpClient>;

/** The app's client, configured from NEXT_PUBLIC_WMS_API_BASE_URL. */
export const http: HttpClient = createHttpClient({ baseUrl: RUNTIME.apiBaseUrl, configError: RUNTIME.configError && UNAVAILABLE_MESSAGE });
