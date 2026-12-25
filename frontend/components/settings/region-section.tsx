"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  PrefsGate,
  SectionHeader,
  SettingGroup,
  SettingRow,
  UnsupportedNote,
  useSavePreference,
} from "@/components/settings/shared";
import { formatDateTime } from "@/lib/formatters";
import { usePreferences, useT } from "@/lib/preferences";
import {
  DATE_FORMATS,
  DEFAULT_PREFERENCES,
  LOCALES,
  NUMBER_FORMATS,
  OCR_LANGUAGES,
  TIME_FORMATS,
  TIME_ZONES,
  WEEK_STARTS,
  type OcrLanguage,
  type Preferences,
} from "@/lib/preferences-schema";

const LOCALE_LABEL: Record<(typeof LOCALES)[number], string> = { en: "English", km: "ភាសាខ្មែរ (Khmer)" };

const NUMBER_LABEL: Record<(typeof NUMBER_FORMATS)[number], string> = {
  "en-US": "1,234,567.89",
  "en-GB": "1,234,567.89 (UK)",
  "km-KH": "1.234.567,89 (Khmer)",
  "de-DE": "1.234.567,89",
  "fr-FR": "1 234 567,89",
};

/** A sample in the chosen settings (the same formatter every page uses). */
function previewText(region: Preferences["region"], now: Date): string {
  const number = new Intl.NumberFormat(region.numberFormat, { maximumFractionDigits: 2 }).format(1234567.89);
  return `${formatDateTime(now, region)} · ${number}`;
}

export function RegionSection() {
  return (
    <PrefsGate>
      <RegionForm />
    </PrefsGate>
  );
}

function RegionForm() {
  const t = useT();
  const { prefs } = usePreferences();
  const save = useSavePreference();
  const r = prefs.region;
  // A fixed sample time keeps the preview stable while you choose.
  const [now] = React.useState(() => new Date());

  const select = <K extends keyof Preferences["region"]>(
    key: K,
    id: string,
    options: readonly Preferences["region"][K][],
    label: (value: Preferences["region"][K]) => string,
  ) => (
    <Select
      value={r[key]}
      onValueChange={(v) => v && void save({ region: { [key]: v } as Partial<Preferences["region"]> })}
    >
      <SelectTrigger id={id} className="w-56">
        <SelectValue>{(v: Preferences["region"][K]) => label(v)}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={String(option)} value={option}>
            {label(option)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div className="flex flex-col gap-5">
      <SectionHeader
        title={t("settings.language")}
        description={t("settings.autosave")}
        action={
          <Button size="sm" variant="ghost" onClick={() => void save({ region: DEFAULT_PREFERENCES.region })}>
            <RotateCcw className="size-4" aria-hidden />
            {t("common.reset")}
          </Button>
        }
      />

      <SettingGroup title="Language">
        <SettingRow label={t("region.interfaceLanguage")} htmlFor="pref-locale" description={r.locale === "km" ? t("region.khmerReview") : undefined}>
          {select("locale", "pref-locale", LOCALES, (v) => LOCALE_LABEL[v])}
        </SettingRow>
        <SettingRow label={t("region.ocrLanguage")} htmlFor="pref-ocr-language-region" description={t("region.ocrLanguageHint")}>
          <Select
            value={prefs.documents.ocrLanguage}
            onValueChange={(v) => v && void save({ documents: { ocrLanguage: v as OcrLanguage } })}
          >
            <SelectTrigger id="pref-ocr-language-region" className="w-56">
              <SelectValue>{(v: OcrLanguage) => t(`ocr.${v}`)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {OCR_LANGUAGES.map((language) => (
                <SelectItem key={language} value={language}>
                  {t(`ocr.${language}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
      </SettingGroup>

      <SettingGroup title="Region">
        <SettingRow label={t("region.timezone")} htmlFor="pref-timezone" description="Dates and times across SmartOCR use this zone.">
          {select("timezone", "pref-timezone", TIME_ZONES as readonly string[], (v) => v.replace("_", " "))}
        </SettingRow>
        <SettingRow label={t("region.dateFormat")} htmlFor="pref-date-format">
          {select("dateFormat", "pref-date-format", DATE_FORMATS, (v) => v)}
        </SettingRow>
        <SettingRow label={t("region.timeFormat")} htmlFor="pref-time-format">
          {select("timeFormat", "pref-time-format", TIME_FORMATS, (v) => t(`region.${v}`))}
        </SettingRow>
        <SettingRow label={t("region.numberFormat")} htmlFor="pref-number-format" description="Grouping and decimal marks in tables and usage figures.">
          {select("numberFormat", "pref-number-format", NUMBER_FORMATS, (v) => NUMBER_LABEL[v])}
        </SettingRow>
        <SettingRow label={t("region.weekStart")} htmlFor="pref-week-start">
          {select("weekStart", "pref-week-start", WEEK_STARTS, (v) => t(`region.${v}`))}
        </SettingRow>
        <SettingRow label={t("region.preview")}>
          <output className="font-mono text-sm" aria-live="polite">
            {previewText(r, now)}
          </output>
        </SettingRow>
      </SettingGroup>

      <UnsupportedNote>
        First day of the week is saved to your account; SmartOCR has no calendar or weekly views yet, so nothing uses it
        today.
      </UnsupportedNote>
    </div>
  );
}
