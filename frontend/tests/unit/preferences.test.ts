import { describe, expect, it } from "vitest";

import {
  DEFAULT_PREFERENCES,
  isValidTimeZone,
  mergePreferences,
  normalizePreferences,
} from "@/lib/preferences-schema";
import { MESSAGE_CATALOGUES, hasMessage, translate } from "@/lib/i18n";
import { formatDateTime } from "@/lib/formatters";
import { isAvatarDataUrl, isEmail, isPhone } from "@/lib/validation";
import { initials } from "@/lib/avatar";

/** Unit tests for the personal-settings building blocks (no API, no React). */

describe("normalizePreferences", () => {
  it("returns complete defaults for missing or malformed input", () => {
    expect(normalizePreferences(undefined)).toEqual(DEFAULT_PREFERENCES);
    expect(normalizePreferences("nonsense")).toEqual(DEFAULT_PREFERENCES);
    expect(normalizePreferences([])).toEqual(DEFAULT_PREFERENCES);
  });

  it("replaces each invalid field with its own default and keeps the valid ones", () => {
    const value = normalizePreferences({
      appearance: { theme: "dark", accent: "neon", density: "compact" },
      region: { timezone: "Mars/Olympus", locale: "km" },
    });
    expect(value.appearance.theme).toBe("dark");
    expect(value.appearance.accent).toBe(DEFAULT_PREFERENCES.appearance.accent);
    expect(value.appearance.density).toBe("compact");
    expect(value.region.timezone).toBe(DEFAULT_PREFERENCES.region.timezone);
    expect(value.region.locale).toBe("km");
  });

  it("keeps every notification type and drops unknown ones", () => {
    const value = normalizePreferences({ notifications: { task_assigned: false, meeting_reminder: "no", spam: true } });
    expect(value.notifications).toEqual({ ...DEFAULT_PREFERENCES.notifications, task_assigned: false });
  });
});

describe("mergePreferences (partial update)", () => {
  it("changes only the fields in the patch", () => {
    const value = mergePreferences(DEFAULT_PREFERENCES, { appearance: { density: "compact" } });
    expect(value.appearance.density).toBe("compact");
    expect({ ...value, appearance: DEFAULT_PREFERENCES.appearance }).toEqual(DEFAULT_PREFERENCES);
  });

  it("ignores values that aren't allowed", () => {
    expect(mergePreferences(DEFAULT_PREFERENCES, { appearance: { theme: "purple" as never }, bogus: {} } as never)).toEqual(DEFAULT_PREFERENCES);
  });
});

describe("time zones and region formatting", () => {
  it("accepts IANA zones only", () => {
    expect(isValidTimeZone("Asia/Phnom_Penh")).toBe(true);
    expect(isValidTimeZone("Not/AZone")).toBe(false);
    expect(isValidTimeZone(42)).toBe(false);
  });

  it("formats in the chosen zone, date order and clock", () => {
    const at = new Date("2026-01-31T17:05:00Z");
    const region = { timezone: "Asia/Phnom_Penh", dateFormat: "yyyy-MM-dd", timeFormat: "24h", numberFormat: "en-US" } as const;
    // 17:05 UTC is 00:05 the next day in Phnom Penh (UTC+7).
    expect(formatDateTime(at, region)).toContain("2026-02-01");
    expect(formatDateTime(at, region)).toContain("00:05");
    expect(formatDateTime(at, { ...region, timezone: "UTC", timeFormat: "12h" })).toMatch(/5:05\s?PM/i);
  });
});

describe("i18n catalogues", () => {
  it("has the same keys in English and Khmer", () => {
    expect(Object.keys(MESSAGE_CATALOGUES.km).sort()).toEqual(Object.keys(MESSAGE_CATALOGUES.en).sort());
  });

  it("has no empty strings", () => {
    for (const catalogue of Object.values(MESSAGE_CATALOGUES)) {
      for (const text of Object.values(catalogue)) expect(String(text).trim()).not.toBe("");
    }
  });

  it("translates and recognises keys", () => {
    expect(hasMessage("settings.title")).toBe(true);
    expect(hasMessage("settings.nope")).toBe(false);
    expect(translate("km", "settings.title")).not.toBe(translate("en", "settings.title"));
  });
});

describe("profile validation", () => {
  it("checks email addresses and phone numbers", () => {
    expect([isEmail("sokha@example.com"), isEmail("sokha@example"), isEmail("so kha@example.com")]).toEqual([true, false, false]);
    expect([isPhone("+855 12 345 678"), isPhone("call me"), isPhone("123")]).toEqual([true, false, false]);
  });

  it("only accepts small PNG/JPEG/WebP data URLs as avatars", () => {
    expect(isAvatarDataUrl("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    expect(isAvatarDataUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(isAvatarDataUrl("https://example.com/a.png")).toBe(false);
    expect(isAvatarDataUrl(`data:image/png;base64,${"A".repeat(500_000)}`)).toBe(false);
  });

  it("builds initials", () => {
    expect(initials("Moeng Kimheang")).toBe("MK");
    expect(initials("sokha")).toBe("S");
  });
});
