import { describe, expect, it, vi } from "vitest";

import { makeHttpApi } from "@/lib/api/adapters/http-adapter";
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
    await expect(client("/api/v1/admin/users")).rejects.toMatchObject({ status: 503, code: "api_not_configured", message: "API missing" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends cookies, JSON body and query params", async () => {
    const { client, fetchMock } = clientWith(jsonResponse(200, { ok: true }));
    await client("/api/v1/admin/users", { method: "POST", body: { a: 1 }, query: { page: 2, q: "", status: undefined } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/api/v1/admin/users?page=2`);
    expect(init).toMatchObject({ method: "POST", credentials: "include", body: '{"a":1}' });
  });

  it("parses the unified error body", async () => {
    const { client } = clientWith(
      jsonResponse(403, { error: { code: "last_super_admin", message: "Nope.", request_id: "req-1" } }),
    );
    const error = await client("/x").catch((e) => e);
    expect(error).toBeInstanceOf(ApiHttpError);
    expect(error).toMatchObject({ status: 403, code: "last_super_admin", message: "Nope.", requestId: "req-1" });
    expect(errorMessageOf(error)).toBe("Nope. (ref req-1)");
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
});

describe("http adapter", () => {
  const sessionDto = {
    user: {
      id: "u1",
      name: "Ana",
      email: "ana@example.test",
      position: null,
      platform_role: "admin",
      active_workspace: { id: "w1", name: "W", role: "member" },
    },
    signed_in_at: "2026-12-01T00:00:00Z",
  };

  it("maps the session and marks it as not demo", async () => {
    const { client } = clientWith(jsonResponse(200, sessionDto));
    const session = await makeHttpApi(client).auth.getSession();
    expect(session).toMatchObject({ demo: false, user: { id: "u1", role: "member", platformRole: "admin" } });
  });

  it("treats 401 as signed out but surfaces other failures", async () => {
    const { client } = clientWith(
      jsonResponse(401, { error: { code: "unauthorized", message: "x", request_id: "r" } }),
      jsonResponse(500, { error: { code: "internal", message: "Server error", request_id: "r2" } }),
    );
    const api = makeHttpApi(client);
    await expect(api.auth.getSession()).resolves.toBeNull();
    await expect(api.auth.getSession()).rejects.toMatchObject({ status: 500 });
  });

  it("reads every page of the admin user list", async () => {
    const userDto = (id: string) => ({
      id,
      name: id,
      email: `${id}@x.test`,
      position: null,
      platform_role: null,
      status: id === "b" ? "suspended" : "active",
      created_at: "2026-01-01T00:00:00Z",
      last_login_at: null,
      memberships: [{ workspace_id: "w1", workspace_name: "W", role: "owner", disabled: false }],
    });
    const { client, fetchMock } = clientWith(
      jsonResponse(200, { items: [userDto("a")], page: 1, page_size: 100, total: 2 }),
      jsonResponse(200, { items: [userDto("b")], page: 2, page_size: 100, total: 2 }),
    );
    const users = await makeHttpApi(client).platform.listUsers();
    expect(users.map((u) => [u.id, u.disabled, u.role])).toEqual([
      ["a", false, "owner"],
      ["b", true, "owner"],
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("sends role changes to the super-admin endpoint", async () => {
    const { client, fetchMock } = clientWith(new Response(null, { status: 204 }));
    await makeHttpApi(client).platform.setPlatformRole("u/2", null);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/api/v1/admin/users/u%2F2/platform-role`);
    expect(init).toMatchObject({ method: "PUT", body: '{"platform_role":null}' });
  });

});
