import { describe, expect, it, vi } from "vitest";

import { errorCodeOf, errorMessageOf, errorStatusOf } from "@/lib/api/api-client";
import { ApiHttpError, createHttpClient } from "@/lib/api/http-client";

const BASE = "https://api.example.test";

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function clientWith(...responses: (Response | Error)[]) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const r of responses) {
    if (r instanceof Error) fetchMock.mockRejectedValueOnce(r);
    else fetchMock.mockResolvedValueOnce(r);
  }
  return { fetchMock, client: createHttpClient({ baseUrl: BASE, configError: null, fetch: fetchMock }) };
}

describe("createHttpClient", () => {
  it("fails with 503 when the API is not configured — no request, no mock fallback", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = createHttpClient({ baseUrl: null, configError: "API missing", fetch: fetchMock });
    await expect(client("/api/v1/users")).rejects.toMatchObject({ status: 503, code: "api_not_configured", message: "API missing" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends cookies, JSON body and query params", async () => {
    const { client, fetchMock } = clientWith(jsonResponse(200, { ok: true }));
    await client("/api/v1/users", { method: "POST", body: { a: 1 }, query: { page: 2, q: "", status: undefined } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/api/v1/users?page=2`);
    expect(init).toMatchObject({ method: "POST", credentials: "include", body: '{"a":1}' });
  });

  it("parses the unified error body", async () => {
    const { client } = clientWith(
      jsonResponse(403, { error: { code: "last_super_admin", message: "Nope.", request_id: "req-1" } }),
    );
    const error = await client("/x").catch((e) => e);
    expect(error).toBeInstanceOf(ApiHttpError);
    expect(error).toMatchObject({ status: 403, code: "last_super_admin", message: "Nope.", requestId: "req-1" });
    // Only server errors carry the reference support needs to find the request.
    expect(errorMessageOf(error)).toBe("Nope.");
    expect(errorMessageOf(new ApiHttpError(500, "internal", "Oops.", "req-2"))).toBe("Oops. (ref req-2)");
    expect(errorCodeOf(error)).toBe("last_super_admin");
    expect(errorStatusOf(error)).toBe(403);
  });

  it("handles FastAPI's default {detail} body and non-JSON bodies", async () => {
    const { client } = clientWith(
      jsonResponse(404, { detail: "User not found" }),
      new Response("<html>bad gateway</html>", { status: 502, headers: { "x-request-id": "req-2" } }),
    );
    await expect(client("/a")).rejects.toMatchObject({ status: 404, code: "http_404", message: "User not found" });
    await expect(client("/b")).rejects.toMatchObject({ status: 502, code: "http_502", requestId: "req-2" });
  });

  it("reports network failures as status 0", async () => {
    const { client } = clientWith(new TypeError("Failed to fetch"));
    await expect(client("/a")).rejects.toMatchObject({ status: 0, code: "network_error" });
  });

  it("returns undefined for 204", async () => {
    const { client } = clientWith(new Response(null, { status: 204 }));
    await expect(client("/a", { method: "DELETE" })).resolves.toBeUndefined();
  });

  it("returns the CSRF cookie with changes only", async () => {
    document.cookie = "wms_csrf=token%2F1";
    const { client, fetchMock } = clientWith(jsonResponse(200, {}), jsonResponse(200, {}));
    await client("/a");
    await client("/a", { method: "POST" });
    expect(fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get("X-CSRF-Token"))).toEqual([null, "token/1"]);
  });

  it("sends files as multipart and gives field errors back", async () => {
    const { client, fetchMock } = clientWith(jsonResponse(422, { error: { code: "invalid", message: "Check the fields.", fields: { file: ["Too big."] } } }));
    const body = new FormData();
    await expect(client("/a", { method: "POST", body })).rejects.toMatchObject({ status: 422, fields: { file: ["Too big."] } });
    expect(fetchMock.mock.calls[0][1]?.body).toBe(body);
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).has("Content-Type")).toBe(false);
  });
});
