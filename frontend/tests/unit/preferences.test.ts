import { describe, expect, it } from "vitest";

import {
  DEFAULT_PREFERENCES,
  NOTIFICATION_TOPICS,
  applyNamingTemplate,
  isValidTimeZone,
  mergePreferences,
  namingTemplateError,
  normalizePreferences,
} from "@/lib/preferences-schema";
import { MESSAGE_CATALOGUES, hasMessage, translate } from "@/lib/i18n";
import { formatDateTime } from "@/lib/formatters";
import { primaryModel, resolveJobOptions } from "@/lib/ocr-options";
import { CATALOG } from "@/lib/models-catalog";
import { cleanProfile, isAvatarDataUrl, profileErrors } from "@/lib/validation";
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
      version: 2,
      appearance: { theme: "dark", accent: "neon", density: "compact" },
      region: { timezone: "Mars/Olympus", locale: "km" },
      privacy: { ocrHistoryDays: 12 },
    });
    expect(value.appearance.theme).toBe("dark");
    expect(value.appearance.accent).toBe(DEFAULT_PREFERENCES.appearance.accent);
    expect(value.appearance.density).toBe("compact");
    expect(value.region.timezone).toBe(DEFAULT_PREFERENCES.region.timezone);
    expect(value.region.locale).toBe("km");
    expect(value.privacy.ocrHistoryDays).toBe(DEFAULT_PREFERENCES.privacy.ocrHistoryDays);
  });

  it("forces mandatory notification channels on", () => {
    const value = normalizePreferences({
      version: 2,
      notifications: {
        security: { inApp: false, email: false },
        payment: { inApp: false, email: false },
        product: { inApp: true, email: true },
      },
    });
    expect(value.notifications.security).toEqual({ inApp: true, email: true });
    expect(value.notifications.payment).toEqual({ inApp: false, email: true });
    expect(value.notifications.product).toEqual({ inApp: true, email: true });
    expect(Object.keys(value.notifications).sort()).toEqual([...NOTIFICATION_TOPICS].sort());
  });

  it("migrates the old flat (v1) shape", () => {
    const value = normalizePreferences({
      defaultDocumentsView: "grid",
      ocrAutoRunOnUpload: true,
      locale: "km",
      timezone: "Asia/Bangkok",
      emailNotifications: false,
    });
    expect(value.version).toBe(2);
    expect(value.documents.defaultView).toBe("grid");
    expect(value.documents.ocrAutoRunOnUpload).toBe(true);
    expect(value.region.locale).toBe("km");
    expect(value.region.timezone).toBe("Asia/Bangkok");
    expect(value.notifications.ocr_failed.email).toBe(false);
  });
});

describe("mergePreferences (partial update)", () => {
  it("changes only the fields in the patch", () => {
    const { value, rejected } = mergePreferences(DEFAULT_PREFERENCES, { appearance: { density: "compact" } });
    expect(rejected).toEqual([]);
    expect(value.appearance.density).toBe("compact");
    expect({ ...value, appearance: DEFAULT_PREFERENCES.appearance }).toEqual(DEFAULT_PREFERENCES);
  });

  it("merges one notification channel without resetting the other", () => {
    const { value } = mergePreferences(DEFAULT_PREFERENCES, { notifications: { ocr_completed: { email: true } } });
    expect(value.notifications.ocr_completed).toEqual({ inApp: true, email: true });
  });

  it("reports invalid values, unknown fields and locked channels as rejected", () => {
    const { rejected } = mergePreferences(DEFAULT_PREFERENCES, {
      appearance: { theme: "purple" as never },
      region: { colour: "x" } as never,
      notifications: { security: { email: false } },
      bogus: {} as never,
    } as never);
    expect(rejected).toEqual(
      expect.arrayContaining(["appearance.theme", "region.colour", "notifications.security.email", "bogus"]),
    );
  });
});

describe("naming template", () => {
  it("validates tokens and file-name characters", () => {
    expect(namingTemplateError("{name}-{date}")).toBeNull();
    expect(namingTemplateError("")).not.toBeNull();
    expect(namingTemplateError("{date}")).toMatch(/\{name\}/);
    expect(namingTemplateError("{name}/{date}")).not.toBeNull();
    expect(namingTemplateError("{name}-{owner}")).toMatch(/Unknown token/);
  });

  it("applies tokens and falls back to the default for an invalid template", () => {
    const input = { name: "invoice.final.pdf", date: new Date("2026-03-04T10:00:00Z"), language: "km" };
    expect(applyNamingTemplate("{name}_{language}_{date}", input)).toBe("invoice.final_km_2026-03-04");
    expect(applyNamingTemplate("{owner}", input)).toBe("invoice.final-2026-03-04");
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

describe("resolveJobOptions (preferences applied to new OCR jobs)", () => {
  const docs = DEFAULT_PREFERENCES.documents;

  it("uses saved preferences when there are no overrides", () => {
    const options = resolveJobOptions({ ...docs, ocrLanguage: "km", autoDetectLanguage: false, preprocess: false });
    expect(options.language).toBe("km");
    expect(options.autoDetectLanguage).toBe(false);
    expect(options.preprocess).toBe(false);
    expect(options.modelId).toBe("");
  });

  it("always detects language for Auto", () => {
    expect(resolveJobOptions({ ...docs, ocrLanguage: "auto", autoDetectLanguage: false }).autoDetectLanguage).toBe(true);
  });

  it("lets explicit overrides win", () => {
    expect(resolveJobOptions({ ...docs, ocrLanguage: "km" }, { language: "en" }).language).toBe("en");
  });

  it("downgrades options the model can't do and ignores unavailable models", () => {
    const primary = primaryModel();
    const textOnly = CATALOG.find(
      (m) => m.capabilities.includes("ocr") && !m.capabilities.includes("markdown") && !m.capabilities.includes("json"),
    );
    expect(resolveJobOptions({ ...docs, modelId: "not-a-model" }).modelId).toBe("");
    if (textOnly && textOnly.id !== primary.id) {
      const options = resolveJobOptions({ ...docs, modelId: textOnly.id, outputFormat: "json" }, {}, { [textOnly.id]: true });
      expect(options.outputFormat).toBe("text");
    }
  });
});

describe("profile validation", () => {
  it("cleans and validates profile fields", () => {
    const clean = cleanProfile({ name: "  Sokha  ", displayName: " ", phone: "+855 12 345 678", position: "", organization: "AUB" });
    expect(clean.name).toBe("Sokha");
    expect(clean.displayName).toBeNull();
    expect(profileErrors(clean)).toEqual({});
    expect(Object.keys(profileErrors(cleanProfile({ name: "", displayName: null, phone: "call me", position: null, organization: null })))).toEqual(
      expect.arrayContaining(["name", "phone"]),
    );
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
