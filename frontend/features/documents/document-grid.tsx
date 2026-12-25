"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Checkbox } from "@/components/ui/checkbox";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { EllipsisVertical, Folder } from "lucide-react";
import { FileTypeIcon } from "@/components/shared/file-type-icon";
import { formatBytes, formatRelative } from "@/lib/formatters";
import { ItemMenuItems, folderUrl, useItemActions, type ItemHandlers } from "@/features/documents/item-menu";
import type { DriveItem } from "@/lib/api/types";
import { useText } from "@/lib/preferences";
import { cn } from "@/lib/utils";

/** Same data and actions as the list; switching views keeps the folder and the selection. */
export function DocumentGrid({
  items,
  selected,
  onToggleSelect,
  handlers,
}: {
  items: DriveItem[];
  selected: Set<string>;
  onToggleSelect: (id: string, checked: boolean) => void;
  handlers: ItemHandlers;
}) {
  const tx = useText();
  // Drive layout: folders first as compact tiles, then files as preview cards.
  const folders = items.filter((i) => i.kind === "folder");
  const files = items.filter((i) => i.kind !== "folder");
  const card = (item: DriveItem) => (
    <GridCard
      key={item.id}
      item={item}
      checked={selected.has(item.id)}
      onToggleSelect={onToggleSelect}
      handlers={handlers}
    />
  );
  return (
    <div className="space-y-6">
      {folders.length ? (
        <section aria-label={tx("Folders")}>
          <h2 className="mb-2 text-sm font-medium text-muted-foreground">{tx("Folders")}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {folders.map(card)}
          </div>
        </section>
      ) : null}
      {files.length ? (
        <section aria-label={tx("Files")}>
          <h2 className="mb-2 text-sm font-medium text-muted-foreground">{tx("Files")}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {files.map(card)}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function GridCard({
  item,
  checked,
  onToggleSelect,
  handlers,
}: {
  item: DriveItem;
  checked: boolean;
  onToggleSelect: (id: string, checked: boolean) => void;
  handlers: ItemHandlers;
}) {
  const isFolder = item.kind === "folder";
  const doc = item.kind === "file" ? item : undefined;
  const router = useRouter();
  const actions = useItemActions(item, handlers);

  const openItem = () => {
    if (handlers.trashed) return;
    if (item.kind === "folder") router.push(folderUrl(item.id));
    else handlers.onPreview(item);
  };

  const tx = useText();

  const select = (
    <Checkbox
      checked={checked}
      onCheckedChange={(c) => onToggleSelect(item.id, c === true)}
      aria-label={`Select ${item.name}`}
      className={cn(
        "shrink-0 transition-opacity",
        !checked && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
      )}
    />
  );

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            className="shrink-0 rounded-full"
            aria-label={`Actions for ${item.name}`}
          />
        }
      >
        <EllipsisVertical className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <ItemMenuItems actions={actions} />
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const name = (
    <span className="min-w-0 flex-1 truncate text-sm font-medium" lang="und" title={item.name}>
      {item.name}
    </span>
  );

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <div
            className={cn(
              "group relative rounded-xl bg-muted/50 outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
              checked && "bg-primary/10 ring-1 ring-primary hover:bg-primary/15",
            )}
            onDoubleClick={openItem}
          />
        }
      >
        {isFolder ? (
          // Compact folder tile, like Drive.
          <div className="flex items-center gap-2.5 py-2 pr-1.5 pl-3">
            {select}
            <Link
              href={folderUrl(item.id)}
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Folder className="size-5 shrink-0 fill-amber-400/30 text-amber-500 dark:text-amber-400" />
              {name}
            </Link>
            {menu}
          </div>
        ) : (
          <div className="flex flex-col gap-2 p-2">
            <div className="flex items-center gap-2 pl-1">
              <FileTypeIcon name={doc?.name} className="size-4 shrink-0" />
              {name}
              {menu}
            </div>
            <div className="relative aspect-[4/3] rounded-lg bg-background">
              <button
                type="button"
                onClick={openItem}
                aria-label={`Preview ${item.name}`}
                className="absolute inset-0 flex items-center justify-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <FileTypeIcon name={doc?.name} className="size-12 opacity-80" />
              </button>
              <span className="absolute top-2 left-2 flex">{select}</span>
            </div>
            <p className="px-1 text-[11px] text-muted-foreground">
              {formatBytes(doc?.size_bytes ?? 0)} · {formatRelative(item.updated_at, tx)}
            </p>
          </div>
        )}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <ItemMenuItems context actions={actions} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

