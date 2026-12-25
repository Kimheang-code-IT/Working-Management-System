"use client";

import * as React from "react";
import dynamic from "next/dynamic";

import { useOptionalAssistant } from "@/components/assistant/assistant-context";
import { useIdlePreload } from "@/hooks/use-idle-preload";

const loadSettingsDialog = () => import("@/components/layout/settings-dialog");
const SettingsDialog = dynamic(() => loadSettingsDialog().then((module) => module.SettingsDialog), { ssr: false });

/**
 * Hosts the ONE Settings dialog. Opening it dismisses the global assistant
 * sheet first (which keeps its draft), and the dialog mounts fresh so the
 * requested section is always honoured.
 */

interface SettingsContextValue {
  open: boolean;
  openSettings: (section?: string) => void;
  setOpen: (open: boolean) => void;
  initialSection: string;
}

const SettingsContext = React.createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpenState] = React.useState(false);
  const [initialSection, setInitialSection] = React.useState("profile");
  // The admin portal has no assistant, so the provider is optional here.
  const setAssistantOpen = useOptionalAssistant()?.setOpen;

  const setOpen = React.useCallback(
    (next: boolean) => {
      if (next) {
        // Avoid the assistant sheet and settings dialog overlaying each other.
        setAssistantOpen?.(false);
      }
      setOpenState(next);
    },
    [setAssistantOpen],
  );

  const openSettings = React.useCallback(
    (section?: string) => {
      setInitialSection(section ?? "profile");
      setOpen(true);
    },
    [setOpen],
  );

  const value = React.useMemo<SettingsContextValue>(
    () => ({ open, openSettings, setOpen, initialSection }),
    [open, openSettings, setOpen, initialSection],
  );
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
