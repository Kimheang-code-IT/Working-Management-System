import type { FileType } from "@/lib/api/types";
import { DEFAULT_PREFERENCES, type Preferences } from "@/lib/preferences-schema";

/** Shared display formatting + status mapping utilities (spec §11). */

// ── Region-aware dates (Settings › Language & Region) ─────────────────────

export type RegionFormat = Pick<Preferences["region"], "timezone" | "dateFormat" | "timeFormat" | "numberFormat">;

let region: RegionFormat = {
  timezone: DEFAULT_PREFERENCES.region.timezone,
  dateFormat: DEFAULT_PREFERENCES.region.dateFormat,
  timeFormat: DEFAULT_PREFERENCES.region.timeFormat,
  numberFormat: DEFAULT_PREFERENCES.region.numberFormat,
};

/** Set by the PreferencesProvider from the signed-in user's preferences. */
export function configureRegionFormat(next: RegionFormat): void {
  region = { ...next };
}

export function getRegionFormat(): RegionFormat {
  return region;
}

function dateParts(date: Date, zone: string, options: Intl.DateTimeFormatOptions): Record<string, string> {
  const parts = new Intl.DateTimeFormat("en-GB", { ...options, timeZone: zone }).formatToParts(date);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

function formatDateIn(date: Date, r: RegionFormat): string {
  const p = dateParts(date, r.timezone, { day: "2-digit", month: "2-digit", year: "numeric" });
  switch (r.dateFormat) {
    case "dd/MM/yyyy":
      return `${p.day}/${p.month}/${p.year}`;
    case "MM/dd/yyyy":
      return `${p.month}/${p.day}/${p.year}`;
    case "yyyy-MM-dd":
      return `${p.year}-${p.month}-${p.day}`;
    default: {
      const short = dateParts(date, r.timezone, { month: "short" }).month;
      return `${p.day} ${short} ${p.year}`;
    }
  }
}

function formatClock(date: Date, r: RegionFormat): string {
  const twelve = r.timeFormat === "12h";
  const p = dateParts(date, r.timezone, { hour: "2-digit", minute: "2-digit", hour12: twelve });
  return twelve ? `${Number(p.hour)}:${p.minute} ${(p.dayPeriod ?? "").toUpperCase()}`.trim() : `${p.hour}:${p.minute}`;
}

function toDate(iso: string | Date): Date | null {
  const date = iso instanceof Date ? iso : new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Date in the user's time zone and date format; "—" for invalid input. */
export function formatDate(iso: string): string {
  const date = toDate(iso);
  return date ? formatDateIn(date, region) : "—";
}

/** Time of day in the user's time zone, 12- or 24-hour. */
export function formatTime(iso: string): string {
  const date = toDate(iso);
  return date ? formatClock(date, region) : "—";
}

/** Date and time; pass `settings` to format with other values (Settings preview). */
export function formatDateTime(iso: string | Date, settings: RegionFormat = region): string {
  const date = toDate(iso);
  return date ? `${formatDateIn(date, settings)}, ${formatClock(date, settings)}` : "—";
}

/** Number with the user's grouping/decimal marks. */
export function formatCount(value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(region.numberFormat, options).format(value);
}

/** Relative time in minutes to days; input must be a UTC ISO string. `tx` translates the words. */
export function formatRelative(iso: string, tx: (text: string) => string, nowMs = Date.now()): string {
  const diffMs = nowMs - new Date(iso).getTime();
  const minutes = Math.round(diffMs / 60_000);
  if (Math.abs(minutes) < 1) return tx("just now");
  if (Math.abs(minutes) < 60) return `${minutes} ${tx("min ago")}`;
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return `${hours} ${tx("h ago")}`;
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 31) return `${days} ${tx("d ago")}`;
  return formatDate(iso);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return "—";
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** exponent;
  return `${value >= 10 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`;
}

/** Work time: 452 → "7h 32m". */
export function formatMinutes(minutes: number): string {
  if (minutes <= 0) return "—";
  const hours = Math.floor(minutes / 60);
  return [hours ? `${hours}h` : "", minutes % 60 ? `${minutes % 60}m` : ""].filter(Boolean).join(" ");
}

/** A plain calendar date ("2026-01-31"), never shifted by a time zone. */
export function formatDay(date: string | null | undefined): string {
  return date ? formatDateIn(new Date(`${date}T00:00:00Z`), { ...region, timezone: "UTC" }) : "—";
}

/** Today in a time zone, as "2026-01-31". */
export function todayIn(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** The UTC instant of a wall-clock time in a time zone. */
export function zonedIso(date: string, time: string, timezone: string): string {
  const wanted = Date.parse(`${date}T${time.slice(0, 5)}:00Z`);
  const wall = (ms: number) => {
    const p = dateParts(new Date(ms), timezone, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  };
  // Twice, so days on which the clocks change come out right too.
  let ms = wanted;
  for (let i = 0; i < 2; i++) ms += wanted - wall(ms);
  return new Date(ms).toISOString();
}

/** "HH:MM" of an instant in a time zone. */
export function clockIn(iso: string, timezone: string): string {
  const p = dateParts(new Date(iso), timezone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `${p.hour}:${p.minute}`;
}

export function fileExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(idx + 1).toLowerCase() : "";
}

/** Kind of file, for icons and filters. */
export function fileTypeBucket(name: string): Exclude<FileType, "folder"> {
  const ext = fileExtension(name);
  if (ext === "pdf") return "pdf";
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) return "image";
  if (["xlsx", "xls", "csv"].includes(ext)) return "spreadsheet";
  if (["txt", "md", "doc", "docx"].includes(ext)) return "text";
  return "other";
}
