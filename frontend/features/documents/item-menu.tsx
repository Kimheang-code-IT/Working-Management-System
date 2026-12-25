"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { showProblem } from "@/lib/problem";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  ContextMenuItem,
  ContextMenuSeparator,
} from "@/components/ui/context-menu";
import {
  Eye,
  Pencil,
  FolderInput,
  Copy,
  Download,
  Trash2,
  Recycle,
  SquareTerminal,
  Bot,
  ExternalLink,
  Play,
} from "lucide-react";
import { ROUTES } from "@/lib/config/env";
import { canRunOcr, OCR_STATUS_LABEL } from "@/lib/formatters";
import type { Document, FileSystemItem } from "@/lib/types";
import { useAssistant } from "@/components/assistant/assistant-context";
import { getApi } from "@/lib/api/api-client";

/**
 * One source of truth for item actions (spec §5.2 row menus): shown in the
 * kebab DropdownMenu, the right-click ContextMenu and the grid card menus.
 * Folders get a different set than files; trashed items get restore/destroy.
 */

export type ItemMenuAction = {
  id: string;
  label: string;
  icon: React.ReactNode;
  onSelect?: () => void;
  disabled?: boolean;
  destructive?: boolean;
  separatorBefore?: boolean;
};

/** Download the stable demo fixture (or the session object URL) as a file. */
export async function downloadDocument(doc: Document): Promise<void> {
  const source = doc.localObjectUrl ?? doc.previewFixtureUrl;
  if (!source) {
    showProblem(`No downloadable file is attached to "${doc.name}".`);
    return;
  }
  try {
    const response = await fetch(source);
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = doc.name;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch {
    showProblem(`Download failed for "${doc.name}".`);
  }
}

export function useItemActions(options: {
  item: FileSystemItem;
  trashed?: boolean;
  onPreview?: () => void;
  onRename?: () => void;
  onMove?: () => void;
  /** Opens a confirmation dialog in the page for trash / delete-forever. */
  onTrash?: () => void;
  onDestroyForever?: () => void;
  onAfterMutate?: () => void;
}) {
  const { item, trashed, onPreview, onRename, onMove, onTrash, onDestroyForever, onAfterMutate } = options;
  const router = useRouter();
  const { openAssistant } = useAssistant();

  const isFolder = item.kind === "folder";
  const doc = item.kind === "file" ? item : undefined;
  const busy = doc ? ["queued", "processing"].includes(doc.ocrStatus) : false;

  const mutate = React.useCallback(
    async (fn: () => Promise<unknown>) => {
      try {
        await fn();
        onAfterMutate?.();
      } catch (error) {
        showProblem(error instanceof Error ? error.message : "Something went wrong. Try again.");
      }
    },
    [onAfterMutate],
  );

  const api = getApi();
  const actions: ItemMenuAction[] = React.useMemo(() => {
    if (trashed) {
      return [
        {
          id: "restore",
          label: "Restore",
          icon: <Recycle className="size-4" />,
          onSelect: () =>
            void mutate(
              () => api.documents.restore([item.id]),
            ),
        },
        {
          id: "destroy",
          label: "Delete forever",
          icon: <Trash2 className="size-4" />,
          destructive: true,
          onSelect: onDestroyForever,
        },
      ];
    }

    const common: ItemMenuAction[] = [
      {
        id: "open",
        label: "Open",
        icon: <ExternalLink className="size-4" />,
        onSelect: () =>
          isFolder
            ? router.push(`${ROUTES.documents}?folderId=${item.id}`)
            : router.push(ROUTES.documentDetail(item.id)),
      },
      {
        id: "rename",
        label: "Rename",
        icon: <Pencil className="size-4" />,
        onSelect: onRename,
      },
      {
        id: "move",
        label: "Move…",
        icon: <FolderInput className="size-4" />,
        onSelect: onMove,
      },
      {
        id: "copy",
        label: "Make a copy",
        icon: <Copy className="size-4" />,
        onSelect: () =>
          void mutate(
            () => api.documents.copy(item.id, item.parentId),
          ),
      },
      {
        id: "trash",
        label: "Move to trash",
        icon: <Trash2 className="size-4" />,
        destructive: true,
        separatorBefore: true,
        onSelect: onTrash,
      },
    ];

    if (isFolder) return common;

    const fileActions: ItemMenuAction[] = [
      ...(onPreview
        ? [
            {
              id: "preview",
              label: "Preview",
              icon: <Eye className="size-4" />,
              onSelect: onPreview,
            },
          ]
        : []),
      {
        id: "run-ocr",
        label: busy ? `OCR ${OCR_STATUS_LABEL[doc?.ocrStatus ?? "not_processed"]}` : "Run OCR",
        icon: <Play className="size-4" />,
        disabled: busy || !canRunOcr(item),
        onSelect: () =>
          void mutate(
            () => api.ocr.start(item.id),
          ),
      },
      {
        id: "ocr-workspace",
        label: "Open in OCR Workspace",
        icon: <SquareTerminal className="size-4" />,
        disabled: !canRunOcr(item),
        onSelect: () => router.push(`${ROUTES.ocr}?documentId=${item.id}`),
      },
      {
        id: "download",
        label: "Download",
        icon: <Download className="size-4" />,
        onSelect: () => void downloadDocument(doc!),
      },
      {
        id: "ask-ai",
        label: "Ask AI about this",
        icon: <Bot className="size-4" />,
        onSelect: () => openAssistant({ documentId: item.id, documentName: item.name }),
      },
      ...common,
    ];
    return fileActions;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, item.name, trashed, busy, doc?.ocrStatus, isFolder]);

  return actions;
}

export function ItemMenuItems({ actions }: { actions: ItemMenuAction[] }) {
  return (
    <>
      {actions.map((action, index) => (
        <React.Fragment key={action.id}>
          {action.separatorBefore && index > 0 ? <DropdownMenuSeparator /> : null}
          <DropdownMenuItem
            disabled={action.disabled}
            variant={action.destructive ? "destructive" : "default"}
            onClick={action.onSelect}
          >
            {action.icon}
            {action.label}
          </DropdownMenuItem>
        </React.Fragment>
      ))}
    </>
  );
}

export function ContextMenuItems({ actions }: { actions: ItemMenuAction[] }) {
  return (
    <>
      {actions.map((action, index) => (
        <React.Fragment key={action.id}>
          {action.separatorBefore && index > 0 ? <ContextMenuSeparator /> : null}
          <ContextMenuItem
            disabled={action.disabled}
            variant={action.destructive ? "destructive" : "default"}
            onClick={action.onSelect}
          >
            {action.icon}
            {action.label}
          </ContextMenuItem>
        </React.Fragment>
      ))}
    </>
  );
}

