import type { NotificationType } from "@/lib/api/types";

/**
 * Personal (per-user) preferences: allowed values, defaults and validation. The API stores one JSON value per user;
 * anything unknown or out of range falls back to the default for that field only.
 */

export const THEMES = ["light", "dark", "system"] as const;
export const ACCENTS = ["neutral", "blue", "violet", "green", "orange", "rose"] as const;
export const DENSITIES = ["comfortable", "compact"] as const;
export const FONT_SIZES = ["small", "default", "large"] as const;
export const SIDEBAR_STATES = ["expanded", "collapsed"] as const;
export const LOCALES = ["en", "km"] as const;
export const TIME_ZONES = [
  "Asia/Phnom_Penh", "UTC", "Asia/Bangkok", "Asia/Ho_Chi_Minh", "Asia/Singapore", "Asia/Tokyo",
  "Europe/London", "Europe/Paris", "America/New_York", "America/Los_Angeles",
] as const;
export const DATE_FORMATS = ["dd MMM yyyy", "dd/MM/yyyy", "MM/dd/yyyy", "yyyy-MM-dd"] as const;
export const TIME_FORMATS = ["24h", "12h"] as const;
/** BCP-47 locales offered for number formatting (grouping/decimal marks). */
export const NUMBER_FORMATS = ["en-US", "en-GB", "km-KH", "de-DE", "fr-FR"] as const;
export const DOCUMENT_VIEWS = ["list", "grid"] as const;
export const NOTIFICATION_TYPES: readonly NotificationType[] = [
  "task_assigned", "request_submitted", "request_decided", "document_shared", "meeting_scheduled", "meeting_reminder", "missing_checkout",
];

export type Theme = (typeof THEMES)[number];
export type Accent = (typeof ACCENTS)[number];
export type Locale = (typeof LOCALES)[number];
type NumberFormat = (typeof NUMBER_FORMATS)[number];

export type Preferences = {
  appearance: {
    theme: Theme;
    accent: Accent;
    density: (typeof DENSITIES)[number];
    fontSize: (typeof FONT_SIZES)[number];
    sidebar: (typeof SIDEBAR_STATES)[number];
    reduceMotion: boolean;
  };
  region: {
    /** Interface language. */
    locale: Locale;
    timezone: string;
    dateFormat: (typeof DATE_FORMATS)[number];
    timeFormat: (typeof TIME_FORMATS)[number];
    numberFormat: NumberFormat;
  };
  /** In-app notifications by type. */
  notifications: Record<NotificationType, boolean>;
  documents: { defaultView: (typeof DOCUMENT_VIEWS)[number] };
};

export type PreferencesPatch = { [K in keyof Preferences]?: Partial<Preferences[K]> };

export const DEFAULT_PREFERENCES: Preferences = {
  appearance: { theme: "system", accent: "neutral", density: "comfortable", fontSize: "default", sidebar: "expanded", reduceMotion: false },
  region: { locale: "en", timezone: "Asia/Phnom_Penh", dateFormat: "dd MMM yyyy", timeFormat: "24h", numberFormat: "en-US" },
  notifications: Object.fromEntries(NOTIFICATION_TYPES.map((type) => [type, true])) as Record<NotificationType, boolean>,
  documents: { defaultView: "list" },
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const pick = <T extends string>(allowed: readonly T[], value: unknown, fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);

export function isValidTimeZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !zone || zone.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Turns anything (stored JSON, API answer) into complete preferences. */
export function normalizePreferences(raw: unknown): Preferences {
  const section = (key: string) => (isRecord(raw) && isRecord(raw[key]) ? raw[key] : {});
  const [a, r, n, doc, d] = [section("appearance"), section("region"), section("notifications"), section("documents"), DEFAULT_PREFERENCES];
  return {
    appearance: {
      theme: pick(THEMES, a.theme, d.appearance.theme),
      accent: pick(ACCENTS, a.accent, d.appearance.accent),
      density: pick(DENSITIES, a.density, d.appearance.density),
      fontSize: pick(FONT_SIZES, a.fontSize, d.appearance.fontSize),
      sidebar: pick(SIDEBAR_STATES, a.sidebar, d.appearance.sidebar),
      reduceMotion: bool(a.reduceMotion, d.appearance.reduceMotion),
    },
    region: {
      locale: pick(LOCALES, r.locale, d.region.locale),
      timezone: isValidTimeZone(r.timezone) ? r.timezone : d.region.timezone,
      dateFormat: pick(DATE_FORMATS, r.dateFormat, d.region.dateFormat),
      timeFormat: pick(TIME_FORMATS, r.timeFormat, d.region.timeFormat),
      numberFormat: pick(NUMBER_FORMATS, r.numberFormat, d.region.numberFormat),
    },
    notifications: Object.fromEntries(NOTIFICATION_TYPES.map((type) => [type, bool(n[type], true)])) as Preferences["notifications"],
    documents: { defaultView: pick(DOCUMENT_VIEWS, doc.defaultView, d.documents.defaultView) },
  };
}

/** Applies a partial update without touching other fields. */
export function mergePreferences(current: Preferences, patch: PreferencesPatch): Preferences {
  return normalizePreferences({
    appearance: { ...current.appearance, ...patch.appearance },
    region: { ...current.region, ...patch.region },
    notifications: { ...current.notifications, ...patch.notifications },
    documents: { ...current.documents, ...patch.documents },
  });
}
