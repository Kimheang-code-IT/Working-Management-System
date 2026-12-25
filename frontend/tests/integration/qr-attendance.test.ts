import encodeQR from "qr";
import { decodeQR } from "qr/decode.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { codeFrom, scanUrl } from "@/features/attendance/qr-code";
import type { AttendanceDay, AttendanceStation, AttendanceSummary, AttendanceToday, Page, ScanResult, StationDisplay, WorkspaceSettings } from "@/lib/api/types";
import { db, resetDb } from "@/lib/mock/db";
import { handle } from "@/lib/mock/server";

/** QR attendance rules of the mock API. The clock is Wednesday 2026-10-07, 10:00 in Phnom Penh; bopha is emp-05. */

const get = <T>(path: string, query?: Record<string, string>) => handle<T>(path, { query });
const post = <T>(path: string, body: unknown = {}) => handle<T>(path, { method: "POST", body });
const patch = <T>(path: string, body: unknown) => handle<T>(path, { method: "PATCH", body });
const as = (name: string) => post("/auth/login", { email: `${name}@example.com`, password: "password1" });
const later = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000);
const code = (value: string) => ({ code: value });
const OFFICE = { latitude: 11.5564, longitude: 104.9282, accuracy: 15 };

let key = "";
let attempt = 0;
const shown = () => post<StationDisplay>("/attendance/display", { key });
const scan = (action: string, text: string, extra: object = {}) => post<ScanResult>("/attendance/scan", { code: text, action, request_id: `r${++attempt}`, ...extra });
/** Changes the attendance settings as the administrator, then signs `name` in. */
async function rules(attendance: Partial<WorkspaceSettings["attendance"]>, name = "bopha") {
  await as("sokha");
  await patch("/settings", { attendance });
  await as(name);
}
const mine = () => db().attendance.filter((a) => a.employee_id === "emp-05" && a.date === "2026-10-07");

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date("2026-10-07T03:00:00.000Z"), toFake: ["Date"] });
  localStorage.clear();
  resetDb();
  await as("sokha");
  key = (await get<{ key: string }>("/attendance-stations/sta-main/display-key")).key;
  await as("bopha");
});
afterEach(() => vi.useRealTimers());

describe("scanning", () => {
  it("checks in, then out, and closes the day", async () => {
    expect(await get<AttendanceToday>("/attendance/today")).toMatchObject({ next_action: "check_in", qr: { enabled: true, required: false } });
    const first = await scan("check_in", (await shown()).code);
    expect(first).toMatchObject({ action: "check_in", station: "Main entrance", day: { check_in_at: "2026-10-07T03:00:00.000Z", check_in_station: "Main entrance", check_out_at: null, status: "late" } });
    expect(await get<AttendanceToday>("/attendance/today")).toMatchObject({ next_action: "check_out" });
    later(7 * 60); // 17:00
    expect(await scan("check_out", (await shown()).code)).toMatchObject({ action: "check_out", day: { worked_minutes: 360, early_minutes: 0 } });
    await expect(scan("check_in", (await shown()).code)).rejects.toMatchObject(code("attendance_closed"));
    expect(await get<AttendanceToday>("/attendance/today")).toMatchObject({ next_action: null });
  });

  it("never checks out by accident", async () => {
    const body = { code: (await shown()).code, action: "check_in", request_id: "same" };
    const first = await post<ScanResult>("/attendance/scan", body);
    // Sent again after a lost answer, even when the code has expired since.
    later(2);
    expect(await post("/attendance/scan", body)).toEqual(first);
    await expect(scan("check_in", (await shown()).code)).rejects.toMatchObject(code("already_checked_in"));
    await expect(scan("check_out", (await shown()).code)).rejects.toMatchObject(code("too_soon"));
    expect(mine()).toMatchObject([{ check_out_at: null }]);
  });

  it("uses the server's clock and the signed-in person, whatever is sent", async () => {
    await scan("check_in", (await shown()).code, { employee_id: "emp-06", check_in_at: "2026-10-07T01:00:00.000Z", status: "present" });
    expect(mine()).toMatchObject([{ check_in_at: "2026-10-07T03:00:00.000Z" }]);
    expect(db().attendance.some((a) => a.employee_id === "emp-06" && a.date === "2026-10-07")).toBe(false);
  });

  it("refuses expired, foreign, changed and replaced codes, and keeps the attempts", async () => {
    const old = (await shown()).code;
    later(1);
    await expect(scan("check_in", old)).rejects.toMatchObject(code("qr_expired"));
    await expect(scan("check_in", "https://example.com/menu")).rejects.toMatchObject(code("qr_invalid"));
    await expect(scan("check_in", key)).rejects.toMatchObject(code("qr_invalid"));
    const longer = atob((await shown()).code.replace(/-/g, "+").replace(/_/g, "/")).replace(/\|(\d{10})\|/, "|9999999999|");
    await expect(scan("check_in", btoa(longer))).rejects.toMatchObject(code("qr_invalid"));
    const fresh = (await shown()).code;
    await as("sokha");
    await post("/attendance-stations/sta-main/renew");
    await as("bopha");
    await expect(scan("check_in", fresh)).rejects.toMatchObject(code("qr_revoked"));
    await expect(shown()).rejects.toMatchObject(code("display_ended"));
    expect(mine()).toEqual([]);
    expect(db().scans.map((s) => s.result)).toEqual(["qr_revoked", "qr_invalid", "qr_invalid", "qr_invalid", "qr_expired"]);
  });

  it("refuses stations that are off or revoked", async () => {
    const { code: current } = await shown();
    await as("sokha");
    await patch("/attendance-stations/sta-main", { is_enabled: false });
    await expect(shown()).rejects.toMatchObject(code("station_disabled"));
    await as("bopha");
    await expect(scan("check_in", current)).rejects.toMatchObject(code("station_disabled"));
    await as("sokha");
    await post("/attendance-stations/sta-main/revoke");
    await expect(patch("/attendance-stations/sta-main", { is_enabled: true })).rejects.toMatchObject(code("conflict"));
    await as("bopha");
    await expect(scan("check_in", current)).rejects.toMatchObject(code("qr_revoked"));
  });

  it("limits how often one person can scan", async () => {
    for (let i = 0; i < 10; i++) await expect(scan("check_in", "nonsense")).rejects.toMatchObject(code("qr_invalid"));
    await expect(scan("check_in", (await shown()).code)).rejects.toMatchObject(code("too_many_requests"));
    later(2);
    await scan("check_in", (await shown()).code);
  });

  it("refuses people on leave, without a profile and signed out", async () => {
    db().requests.push({ ...db().requests[0], id: "r-leave", kind: "leave", employee_id: "emp-05", status: "approved", day_part: "full", start_date: "2026-10-07", end_date: "2026-10-07" });
    await expect(scan("check_in", (await shown()).code)).rejects.toMatchObject(code("attendance_closed"));
    db().requests = [];
    db().employees.find((e) => e.id === "emp-05")!.status = "inactive";
    await expect(scan("check_in", (await shown()).code)).rejects.toMatchObject(code("attendance_closed"));
    db().employees.find((e) => e.id === "emp-05")!.user_id = null;
    await expect(scan("check_in", (await shown()).code)).rejects.toMatchObject({ status: 403 });
    await post("/auth/logout");
    await expect(scan("check_in", (await shown()).code)).rejects.toMatchObject({ status: 401 });
  });
});

describe("attendance settings", () => {
  it("can require the QR code", async () => {
    await rules({ qr_required: true });
    expect(await get<AttendanceToday>("/attendance/today")).toMatchObject({ next_action: "check_in", can_check_in: false });
    await expect(post("/attendance/check-in")).rejects.toMatchObject(code("qr_required"));
    await scan("check_in", (await shown()).code);
    await expect(post("/attendance/check-out")).rejects.toMatchObject(code("qr_required"));
  });

  it("accepts only the chosen kind of code", async () => {
    const dynamic = (await shown()).code;
    await rules({ qr_mode: "static" });
    const printed = await shown();
    expect(printed).toMatchObject({ mode: "static", expires_at: null, refresh_seconds: null });
    await expect(scan("check_in", dynamic)).rejects.toMatchObject(code("qr_wrong_mode"));
    later(60);
    await scan("check_in", printed.code);
    await rules({ qr_enabled: false });
    await expect(shown()).rejects.toMatchObject(code("qr_disabled"));
    await expect(scan("check_out", printed.code)).rejects.toMatchObject(code("qr_disabled"));
  });

  it("checks the distance to the office", async () => {
    await rules({ gps_required: true });
    const { code: current } = await shown();
    await expect(scan("check_in", current)).rejects.toMatchObject(code("location_required"));
    await expect(scan("check_in", current, { ...OFFICE, accuracy: 900 })).rejects.toMatchObject(code("location_inaccurate"));
    await expect(scan("check_in", current, { ...OFFICE, latitude: 11.5664 })).rejects.toMatchObject(code("outside_area"));
    await scan("check_in", current, { ...OFFICE, latitude: 11.5569 });
    expect(db().scans[0]).toMatchObject({ result: "accepted", distance_m: 56, accuracy_m: 15 });
  });

  it("uses each station's own position with several locations", async () => {
    await as("sokha");
    await patch("/attendance-stations/sta-main", { latitude: 13.3633, longitude: 103.8564, radius_m: 50 });
    await rules({ gps_required: true, multiple_locations: true });
    const { code: current } = await shown();
    await expect(scan("check_in", current, OFFICE)).rejects.toMatchObject(code("outside_area"));
    await scan("check_in", current, { latitude: 13.3633, longitude: 103.8564, accuracy: 10 });
  });

  it("refuses settings that would lock everyone out", async () => {
    await as("sokha");
    const change = (attendance: object) => patch("/settings", { attendance });
    await expect(change({ latitude: null, longitude: null, gps_required: true })).rejects.toMatchObject({ status: 422 });
    await expect(change({ latitude: null })).rejects.toMatchObject({ status: 422 });
    await expect(change({ qr_interval_seconds: 5 })).rejects.toMatchObject({ status: 422 });
    await expect(change({ qr_enabled: false, qr_required: true })).rejects.toMatchObject({ status: 422 });
    await post("/attendance-stations", { name: "Back door" });
    await expect(change({ gps_required: true, multiple_locations: true })).rejects.toMatchObject({ status: 409 });
    for (const s of await get<AttendanceStation[]>("/attendance-stations")) await post(`/attendance-stations/${s.id}/revoke`);
    await expect(change({ qr_required: true })).rejects.toMatchObject({ status: 409 });
  });

  it("can turn corrections off", async () => {
    const row = () => get<Page<AttendanceDay>>("/attendance", { employee_id: "emp-05", date_from: "2026-10-06", date_to: "2026-10-06" }).then((p) => p.items[0]);
    await as("sokha");
    expect(await row()).toMatchObject({ can_correct: true });
    expect(await get<AttendanceSummary>("/attendance/summary")).toMatchObject({ can_record: true });
    await patch("/settings", { attendance: { allow_corrections: false } });
    const day = await row();
    expect(day).toMatchObject({ can_correct: false });
    expect(await get<AttendanceSummary>("/attendance/summary")).toMatchObject({ can_record: false });
    await expect(post(`/attendance/${day.id}/correct`, { check_in_at: "2026-10-06T01:00:00Z", reason: "Forgot" })).rejects.toMatchObject({ status: 403 });
  });
});

describe("stations", () => {
  it("are only for people with the permission, and changes are in the audit history", async () => {
    for (const who of ["bopha", "sreymom"]) {
      await as(who);
      await expect(get("/attendance-stations")).rejects.toMatchObject({ status: 403 });
      await expect(post("/attendance-stations", { name: "X" })).rejects.toMatchObject({ status: 403 });
      await expect(get("/attendance-stations/sta-main/display-key")).rejects.toMatchObject({ status: 403 });
    }
    await as("sokha");
    const made = await post<AttendanceStation>("/attendance-stations", { name: "Back door", latitude: null, longitude: null, radius_m: null });
    expect(made).toMatchObject({ status: "enabled", latitude: null, radius_m: null });
    await expect(post("/attendance-stations", { name: "back DOOR" })).rejects.toMatchObject({ fields: { name: expect.anything() } });
    await patch(`/attendance-stations/${made.id}`, { is_enabled: false });
    await post(`/attendance-stations/${made.id}/revoke`);
    expect(db().audit.slice(0, 3).map((a) => `${a.action} ${a.entity_label}`)).toEqual(["revoke Back door", "update Back door", "create Back door"]);
    // The name is free again, and the old station is kept.
    await post("/attendance-stations", { name: "Back door" });
    expect(await get("/attendance-stations")).toHaveLength(4);
  });
});

describe("the QR picture", () => {
  it("is an address a phone can read, without anything about people", async () => {
    const { code: current } = await shown();
    const rows = encodeQR(scanUrl(current), "raw", { border: 3 });
    const [scale, size] = [6, rows.length * 6];
    const data = new Uint8ClampedArray(size * size * 4).fill(255);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (rows[Math.floor(y / scale)][Math.floor(x / scale)]) data.fill(0, (y * size + x) * 4, (y * size + x) * 4 + 3);
    const text = decodeQR({ width: size, height: size, data });
    expect(new URL(text).pathname).toBe("/attendance/scan");
    expect(codeFrom(text)).toBe(current);
    expect(atob(current)).toMatch(/^dynamic\|sta-main\|1\|\d+\|/);
  });
});
