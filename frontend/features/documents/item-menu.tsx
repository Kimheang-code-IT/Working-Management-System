"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, ExternalLink, Eye, FolderInput, Pencil, Recycle, Trash2, UserPlus } from "lucide-react";

import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { api, errorMessageOf, saveBlob } from "@/lib/api/api-client";
import type { DocumentItem, DriveItem } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { useText } from "@/lib/preferences";
import { showProblem } from "@/lib/problem";
import { useAccess } from "@/lib/session";

/** One list of item actions for the row menu, the right-click menu and the grid cards. */

export type ItemMenuAction = { id: string; label: string; icon: React.ReactNode; onSelect: () => void; destructive?: boolean; separatorBefore?: boolean };

/** Dialogs and changes the page owns. */
export type ItemHandlers = {
  trashed: boolean;
  onPreview: (item: DocumentItem) => void;
  onRename: (item: DriveItem) => void;
  onMove: (items: DriveItem[]) => void;
  onShare: (item: DriveItem) => void;
  onTrash: (items: DriveItem[]) => void;
  onRestore: (items: DriveItem[]) => void;
  onDestroy: (items: DriveItem[]) => void;
};

export const folderUrl = (id: string) => `${ROUTES.documents}?folder=${id}`;

export async function downloadDocument(doc: Pick<DocumentItem, "id" | "name">): Promise<void> {
  try {
    saveBlob(await api.blob(`/documents/${doc.id}/content`), doc.name);
  } catch (error) {
    showProblem(`${doc.name}: ${errorMessageOf(error)}`);
  }
}

/** What this person may do with the item; the API checks it again. */
export function useItemActions(item: DriveItem, h: ItemHandlers): ItemMenuAction[] {
  const router = useRouter();
  const { can } = useAccess();
  const owner = item.access === "owner";
  if (h.trashed) {
    return [
      { id: "restore", label: "Restore", icon: <Recycle className="size-4" />, onSelect: () => h.onRestore([item]) },
      ...(can("documents.delete") ? [{ id: "destroy", label: "Delete forever", icon: <Trash2 className="size-4" />, destructive: true, onSelect: () => h.onDestroy([item]) }] : []),
    ];
  }
  const actions: ItemMenuAction[] = [];
  if (item.kind === "file") {
    actions.push({ id: "preview", label: "Preview", icon: <Eye className="size-4" />, onSelect: () => h.onPreview(item) });
    actions.push({ id: "download", label: "Download", icon: <Download className="size-4" />, onSelect: () => void downloadDocument(item) });
  }
  actions.push({ id: "open", label: "Open", icon: <ExternalLink className="size-4" />, onSelect: () => router.push(item.kind === "folder" ? folderUrl(item.id) : ROUTES.documentDetail(item.id)) });
  if (owner && can("documents.share")) actions.push({ id: "share", label: "Share", icon: <UserPlus className="size-4" />, onSelect: () => h.onShare(item) });
  if (item.access !== "view") actions.push({ id: "rename", label: "Rename", icon: <Pencil className="size-4" />, onSelect: () => h.onRename(item) });
  if (owner) {
    actions.push({ id: "move", label: "Move", icon: <FolderInput className="size-4" />, onSelect: () => h.onMove([item]) });
    actions.push({ id: "trash", label: "Move to trash", icon: <Trash2 className="size-4" />, destructive: true, separatorBefore: true, onSelect: () => h.onTrash([item]) });
  }
  return actions;
}

export function ItemMenuItems({ actions, context = false }: { actions: ItemMenuAction[]; context?: boolean }) {
  const tx = useText();
  const [Item, Separator] = context ? [ContextMenuItem, ContextMenuSeparator] : [DropdownMenuItem, DropdownMenuSeparator];
  return actions.map((action) => (
    <React.Fragment key={action.id}>
      {action.separatorBefore ? <Separator /> : null}
      <Item variant={action.destructive ? "destructive" : "default"} onClick={action.onSelect}>
        {action.icon}
        {tx(action.label)}
      </Item>
    </React.Fragment>
  ));
}
