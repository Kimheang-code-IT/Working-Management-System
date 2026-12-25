import type { AttendanceSettings, AttendanceStation, ScanResult, StationDisplay } from "@/lib/api/types";
import { ApiHttpError } from "@/lib/api/http-client";
import { audit, conflict, diff, fail, find, invalid, need, oneOf, text, unique, type Args } from "@/lib/mock/core";
import { db, newId, type ScanRow, type StationRow } from "@/lib/mock/db";
import { check, dayOf, me } from "@/lib/mock/time";

/** QR attendance: stations, the codes on their screens, and scans. */

type Body = Record<string, unknown>;
const rules = () => db().settings.attendance;

// ── Codes ──────────────────────────────────────────────────────────────────

type Kind = "static" | "dynamic" | "display";
type Code = { kind: Kind; station: string; version: number; expires: number };

/** Only makes sample codes look and fail like real ones. It is no protection: the API signs codes with a secret key. */
const checksum = (value: string) => [...value].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0, 0x811c9dc5).toString(36);

function issue(station: StationRow, kind: Kind, expires = 0): string {
  const body = [kind, station.id, station.key_version, expires].join("|");
  return btoa(`${body}|${checksum(body)}`).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function readCode(value: unknown): Code {
  try {
    const parts = atob(String(value).replace(/-/g, "+").replace(/_/g, "/")).split("|");
    const [kind, station, version, expires] = parts;
    if (parts.length === 5 && parts[4] === checksum(parts.slice(0, 4).join("|"))) return { kind: kind as Kind, station, version: Number(version), expires: Number(expires) };
  } catch {
    // Not base64: some other QR code.
  }
  return fail(422, "qr_invalid", "This isn't an attendance QR code.");
}

/** What an office screen shows. Reads only, so an open screen never overwrites what another tab saves. */
export function display(body: Body): StationDisplay {
  const key = readCode(body.key);
  const station = db().stations.find((s) => s.id === key.station);
  if (key.kind !== "display" || !station || station.revoked_at || key.version !== station.key_version) return fail(403, "display_ended", "This link is no longer valid. Open the screen again from QR stations.");
  const { qr_enabled, qr_mode, qr_interval_seconds } = rules();
  if (!db().settings.modules.attendance || !qr_enabled) fail(403, "qr_disabled", "QR attendance is turned off.");
  if (!station.is_enabled) fail(403, "station_disabled", "This station is turned off. Ask an administrator.");
  const dynamic = qr_mode === "dynamic";
  const expires = Math.floor(Date.now() / 1000) + qr_interval_seconds;
  return {
    workspace: db().settings.name, station: station.name, mode: qr_mode, code: dynamic ? issue(station, "dynamic", expires) : issue(station, "static"),
    expires_at: dynamic ? new Date(expires * 1000).toISOString() : null,
    // Early, so a code on the screen always has time left for the phone.
    refresh_seconds: dynamic ? Math.floor((qr_interval_seconds * 2) / 3) : null,
  };
}

// ── Scans ──────────────────────────────────────────────────────────────────

/** Metres between two positions along the earth's surface. */
function metres(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(a)));
}

const numberOrNull = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

function checkPosition(station: StationRow, body: Body): number | null {
  const { gps_required, multiple_locations, ...office } = rules();
  if (!gps_required) return null;
  const place = multiple_locations ? station : office;
  if (place.latitude === null || place.longitude === null) return fail(409, "station_position_missing", "This station has no position yet. Ask an administrator.");
  const [latitude, longitude, accuracy] = [numberOrNull(body.latitude), numberOrNull(body.longitude), numberOrNull(body.accuracy)];
  if (latitude === null || longitude === null || accuracy === null) return fail(422, "location_required", "Allow location access to check in here.");
  const radius = place.radius_m ?? office.radius_m;
  if (accuracy > Math.max(radius, 100)) fail(422, "location_inaccurate", "Your location isn't accurate enough. Go near a window or outside and try again.");
  const distance = Math.round(metres(place.latitude, place.longitude, latitude, longitude));
  if (distance > radius) fail(403, "outside_area", "You are too far from the office to check in or out.");
  return distance;
}

const ACTIONS = ["check_in", "check_out"] as const;

function newScan({ ctx, body }: Args, result: string): ScanRow {
  const accuracy = numberOrNull(body.accuracy);
  return {
    id: newId(), employee_id: me(ctx).id, station_id: null, request_id: String(body.request_id), action: oneOf(ACTIONS, body.action, "action"), result,
    distance_m: null, accuracy_m: accuracy === null ? null : Math.round(accuracy), created_at: ctx.now,
  };
}

/** `action` is only what the phone told the person would happen; when that isn't what comes next, nothing changes. */
export function scan(args: Args): ScanResult {
  const { ctx, body } = args;
  need(ctx, "attendance.create");
  const employee = me(ctx);
  text(body, "request_id", "Request", 64);
  const log = newScan(args, "accepted");
  const mine = db().scans.filter((s) => s.employee_id === employee.id);

  // The same scan sent again, for example because its answer was lost.
  const done = mine.find((s) => s.request_id === log.request_id && s.result === "accepted");
  if (done) return { action: done.action, station: db().stations.find((s) => s.id === done.station_id)!.name, day: dayOf(ctx, employee, ctx.today) };
  if (mine.filter((s) => Date.parse(ctx.now) - Date.parse(s.created_at) < 60_000).length >= 10) fail(429, "too_many_requests", "Too many scans. Wait a minute and try again.");

  const { qr_enabled, qr_mode } = rules();
  if (!qr_enabled) fail(403, "qr_disabled", "QR attendance is turned off.");
  const code = readCode(body.code);
  const station = db().stations.find((s) => s.id === code.station);
  if (!station || code.kind === "display") return fail(422, "qr_invalid", "This isn't an attendance QR code.");
  if (station.revoked_at || code.version !== station.key_version) fail(403, "qr_revoked", "This QR code is no longer valid. Ask an administrator.");
  if (!station.is_enabled) fail(403, "station_disabled", "This station is turned off. Ask an administrator.");
  if (code.kind !== qr_mode) fail(403, "qr_wrong_mode", "This kind of QR code isn't used any more. Ask an administrator.");
  if (code.expires && Date.now() >= code.expires * 1000) fail(422, "qr_expired", "This QR code has expired. Scan the new one on the screen.");
  log.station_id = station.id;
  log.distance_m = checkPosition(station, body);
  const day = check(ctx, log.action, station);
  db().scans.unshift(log);
  return { action: log.action, station: station.name, day };
}

export function logRefusedScan(args: Args, error: unknown): void {
  // Requests over the limit aren't stored, and neither are ones without a person or a valid form.
  if (!(error instanceof ApiHttpError) || !args.ctx.employee || ["too_many_requests", "validation_error", "forbidden"].includes(error.code)) return;
  db().scans.unshift(newScan(args, error.code));
}

// ── Stations ───────────────────────────────────────────────────────────────

/** A number in a range, or null when it is empty. */
function within(value: unknown, field: string, min: number, max: number): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : invalid(field, `Enter a number from ${min} to ${max}.`);
}
const radiusOf = (value: unknown) => {
  const radius = within(value, "radius_m", 20, 5000);
  return radius === null ? null : Math.round(radius);
};

/** Keeps what `body` doesn't mention. */
function position(body: Body, old: { latitude: number | null; longitude: number | null }) {
  const latitude = "latitude" in body ? within(body.latitude, "latitude", -90, 90) : old.latitude;
  const longitude = "longitude" in body ? within(body.longitude, "longitude", -180, 180) : old.longitude;
  if ((latitude === null) !== (longitude === null)) invalid("longitude", "Enter both the latitude and the longitude.");
  return { latitude, longitude };
}

function stationOut(row: StationRow): AttendanceStation {
  const { id, name, latitude, longitude, radius_m, created_at } = row;
  return {
    id, name, latitude, longitude, radius_m, created_at, status: row.revoked_at ? "revoked" : row.is_enabled ? "enabled" : "disabled",
    last_scan_at: db().scans.find((s) => s.station_id === id && s.result === "accepted")?.created_at ?? null,
  };
}

function save({ ctx, id, body }: Args): AttendanceStation {
  need(ctx, "attendance.manage");
  const existing = id ? live(id) : null;
  const old = existing ?? { id: newId(), name: "", latitude: null, longitude: null, radius_m: null, is_enabled: true, revoked_at: null, created_at: ctx.now, key_version: 1 };
  const row: StationRow = {
    ...old, ...position(body, old), name: existing && !("name" in body) ? old.name : text(body, "name", "Name", 80),
    radius_m: "radius_m" in body ? radiusOf(body.radius_m) : old.radius_m, is_enabled: typeof body.is_enabled === "boolean" ? body.is_enabled : old.is_enabled,
  };
  unique(db().stations.filter((s) => !s.revoked_at), id || null, row.name, (s) => s.name, "name", "A station with this name already exists.");
  if (rules().gps_required && rules().multiple_locations && row.latitude === null) invalid("latitude", "The location check is on, so this station needs a position.");
  const changes = existing ? diff(existing, row, ["name", "latitude", "longitude", "radius_m", "is_enabled"]) : null;
  if (existing) Object.assign(existing, row);
  else db().stations.push(row);
  if (!existing || changes) audit(ctx, existing ? "update" : "create", "station", row.id, row.name, { changes });
  return stationOut(row);
}

function live(id: string): StationRow {
  const row = find(db().stations, id, "Station");
  return row.revoked_at ? conflict("This station was revoked. Create a new one instead.") : row;
}

export const stations = {
  list({ ctx }: Args): AttendanceStation[] {
    need(ctx, "attendance.manage");
    return db().stations.map(stationOut).sort((a, b) => Number(a.status === "revoked") - Number(b.status === "revoked") || a.name.localeCompare(b.name));
  },
  create: save,
  update: save,
  /** For good. The station stays, so past records keep their place. */
  revoke({ ctx, id }: Args): AttendanceStation {
    need(ctx, "attendance.manage");
    const row = live(id);
    row.revoked_at = ctx.now;
    row.is_enabled = false;
    audit(ctx, "revoke", "station", id, row.name);
    return stationOut(row);
  },
  renew({ ctx, id }: Args): AttendanceStation {
    need(ctx, "attendance.manage");
    const row = live(id);
    row.key_version += 1;
    audit(ctx, "renew", "station", id, row.name);
    return stationOut(row);
  },
  displayKey({ ctx, id }: Args): { key: string } {
    need(ctx, "attendance.manage");
    return { key: issue(live(id), "display") };
  },
};

// ── Settings ───────────────────────────────────────────────────────────────

const SWITCHES = ["qr_enabled", "qr_required", "gps_required", "multiple_locations", "allow_corrections"] as const;

export function attendanceSettings(old: AttendanceSettings, value: unknown): AttendanceSettings {
  const body = (value ?? {}) as Body;
  const next: AttendanceSettings = { ...old, ...position(body, old) };
  for (const key of SWITCHES) if (key in body) next[key] = body[key] === true;
  if ("qr_mode" in body) next.qr_mode = oneOf(["static", "dynamic"] as const, body.qr_mode, "qr_mode");
  if ("qr_interval_seconds" in body) next.qr_interval_seconds = Math.round(within(body.qr_interval_seconds, "qr_interval_seconds", 15, 300) ?? 30);
  if ("radius_m" in body) next.radius_m = radiusOf(body.radius_m) ?? invalid("radius_m", "This field is required.");

  const open = db().stations.filter((s) => s.is_enabled && !s.revoked_at);
  if (next.qr_required && !next.qr_enabled) invalid("qr_required", "Turn off the QR requirement before turning off QR attendance.");
  if (next.qr_required && !old.qr_required && !open.length) conflict("Add a QR station first, or nobody could check in.");
  if (next.gps_required && !next.multiple_locations && next.latitude === null) invalid("gps_required", "Enter the office position before turning on the location check.");
  if (next.gps_required && next.multiple_locations && open.some((s) => s.latitude === null)) conflict("Give every QR station a position before turning on the location check.");
  return next;
}
