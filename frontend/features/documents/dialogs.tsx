"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Folder as FolderIcon, FolderClosed, FolderOpen } from "lucide-react";
import { getApi, errorCodeOf, useMockQuery } from "@/lib/api/api-client";
import type { FileSystemItem, Folder } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Shared dialog set for the Documents browser (spec §5.2): create folder
 * (uniqueness enforced), rename (same rules), and move (folder picker that
 * forbids moving a folder into itself or a descendant).
 */

function errorMessage(error: unknown): string | undefined {
  if (error instanceof Error) return error.message;
  return undefined;
}

export function NewFolderDialog({
  open,
  onOpenChange,
  parentId,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  parentId: string | null;
  onCreated?: (folder: Folder) => void;
}) {
  const [name, setName] = React.useState("");
  const [error, setError] = React.useState<string | undefined>(undefined);
  const [pending, setPending] = React.useState(false);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Folder name cannot be empty.");
      return;
    }
    setPending(true);
    try {
      const folder = await getApi().documents.createFolder(parentId, trimmed);
      onCreated?.(folder);
      onOpenChange(false);
      setName("");
      setError(undefined);
    } catch (err) {
      setError(errorMessage(err) ?? "Could not create the folder.");
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>New folder</DialogTitle>
          <DialogDescription>
            Folders cannot share a name with a sibling folder in the same place.
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="new-folder-name">Name</FieldLabel>
          <Input
            id="new-folder-name"
            value={name}
            onChange={(e) => {
              setName(e.currentTarget.value);
              setError(undefined);
            }}
            placeholder="e.g. Invoices"
            aria-invalid={!!error}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void submit();
              }
            }}
            autoFocus
          />
          {error ? <FieldError>{error}</FieldError> : null}
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={pending}>
            {pending ? "Creating…" : "Create folder"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RenameDialog({
  item,
  onOpenChange,
  onRenamed,
}: {
  item: FileSystemItem | null;
  onOpenChange: (open: boolean) => void;
  onRenamed?: () => void;
}) {
  const [name, setName] = React.useState("");
  const [error, setError] = React.useState<string | undefined>(undefined);
  const [pending, setPending] = React.useState(false);
  const open = !!item;

  // Reset the editable name whenever a different item is targeted. The
  // "adjust state during render" pattern avoids a cascading setState effect.
  const [lastItem, setLastItem] = React.useState(item);
  if (item !== lastItem) {
    setLastItem(item);
    setName(item?.name ?? "");
    setError(undefined);
  }

  const submit = async () => {
    if (!item) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Name cannot be empty.");
      return;
    }
    setPending(true);
    try {
      await getApi().documents.rename(item.id, trimmed);
      onOpenChange(false);
      onRenamed?.();
    } catch (err) {
      setError(errorMessage(err) ?? "Rename failed.");
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Rename</DialogTitle>
          <DialogDescription>
            {item?.kind === "folder"
              ? "Folder names must be unique within their parent folder."
              : "File names can repeat; extension is kept."}
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="rename-input">Name</FieldLabel>
          <Input
            id="rename-input"
            value={name}
            onChange={(e) => {
              setName(e.currentTarget.value);
              setError(undefined);
            }}
            aria-invalid={!!error}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void submit();
              }
            }}
            autoFocus
          />
          {error ? <FieldError>{error}</FieldError> : null}
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={pending}>
            {pending ? "Saving…" : "Rename"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Recursive folder tree node for the move picker. */
function FolderTreeNode({
  folder,
  folders,
  selectedId,
  disabledIds,
  onSelect,
  depth,
}: {
  folder: Folder;
  folders: Folder[];
  selectedId: string | null;
  disabledIds: Set<string>;
  onSelect: (id: string | null) => void;
  depth: number;
}) {
  const [expanded, setExpanded] = React.useState(depth < 1);
  const children = folders.filter((f) => f.parentId === folder.id);
  const disabled = disabledIds.has(folder.id);
  const selected = selectedId === folder.id;

  return (
    <div>
      <div
        className={cn(
          "flex items-center gap-1 rounded-lg py-1 pr-2",
          selected && "bg-primary/10",
          disabled && "opacity-50",
        )}
      >
        <button
          type="button"
          aria-label={expanded ? "Collapse" : "Expand"}
          className={cn(
            "flex size-5 items-center justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
            children.length === 0 && "invisible",
          )}
          onClick={() => setExpanded((v) => !v)}
        >
          <FolderOpen
            className={cn("size-3 transition-transform", expanded && "rotate-90")}
          />
        </button>
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
          disabled={disabled}
          onClick={() => onSelect(folder.id)}
        >
          <FolderClosed className="size-4 shrink-0 text-amber-700 dark:text-amber-400" />
          <span className="truncate">{folder.name}</span>
          {disabled ? (
            <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">not allowed</span>
          ) : selected ? (
            <span className="ml-auto shrink-0 text-[10px] text-primary">selected</span>
          ) : null}
        </button>
      </div>
      {expanded
        ? children.map((child) => (
            <div key={child.id} style={{ paddingLeft: depth === 0 ? 16 : 20 }}>
              <FolderTreeNode
                folder={child}
                folders={folders}
                selectedId={selectedId}
                disabledIds={disabledIds}
                onSelect={onSelect}
                depth={depth + 1}
              />
            </div>
          ))
        : null}
    </div>
  );
}

/** True when `folder` is somewhere below `ancestorId`. */
function isInside(folder: { parentId: string | null }, ancestorId: string, parents: Map<string, string | null>): boolean {
  let parent = folder.parentId;
  for (let depth = 0; parent && depth <= parents.size; depth++) {
    if (parent === ancestorId) return true;
    parent = parents.get(parent) ?? null;
  }
  return false;
}

export function MoveDialog({
  items,
  onOpenChange,
  onMoved,
}: {
  items: FileSystemItem[];
  onOpenChange: (open: boolean) => void;
  onMoved?: () => void;
}) {
  const foldersQuery = useFolders();
  const open = items.length > 0;
  const [target, setTarget] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | undefined>(undefined);

  // Re-derive destination default when the dialog (re)opens with new items.
  const [lastOpen, setLastOpen] = React.useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setTarget(items[0]?.parentId ?? null);
      setError(undefined);
    }
  }

  // Disallow: the moved folder itself, its descendants, and trashed folders.
  const disabledIds = React.useMemo(() => {
    const disabled = new Set<string>();
    const parents = new Map((foldersQuery.data ?? []).map((folder) => [folder.id, folder.parentId]));
    for (const folder of foldersQuery.data ?? []) {
      if (folder.trashedAt) disabled.add(folder.id);
    }
    for (const item of items.filter((i) => i.kind === "folder")) {
      disabled.add(item.id);
      for (const folder of foldersQuery.data ?? []) {
        if (isInside(folder, item.id, parents)) disabled.add(folder.id);
      }
    }
    return disabled;
  }, [items, foldersQuery.data]);

  const submit = async () => {
    setPending(true);
    setError(undefined);
    try {
      await getApi().documents.move(items.map((i) => i.id), target);
      onOpenChange(false);
      onMoved?.();
    } catch (err) {
      setError(errorMessage(err) ?? "Move failed.");
      if (errorCodeOf(err) === "cycle") {
        setError("A folder cannot be moved into itself or one of its subfolders.");
      }
    } finally {
      setPending(false);
    }
  };

  const roots = (foldersQuery.data ?? []).filter((f) => f.parentId === null);
  const selectedName = target
    ? foldersQuery.data?.find((f) => f.id === target)?.name
    : "My Documents (root)";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Move {items.length === 1 ? `"${items[0]?.name}"` : `${items.length} items`}</DialogTitle>
          <DialogDescription>
            Choose a destination. Folders cannot be moved into themselves or their own
            subfolders.
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel>Destination</FieldLabel>
          <div className="max-h-64 overflow-y-auto rounded-xl border p-2">
            <div
              className={cn(
                "flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-muted",
                target === null && "bg-primary/10",
              )}
            >
              <FolderIcon className="size-4 text-muted-foreground" />
              <button
                type="button"
                className="flex-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setTarget(null)}
              >
                My Documents (root)
                {target === null ? (
                  <span className="ml-2 text-[10px] text-primary">selected</span>
                ) : null}
              </button>
            </div>
            {roots.map((root) => (
              <FolderTreeNode
                key={root.id}
                folder={root}
                folders={foldersQuery.data ?? []}
                selectedId={target}
                disabledIds={disabledIds}
                onSelect={setTarget}
                depth={0}
              />
            ))}
          </div>
          <FieldDescription>Destination: {selectedName}</FieldDescription>
          {error ? <FieldError>{error}</FieldError> : null}
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={pending}>
            {pending ? "Moving…" : "Move here"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function useFolders(): { data?: Folder[] } {
  const query = useMockQuery(() => getApi().documents.listAllFolders(), []);
  return { data: query.data };
}


