"use client";

import * as React from "react";
import { useTheme } from "next-themes";

import { api, errorMessageOf, refreshQueries } from "@/lib/api/api-client";
import { SESSION_HINT_COOKIE } from "@/lib/auth-routing";
import { configureRegionFormat, getRegionFormat } from "@/lib/formatters";
import { translate, translateText, type MessageKey } from "@/lib/i18n";
import {
  DEFAULT_PREFERENCES,
  mergePreferences,
  normalizePreferences,
  type Preferences,
  type PreferencesPatch,
  type Theme,
} from "@/lib/preferences-schema";
import { useSession } from "@/lib/session";

/**
 * The signed-in user's preferences, loaded from the API (per user, so they
 * follow the account across devices) and applied app-wide:
 * theme, accent, density, font size and reduced motion on <html>; time
 * zone, date/time and number formats in the shared formatters; the
 * interface language through `useT()`.
 *
 * Signed out (or before loading) everything uses DEFAULT_PREFERENCES.
 * Loading always settles: success → "ready", failure or timeout → "error"
 * with safe defaults, so no screen can wait forever.
 */

export type PreferencesStatus = "signed-out" | "loading" | "ready" | "error";

type PreferencesContextValue = {
  prefs: Preferences;
  status: PreferencesStatus;
  error: string | null;
  /** Optimistic partial update; throws (after rolling back) if the API rejects it. */
  update: (patch: PreferencesPatch) => Promise<Preferences>;
  reload: () => void;
  /** Theme change from anywhere (header menu, hotkey, settings): persisted when signed in. */
  setTheme: (theme: Theme) => void;
};

const LOAD_TIMEOUT_MS = 10_000;

const PreferencesContext = React.createContext<PreferencesContextValue | null>(null);

const loadPreferences = async () => normalizePreferences(await api.get("/auth/preferences"));

type Loaded = { userId: string; prefs: Preferences; error: string | null; failed: boolean };

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Loading your settings took too long.")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const { session, loading: sessionLoading } = useSession();
  const userId = session?.user.id ?? null;
  const [loaded, setLoaded] = React.useState<Loaded | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  const { setTheme: setNextTheme, theme: nextTheme, resolvedTheme } = useTheme();
  const updateSeq = React.useRef(0);

  // Someone who was signed in: ask at the same time as the session, not after it.
  const early = React.useRef<Promise<Preferences> | null>(null);
  React.useEffect(() => {
    if (!document.cookie.includes(`${SESSION_HINT_COOKIE}=1`)) return;
    early.current = loadPreferences();
    early.current.catch(() => {});
  }, []);
  // That session had ended: its answer must not be used for the next sign-in.
  React.useEffect(() => {
    if (!sessionLoading && !userId) early.current = null;
  }, [sessionLoading, userId]);

  React.useEffect(() => {
    if (!userId) return;
    let alive = true;
    const request = early.current ?? loadPreferences();
    early.current = null;
    withTimeout(request, LOAD_TIMEOUT_MS)
      .then((prefs) => {
        if (alive) setLoaded({ userId, prefs, error: null, failed: false });
      })
      .catch((error: unknown) => {
        if (!alive) return;
        // Keep the last good values for this user if we had them.
        setLoaded((prev) => ({
          userId,
          prefs: prev?.userId === userId ? prev.prefs : DEFAULT_PREFERENCES,
          error: errorMessageOf(error),
          failed: true,
        }));
      });
    return () => {
      alive = false;
    };
  }, [userId, attempt]);

  const current = userId && loaded?.userId === userId ? loaded : null;
  const prefs = current?.prefs ?? DEFAULT_PREFERENCES;
  const status: PreferencesStatus = !userId ? "signed-out" : !current ? "loading" : current.failed ? "error" : "ready";

  // ── Apply appearance to <html> ──
  const { accent, density, fontSize, reduceMotion, theme } = prefs.appearance;
  const locale = prefs.region.locale;
  React.useEffect(() => {
    const root = document.documentElement;
    root.dataset.accent = accent;
    root.dataset.density = density;
    root.dataset.fontSize = fontSize;
    root.dataset.reduceMotion = String(reduceMotion);
    root.lang = locale === "km" ? "km" : "en";
  }, [accent, density, fontSize, reduceMotion, locale]);

  // ── Saved theme wins once loaded (follows the account across devices) ──
  React.useEffect(() => {
    if (status === "ready" && nextTheme !== theme) setNextTheme(theme);
    // Only when the saved value changes, not on every local theme flip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, theme]);

  // ── Region formats for every formatter; re-render queries if they changed ──
  const { timezone, dateFormat, timeFormat, numberFormat } = prefs.region;
  React.useEffect(() => {
    const next = { timezone, dateFormat, timeFormat, numberFormat };
    if (JSON.stringify(next) === JSON.stringify(getRegionFormat())) return;
    configureRegionFormat(next);
    refreshQueries();
  }, [timezone, dateFormat, timeFormat, numberFormat]);

  const update = React.useCallback(
    async (patch: PreferencesPatch) => {
      if (!userId) throw new Error("Sign in to change your settings.");
      const seq = ++updateSeq.current;
      // Optimistic: the change shows immediately everywhere.
      setLoaded((prev) => {
        const base = prev?.userId === userId ? prev.prefs : DEFAULT_PREFERENCES;
        return { userId, prefs: mergePreferences(base, patch), error: prev?.error ?? null, failed: prev?.failed ?? false };
      });
      try {
        const saved = normalizePreferences(await api.patch("/auth/preferences", patch));
        if (seq === updateSeq.current) setLoaded({ userId, prefs: saved, error: null, failed: false });
        return saved;
      } catch (error) {
        // Never leave an unsaved value on screen: re-read what the server has.
        setAttempt((n) => n + 1);
        throw error;
      }
    },
    [userId],
  );

  const reload = React.useCallback(() => setAttempt((n) => n + 1), []);

  const setTheme = React.useCallback(
    (next: Theme) => {
      setNextTheme(next);
      if (userId) {
        update({ appearance: { theme: next } }).catch(() => {
          // The rollback re-applies the saved theme; a hotkey
          // shows no message, so nothing else to do here.
        });
      }
    },
    [setNextTheme, update, userId],
  );

  // "D" toggles light/dark (moved here from ThemeProvider so it persists).
  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key.toLowerCase() !== "d") return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.closest("[role=dialog]"))
      ) {
        return;
      }
      setTheme(resolvedTheme === "dark" ? "light" : "dark");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [resolvedTheme, setTheme]);

  const value = React.useMemo<PreferencesContextValue>(
    () => ({ prefs, status, error: current?.error ?? null, update, reload, setTheme }),
    [prefs, status, current?.error, update, reload, setTheme],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

const FALLBACK: PreferencesContextValue = {
  prefs: DEFAULT_PREFERENCES,
  status: "signed-out",
  error: null,
  update: async () => {
    throw new Error("Preferences are not available here.");
  },
  reload: () => {},
  setTheme: () => {},
};

/** Preferences context; outside the provider (isolated tests) it returns defaults. */
export function usePreferences(): PreferencesContextValue {
  return React.useContext(PreferencesContext) ?? FALLBACK;
}

/** Translator for the user's interface language. */
export function useT(): (key: MessageKey, vars?: Record<string, string | number>) => string {
  const locale = usePreferences().prefs.region.locale;
  return React.useCallback((key, vars) => translate(locale, key, vars), [locale]);
}

/**
 * Translates plain English interface text, for shared components that get their labels as strings. Text without a
 * Khmer translation stays English.
 */
export function useText(): <T>(text: T) => T {
  const locale = usePreferences().prefs.region.locale;
  return React.useCallback(<T,>(text: T) => (typeof text === "string" ? (translateText(locale, text) as T) : text), [locale]);
}
