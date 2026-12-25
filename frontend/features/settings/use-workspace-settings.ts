import { api, useAction, useQuery } from "@/lib/api/api-client";
import type { WorkspaceSettings } from "@/lib/api/types";
import { useAccess, useSession } from "@/lib/session";

/** The settings everyone shares, and saving one of them. */
export function useWorkspaceSettings() {
  const { refresh } = useSession();
  const { can } = useAccess();
  const { run, pending } = useAction();
  const query = useQuery<WorkspaceSettings>("/settings");
  const save = async (patch: Partial<Record<keyof WorkspaceSettings, unknown>>) => {
    await api.patch("/settings", patch);
    // Name, logo and modules are part of the session every screen reads.
    await refresh();
  };
  return { ...query, save, change: (patch: Parameters<typeof save>[0]) => void run(() => save(patch)), locked: !can("settings.manage") || pending, manage: can("settings.manage") };
}
