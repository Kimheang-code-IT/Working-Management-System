"use client";

import * as React from "react";
import dynamic from "next/dynamic";

import { useIdlePreload } from "@/hooks/use-idle-preload";

const loadSettingsDialog = () => import("@/components/layout/settings-dialog");
const SettingsDialog = dynamic(() => loadSettingsDialog().then((module) => module.SettingsDialog), { ssr: false });

/** Hosts the one Settings dialog. It mounts fresh, so the requested section is always honoured. */

interface SettingsContextValue {
  open: boolean;
  openSettings: (section?: string) => void;
  setOpen: (open: boolean) => void;
  initialSection: string;
}

const SettingsContext = React.createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const [initialSection, setInitialSection] = React.useState("profile");
  const openSettings = React.useCallback((section?: string) => {
    setInitialSection(section ?? "profile");
    setOpen(true);
  }, []);
  const value = React.useMemo(() => ({ open, openSettings, setOpen, initialSection }), [open, openSettings, initialSection]);
  useIdlePreload(loadSettingsDialog);

  return (
    <SettingsContext.Provider value={value}>
      {children}
      {open ? <SettingsDialog /> : null}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  const ctx = React.useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used inside SettingsProvider");
  return ctx;
}
