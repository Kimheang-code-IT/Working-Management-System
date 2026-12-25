import en from "@/lib/i18n/messages/en.json";
import km from "@/lib/i18n/messages/km.json";
import phrases from "@/lib/i18n/messages/km-phrases.json";
import type { Locale } from "@/lib/preferences-schema";

/**
 * Tiny message catalogue for the interface language (Settings › Language &
 * Region). Keys come from en.json; km.json must have the same keys (a unit
 * test checks this). A missing translation falls back to English.
 */

export type MessageKey = keyof typeof en;

const MESSAGES: Record<Locale, Partial<Record<MessageKey, string>>> = { en, km };

export function translate(locale: Locale, key: MessageKey, vars?: Record<string, string | number>): string {
  const template = MESSAGES[locale]?.[key] ?? en[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}

export function hasMessage(key: string): key is MessageKey {
  return key in en;
}

export const MESSAGE_CATALOGUES = { en, km };

const PHRASES: Record<string, string> = phrases;

/** Khmer for an English phrase used directly in a screen (lib/i18n/messages/km-phrases.json). */
export function translateText(locale: Locale, text: string): string {
  return locale === "km" ? (PHRASES[text] ?? text) : text;
}
