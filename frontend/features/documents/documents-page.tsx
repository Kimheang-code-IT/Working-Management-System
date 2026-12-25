"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Download, Ellipsis, FolderInput, FolderPlus, Folder as FolderIcon, LayoutGrid, List, Plus, RotateCcw, Trash2, Upload, Users, X } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { FileTypeIcon } from "@/components/shared/file-type-icon";
import { ConfirmDialog, FilterSelect, ListToolbar, RowMenu, useList } from "@/components/shared/kit";
import { ListFooter, ListTable, LoadMore, type ListColumn } from "@/components/shared/list-table";
import { PageHeader, PageTabs, PageTools } from "@/components/shared/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MoveDialog, NewFolderDialog, RenameDialog, ShareDialog } from "@/features/documents/dialogs";
import { DocumentGrid } from "@/features/documents/document-grid";
import { ItemMenuItems, downloadDocument, folderUrl, useItemActions, type ItemHandlers } from "@/features/documents/item-menu";
import { DocumentPreviewSheet } from "@/features/documents/preview-sheet";
import { UploadDialog } from "@/features/documents/upload-dialog";
import { api, useAction, useQuery } from "@/lib/api/api-client";
import type { DriveItem, FolderItem, Ref } from "@/lib/api/types";
import { ROUTES, UPLOAD_LIMITS } from "@/lib/config/env";
import { formatBytes, formatRelative } from "@/lib/formatters";
import { usePreferences, useText } from "@/lib/preferences";
import { showProblem } from "@/lib/problem";
import { useAccess } from "@/lib/session";
import { cn } from "@/lib/utils";

const VIEWS = [
  { value: "mine", label: "My documents", href: ROUTES.documents, icon: FolderIcon },
  { value: "shared", label: "Shared with me", href: `${ROUTES.documents}?view=shared`, icon: Users },
  { value: "trash", label: "Trash", href: `${ROUTES.documents}?view=trash`, icon: Trash2 },
] as const;
type View = (typeof VIEWS)[number]["value"];

const TYPES = [
  { value: "folder", label: "Folders" }, { value: "pdf", label: "PDF" }, { value: "image", label: "Images" },
  { value: "spreadsheet", label: "Spreadsheets" }, { value: "text", label: "Text" }, { value: "other", label: "Other" },
];

const pathOf = (item: DriveItem) => `/${item.kind === "folder" ? "folders" : "documents"}/${item.id}`;

/** Folder browser with My documents, Shared with me and Trash. Each place starts fresh. */
export function DocumentsPage() {
  const params = useSearchParams();
  const folder = params.get("folder");
  const view = VIEWS.find((v) => v.value === params.get("view"))?.value ?? "mine";
  return <Browser key={`${view}:${folder}`} view={view} folderId={folder} />;
}

type Dialog = { type: "folder" } | { type: "rename" | "share"; item: DriveItem } | { type: "move" | "trash" | "destroy"; items: DriveItem[] };

function Browser({ view, folderId }: { view: View; folderId: string | null }) {
  const tx = useText();
  const router = useRouter();
  const { can, userId } = useAccess();
  const { run } = useAction();
  const { prefs, update } = usePreferences();
  const trashed = view === "trash";
  const fixed = React.useMemo(() => (folderId ? { parent_id: folderId } : { view }), [folderId, view]);
  const list = useList<DriveItem>("/documents", { sort: trashed ? "-updated_at" : "name", fixed });
  const folder = useQuery<FolderItem & { path: Ref[] }>(folderId ? `/folders/${folderId}` : null);

  const [layout, setLayout] = React.useState(prefs.documents.defaultView);
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [dialog, setDialog] = React.useState<Dialog | null>(null);
  const [previewId, setPreviewId] = React.useState<string | null>(null);
  const [upload, setUpload] = React.useState<{ key: number; open: boolean; files: File[] }>({ key: 0, open: false, files: [] });
  const [dragOver, setDragOver] = React.useState(false);
  const depth = React.useRef(0);

  const items = list.table.rows;
  // Only loaded items can be selected; actions never touch ones that a new search left out.
  const chosen = items.filter((i) => picked.has(i.id));
  const mayAdd = can("documents.create") && (folderId ? !!folder.data && folder.data.access !== "view" : view === "mine");
  const place = folder.data?.name ?? tx("My documents");
  const close = () => setDialog(null);
  const openUpload = (files: File[] = []) => setUpload((u) => ({ key: u.key + 1, open: true, files }));

  const forEach = async (targets: DriveItem[], action: (item: DriveItem) => Promise<unknown>) => {
    for (const item of targets) await action(item);
    setPicked(new Set());
  };
  const handlers: ItemHandlers = {
    trashed,
    onPreview: (item) => setPreviewId(item.id),
    onRename: (item) => setDialog({ type: "rename", item }),
    onShare: (item) => setDialog({ type: "share", item }),
    onMove: (targets) => setDialog({ type: "move", items: targets }),
    onTrash: (targets) => setDialog({ type: "trash", items: targets }),
    onDestroy: (targets) => setDialog({ type: "destroy", items: targets }),
    onRestore: (targets) => void run(() => forEach(targets, (item) => api.post(`${pathOf(item)}/restore`))),
  };
  const openItem = (item: DriveItem) => {
    if (trashed) return;
    if (item.kind === "folder") router.push(folderUrl(item.id));
    else setPreviewId(item.id);
  };
  const changeLayout = (next: "list" | "grid") => {
    setLayout(next);
    // Remembered for the next visit; the view changes even if that fails.
    update({ documents: { defaultView: next } }).catch(() => undefined);
  };

  const isFileDrag = (event: React.DragEvent) => event.dataTransfer.types.includes("Files");
  const drop = mayAdd ? {
    onDragEnter: (event: React.DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      depth.current += 1;
      setDragOver(true);
    },
    onDragOver: (event: React.DragEvent) => {
      if (isFileDrag(event)) event.preventDefault();
    },
    onDragLeave: () => {
      depth.current = Math.max(0, depth.current - 1);
      if (!depth.current) setDragOver(false);
    },
    onDrop: (event: React.DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      depth.current = 0;
      setDragOver(false);
      const files = Array.from(event.dataTransfer.files);
      if (files.length > UPLOAD_LIMITS.maxFilesPerBatch) showProblem(`Only the first ${UPLOAD_LIMITS.maxFilesPerBatch} files were added.`);
      if (files.length) openUpload(files);
    },
  } : {};

  const columns: ListColumn<DriveItem>[] = [
    {
      id: "name", header: "Name", className: "w-full max-w-0", sortable: true, required: true,
      cell: (item) => (
        <span className="flex min-w-0 items-center gap-3" lang="und" title={item.name}>
          {item.kind === "file" ? <FileTypeIcon name={item.name} className="size-5 shrink-0" /> : <FolderIcon className="size-5 shrink-0 fill-amber-400/30 text-amber-500 dark:text-amber-400" />}
          <span className={cn("truncate", item.kind === "folder" && "font-medium")}>{item.name}</span>
          {item.shared ? <Users className="size-3.5 shrink-0 text-muted-foreground" aria-label={tx("Shared")} /> : null}
        </span>
      ),
    },
    { id: "owner", header: "Owner", className: "hidden w-40 lg:table-cell", cell: (item) => <span className="block truncate text-muted-foreground">{item.owner.id === userId ? tx("Me") : item.owner.name}</span> },
    { id: "updated_at", header: "Changed", sortable: true, className: "hidden w-36 md:table-cell", cell: (item) => <span className="whitespace-nowrap text-muted-foreground">{formatRelative(item.updated_at, tx)}</span> },
    { id: "size_bytes", header: "Size", sortable: true, className: "hidden w-24 sm:table-cell", cell: (item) => <span className="whitespace-nowrap text-muted-foreground tabular-nums">{item.kind === "file" ? formatBytes(item.size_bytes) : "—"}</span> },
  ];
  const empty = trashed ? "Trash is empty" : list.filtered ? "Nothing matches" : view === "shared" && !folderId ? "Nothing is shared with you yet" : "This folder is empty";
  const emptyHint = trashed ? "Deleted items appear here and can be restored." : mayAdd && !list.filtered ? "Drop files here, or use New to upload." : undefined;

  if (folder.error) {
    return <AppPageLayout><ErrorState message={folder.error} action={<Button variant="outline" nativeButton={false} render={<Link href={ROUTES.documents} />}>{tx("My documents")}</Button>} /></AppPageLayout>;
  }
  return (
    <AppPageLayout scroll="fill">
      <div className="relative flex min-h-0 flex-1 flex-col" {...drop}>
        <PageHeader
          title={folder.data ? <span lang="und">{folder.data.name}</span> : VIEWS.find((v) => v.value === view)!.label}
          actions={folder.data ? <FolderActions folder={folder.data} handlers={handlers} /> : null}
        />

        {dragOver ? (
          <div aria-hidden className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-primary/5 backdrop-blur-[1px]">
            <div className="flex flex-col items-center gap-2 rounded-2xl bg-background px-6 py-5 text-center shadow-lg">
              <Upload className="size-6 text-primary" />
              <p className="font-medium">{tx("Drop files to upload")}</p>
              <p className="text-sm text-muted-foreground" lang="und">{place}</p>
            </div>
          </div>
        ) : null}

        <PageTabs>
          <nav aria-label={tx("Documents")} className="flex w-fit rounded-lg bg-muted p-0.5">
            {VIEWS.map(({ value, label, href, icon: Icon }) => {
              const active = value === view && (!folderId || value !== "trash");
              return (
                <Link key={value} href={href} aria-current={active && !folderId ? "page" : undefined} className={cn("flex items-center gap-1.5 rounded-md px-3 py-1 text-sm whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", active && !folderId ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                  <Icon className="size-4" />
                  {tx(label)}
                </Link>
              );
            })}
          </nav>
        </PageTabs>
        {chosen.length ? (
          <PageTools>
            <SelectionBar items={chosen} handlers={handlers} canDestroy={can("documents.delete")} onClear={() => setPicked(new Set())} />
          </PageTools>
        ) : (
          <ListToolbar list={list} placeholder={trashed ? "Search trash" : "Search documents"}>
            <FilterSelect label="Type" value={list.filters.type} options={TYPES} onChange={(v) => list.setFilter("type", v)} />
            <div className="flex items-center gap-2">
              {trashed ? null : (
                <div className="flex items-center rounded-lg border p-0.5" role="group" aria-label={tx("View")}>
                  {([["list", List, "List view"], ["grid", LayoutGrid, "Grid view"]] as const).map(([value, Icon, label]) => (
                    <Button key={value} variant={layout === value ? "secondary" : "ghost"} size="icon-sm" aria-label={tx(label)} aria-pressed={layout === value} onClick={() => changeLayout(value)}>
                      <Icon className="size-4" />
                    </Button>
                  ))}
                </div>
              )}
              {mayAdd ? (
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button />}><Plus className="size-4" />{tx("New")}</DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem onClick={() => setDialog({ type: "folder" })}><FolderPlus className="size-4" />{tx("New folder")}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => openUpload()}><Upload className="size-4" />{tx("Upload files")}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          </ListToolbar>
        )}

        {trashed || layout === "list" ? (
          <ListTable
            {...list.table}
            columns={columns}
            rowKey={(item) => item.id}
            rowLabel={(item) => item.name}
            errorTitle="Couldn't load documents"
            selected={picked}
            onSelectedChange={setPicked}
            onRowClick={openItem}
            rowActions={(item) => <RowActions item={item} handlers={handlers} />}
            rowContextMenu={(item) => <RowContext item={item} handlers={handlers} />}
            emptyTitle={empty}
            emptyDescription={emptyHint}
          />
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div data-list-scroll className="relative min-h-0 flex-1 overflow-y-auto p-0.5">
              {list.table.error && !items.length ? <ErrorState message={list.table.error} action={<Button variant="outline" onClick={list.table.onRetry}>{tx("Try again")}</Button>} /> : list.table.loading ? <LoadingState /> : items.length ? (
                <DocumentGrid
                  items={items}
                  selected={picked}
                  onToggleSelect={(id, checked) => setPicked((now) => new Set(checked ? [...now, id] : [...now].filter((x) => x !== id)))}
                  handlers={handlers}
                />
              ) : <EmptyState icon={<Upload className="size-8" />} title={empty} description={emptyHint} />}
              <LoadMore rows={items} active={list.table.hasMore && !list.table.loadingMore && !list.table.error} onLoadMore={list.table.onLoadMore} />
            </div>
            <ListFooter {...list.table} />
          </div>
        )}
      </div>

      {dialog?.type === "folder" ? <NewFolderDialog parentId={folderId} onClose={close} /> : null}
      {dialog?.type === "rename" ? <RenameDialog item={dialog.item} onClose={close} /> : null}
      {dialog?.type === "share" ? <ShareDialog item={dialog.item} onClose={close} /> : null}
      {dialog?.type === "move" ? <MoveDialog items={dialog.items} onClose={close} /> : null}
      {dialog?.type === "trash" ? (
        <ConfirmDialog
          title="Move to trash?"
          description="People it is shared with lose access. You can restore it from the trash."
          confirmLabel="Move to trash"
          onConfirm={async () => {
            await forEach(dialog.items, (item) => api.post(`${pathOf(item)}/trash`));
            if (dialog.items.some((item) => item.id === folderId)) router.push(ROUTES.documents);
          }}
          onClose={close}
        />
      ) : null}
      {dialog?.type === "destroy" ? (
        <ConfirmDialog title="Delete forever?" description="The selected items and everything inside them are deleted. This can't be undone." confirmLabel="Delete forever" onConfirm={() => forEach(dialog.items, (item) => api.delete(pathOf(item)))} onClose={close} />
      ) : null}
      <UploadDialog key={upload.key} initialFiles={upload.files} open={upload.open} onOpenChange={(open) => setUpload((u) => ({ ...u, open }))} parentId={folderId} />
      <DocumentPreviewSheet documentId={previewId} onOpenChange={(open) => !open && setPreviewId(null)} />
    </AppPageLayout>
  );
}

function RowActions({ item, handlers }: { item: DriveItem; handlers: ItemHandlers }) {
  const tx = useText();
  const actions = useItemActions(item, handlers);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="rounded-full" aria-label={`${tx("Actions")}: ${item.name}`} />}>
        <Ellipsis className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56"><ItemMenuItems actions={actions} /></DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Right-click menu of a row (rendered only while open). */
function RowContext({ item, handlers }: { item: DriveItem; handlers: ItemHandlers }) {
  return <ItemMenuItems context actions={useItemActions(item, handlers)} />;
}

/** The menu of the open folder, without "Open". */
function FolderActions({ folder, handlers }: { folder: FolderItem; handlers: ItemHandlers }) {
  return <RowMenu label={folder.name} items={useItemActions(folder, handlers).filter((a) => a.id !== "open")} />;
}

/** Replaces the toolbar while items are selected. */
function SelectionBar({ items, handlers: h, canDestroy, onClear }: { items: DriveItem[]; handlers: ItemHandlers; canDestroy: boolean; onClear: () => void }) {
  const tx = useText();
  const files = items.filter((i) => i.kind === "file");
  const owned = items.every((i) => i.access === "owner");
  const action = (label: string, Icon: typeof X, onClick: () => void, disabled = false) => (
    <Button variant="ghost" size="sm" disabled={disabled} onClick={onClick}><Icon className="size-4" />{tx(label)}</Button>
  );
  return (
    <div role="toolbar" aria-label={tx("Selected items")} className="flex min-h-9 flex-wrap items-center gap-1 rounded-2xl bg-muted py-0.5 pr-2 pl-1">
      <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label={tx("Clear selection")} onClick={onClear}><X className="size-4" /></Button>
      <span className="pr-3 pl-1 text-sm font-medium tabular-nums">{items.length} {tx("selected")}</span>
      {h.trashed ? (
        <>
          {action("Restore", RotateCcw, () => h.onRestore(items))}
          {canDestroy ? action("Delete forever", Trash2, () => h.onDestroy(items)) : null}
        </>
      ) : (
        <>
          {action("Download", Download, () => void files.reduce((before, file) => before.then(() => downloadDocument(file)), Promise.resolve()), !files.length)}
          {action("Move", FolderInput, () => h.onMove(items), !owned)}
          {action("Move to trash", Trash2, () => h.onTrash(items), !owned)}
        </>
      )}
    </div>
  );
}
