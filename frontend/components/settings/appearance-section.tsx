"use client";

import * as React from "react";
import { Check, Monitor, Moon, RotateCcw, Sun } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { PrefsGate, SectionHeader, SettingGroup, SettingRow, useSavePreference } from "@/components/settings/shared";
import { usePreferences, useT } from "@/lib/preferences";
import {
  ACCENTS,
  DEFAULT_PREFERENCES,
  DENSITIES,
  FONT_SIZES,
  SIDEBAR_STATES,
  THEMES,
  type Accent,
  type Theme,
} from "@/lib/preferences-schema";
import { cn } from "@/lib/utils";

/** Swatch colours for the accent picker (match globals.css). */
const ACCENT_SWATCH: Record<Accent, string> = {
  neutral: "oklch(0.205 0 0)",
  blue: "oklch(0.546 0.245 262.881)",
  violet: "oklch(0.541 0.281 293.009)",
  green: "oklch(0.527 0.154 150.069)",
  orange: "oklch(0.553 0.195 38.402)",
  rose: "oklch(0.586 0.253 17.585)",
};

const THEME_ICON: Record<Theme, React.ReactNode> = {
  light: <Sun className="size-4" aria-hidden />,
  dark: <Moon className="size-4" aria-hidden />,
  system: <Monitor className="size-4" aria-hidden />,
};

/** Miniature app preview drawn in the theme's own colours. */
function ThemePreview({ theme }: { theme: Theme }) {
  const light = (
    <div className="flex h-full w-full gap-1 bg-white p-1.5">
      <div className="w-1/4 rounded-sm bg-neutral-100" />
      <div className="flex flex-1 flex-col gap-1">
        <div className="h-1.5 w-3/4 rounded-full bg-neutral-300" />
        <div className="h-1.5 w-1/2 rounded-full bg-neutral-200" />
        <div className="mt-auto h-2.5 w-8 rounded-sm bg-neutral-900" />
      </div>
    </div>
  );
  const dark = (
    <div className="flex h-full w-full gap-1 bg-neutral-900 p-1.5">
      <div className="w-1/4 rounded-sm bg-neutral-800" />
      <div className="flex flex-1 flex-col gap-1">
        <div className="h-1.5 w-3/4 rounded-full bg-neutral-600" />
        <div className="h-1.5 w-1/2 rounded-full bg-neutral-700" />
        <div className="mt-auto h-2.5 w-8 rounded-sm bg-neutral-100" />
      </div>
    </div>
  );
  if (theme === "light") return light;
  if (theme === "dark") return dark;
  return (
    <div className="relative h-full w-full">
      {light}
      <div className="absolute inset-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]">{dark}</div>
    </div>
  );
}

export function AppearanceSection() {
  return (
    <PrefsGate>
      <AppearanceForm />
    </PrefsGate>
  );
}

function AppearanceForm() {
  const t = useT();
  const { prefs, setTheme } = usePreferences();
  const save = useSavePreference();
  const a = prefs.appearance;

  return (
    <div className="flex flex-col gap-5">
      <SectionHeader
        title={t("settings.appearance")}
        description={`${t("settings.autosave")} Applied right away on every page, and saved to your account so other devices match.`}
        action={
          <Button size="sm" variant="ghost" onClick={() => void save({ appearance: DEFAULT_PREFERENCES.appearance })}>
            <RotateCcw className="size-4" aria-hidden />
            {t("common.reset")}
          </Button>
        }
      />

      <section aria-labelledby="theme-label" className="flex flex-col gap-2">
        <h3 id="theme-label" className="text-sm font-medium">
          {t("appearance.theme")}
        </h3>
        <div role="radiogroup" aria-labelledby="theme-label" className="grid grid-cols-3 gap-3">
          {THEMES.map((theme) => {
            const selected = a.theme === theme;
            return (
              <button
                key={theme}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setTheme(theme)}
                className={cn(
                  "group flex flex-col gap-2 rounded-lg border p-2 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
                  selected ? "border-primary ring-1 ring-primary" : "hover:bg-muted/50",
                )}
              >
                <span className="aspect-video overflow-hidden rounded-md border">
                  <ThemePreview theme={theme} />
                </span>
                <span className="flex items-center gap-1.5">
                  {THEME_ICON[theme]}
                  {t(`appearance.${theme}`)}
                  {selected ? <Check className="ml-auto size-4" aria-hidden /> : null}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <SettingGroup>
        <SettingRow label={t("appearance.accent")} description="Buttons, focus rings and the selected menu item.">
          <div role="radiogroup" aria-label={t("appearance.accent")} className="flex flex-wrap gap-2">
            {ACCENTS.map((accent) => (
              <button
                key={accent}
                type="button"
                role="radio"
                aria-checked={a.accent === accent}
                aria-label={accent}
                title={accent[0].toUpperCase() + accent.slice(1)}
                onClick={() => void save({ appearance: { accent } })}
                className={cn(
                  "flex size-7 items-center justify-center rounded-full border-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
                  a.accent === accent ? "border-foreground" : "border-transparent",
                )}
                style={{ backgroundColor: ACCENT_SWATCH[accent] }}
              >
                {a.accent === accent ? <Check className="size-3.5 text-white" aria-hidden /> : null}
              </button>
            ))}
          </div>
        </SettingRow>

        <SettingRow label={t("appearance.density")} htmlFor="pref-density" description="Compact fits more rows in tables and lists.">
          <Select value={a.density} onValueChange={(v) => v && void save({ appearance: { density: v as (typeof DENSITIES)[number] } })}>
            <SelectTrigger id="pref-density" className="w-40">
              <SelectValue>{(v: string) => t(`appearance.${v as (typeof DENSITIES)[number]}`)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {DENSITIES.map((d) => (
                <SelectItem key={d} value={d}>
                  {t(`appearance.${d}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>

        <SettingRow label={t("appearance.fontSize")} htmlFor="pref-font-size">
          <Select value={a.fontSize} onValueChange={(v) => v && void save({ appearance: { fontSize: v as (typeof FONT_SIZES)[number] } })}>
            <SelectTrigger id="pref-font-size" className="w-40">
              <SelectValue>{(v: string) => t(`appearance.${v as (typeof FONT_SIZES)[number]}`)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {FONT_SIZES.map((f) => (
                <SelectItem key={f} value={f}>
                  {t(`appearance.${f}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>

        <SettingRow
          label={t("appearance.sidebar")}
          htmlFor="pref-sidebar"
          description="Used each time you open SmartOCR; you can still toggle it any time (Ctrl+B)."
        >
          <Select value={a.sidebar} onValueChange={(v) => v && void save({ appearance: { sidebar: v as (typeof SIDEBAR_STATES)[number] } })}>
            <SelectTrigger id="pref-sidebar" className="w-40">
              <SelectValue>{(v: string) => t(`appearance.${v as (typeof SIDEBAR_STATES)[number]}`)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {SIDEBAR_STATES.map((s) => (
                <SelectItem key={s} value={s}>
                  {t(`appearance.${s}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>

        <SettingRow label={t("appearance.reduceMotion")} htmlFor="pref-reduce-motion" description={t("appearance.reduceMotionHint")}>
          <Switch
            id="pref-reduce-motion"
            checked={a.reduceMotion}
            onCheckedChange={(checked) => void save({ appearance: { reduceMotion: checked } })}
          />
        </SettingRow>
      </SettingGroup>
    </div>
  );
}
