"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { showProblem } from "@/lib/problem";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Trash2,
  Upload,
  Plus,
  ChevronDown,
  Download,
  FolderInput,
  RotateCcw,
  X,
  LayoutGrid,
  List,
  EllipsisVertical,
  Folder as FolderIcon,
  FolderPlus,
  ChevronRight,
  Pencil,
  CircleAlert,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { DocumentsFilterMenu } from "@/features/documents/filter-menu";
import { DocumentGrid } from "@/features/documents/document-grid";
import { useIdlePreload, useOpenedOnce } from "@/hooks/use-idle-preload";
import {
  ContextMenuItems,
  ItemMenuItems,
  downloadDocument,
  useItemActions,
} from "@/features/documents/item-menu";
import { FileTypeIcon } from "@/components/shared/file-type-icon";
import { EmptyState } from "@/components/shared/states";
import {
  ListPager,
  ListTable,
  LogSearch,
  type ListColumn,
  type SortState,
} from "@/components/shared/list-table";
import { useSession } from "@/lib/session";
import { AppPageLayout } from "@/components/shared/app-page-layout";
import { getApi, useMockQuery, useDataVersion } from "@/lib/api/api-client";
import { ROUTES, UPLOAD_LIMITS } from "@/lib/config/env";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { CATEGORY_LABEL, formatBytes, formatRelative } from "@/lib/formatters";
import type {
  FileBrowserQuery,
  FileSystemItem,
  Folder,
} from "@/lib/types";
import { usePreferences } from "@/lib/preferences";
import { DropdownMenuSeparator } from "@/components/ui/dropdown-menu";

const loadDialogs = () => import("@/features/documents/dialogs");
const loadUpload = () => import("@/features/documents/upload-dialog");
const loadPreview = () => import("@/features/documents/preview-sheet");
const loadAllDialogs = () => Promise.all([loadDialogs(), loadUpload(), loadPreview()]);
const NewFolderDialog = dynamic(() => loadDialogs().then((module) => module.NewFolderDialog), { ssr: false });
const RenameDialog = dynamic(() => loadDialogs().then((module) => module.RenameDialog), { ssr: false });
const MoveDialog = dynamic(() => loadDialogs().then((module) => module.MoveDialog), { ssr: false });
const UploadDialog = dynamic(() => loadUpload().then((module) => module.UploadDialog), { ssr: false });
const DocumentPreviewSheet = dynamic(() => loadPreview().then((module) => module.DocumentPreviewSheet), { ssr: false });

/**
 * Google Drive-like Documents browser (spec §5/§12) on the shared ListTable.
 * The mock repository paginates/sorts/filters on the "server"
 * (`documents.list`), and the same page of data feeds the grid view. Every
 * action mutates the shared store so dashboard/reports/OCR reflect it.
 */

const PAGE_SIZE = 50;

function modifiedRange(modified: DocumentsFilterState["modified"]): { from?: string; to?: string } {
  if (modified === "any") return {};
  const now = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  if (modified === "today") return { from: iso(now), to: iso(now) };
  const days = modified === "week" ? 7 : 30;
  return { from: iso(new Date(now.getTime() - days * 86_400_000)), to: iso(now) };
}

export type DocumentsFilterState = {
  type?: FileBrowserQuery["type"];
  ownerId?: string;
  source?: FileBrowserQuery["source"];
  ocrStatus?: FileBrowserQuery["ocrStatus"];
  modified: "any" | "today" | "week" | "month";
};

const EMPTY_FILTERS: DocumentsFilterState = { modified: "any" };

export function DocumentsPage() {
  const router = useRouter();
  const { session } = useSession();
  const searchParams = useSearchParams();
  const version = useDataVersion();
  const folderId = searchParams.get("folderId") || null;
  const trashed = searchParams.get("trashed") === "1";
  const openUploadOnMount = searchParams.get("upload") === "1";

  const [searchInput, setSearchInput] = React.useState("");
  const search = useDebouncedValue(searchInput);
  const [filters, setFilters] = React.useState<DocumentsFilterState>(EMPTY_FILTERS);
  const [sortBy, setSortBy] = React.useState<FileBrowserQuery["sortBy"]>("name");
  const [sortDirection, setSortDirection] = React.useState<FileBrowserQuery["sortDirection"]>("asc");
  const [page, setPage] = React.useState(1);
  const [viewOverride, setViewOverride] = React.useState<"list" | "grid" | null>(null);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());

  const [newFolderOpen, setNewFolderOpen] = React.useState(false);
  const [uploadOpen, setUploadOpen] = React.useState(openUploadOnMount);
  const [renameItem, setRenameItem] = React.useState<FileSystemItem | null>(null);
  const [moveItems, setMoveItems] = React.useState<FileSystemItem[]>([]);
  const [previewId, setPreviewId] = React.useState<string | null>(null);
  const [confirmTrash, setConfirmTrash] = React.useState<FileSystemItem[] | null>(null);
  const [confirmDestroy, setConfirmDestroy] = React.useState<FileSystemItem[] | null>(null);

  // Drive-style "drop files anywhere": the upload dialog is remounted (key)
  // with the dropped files pre-queued.
  const [droppedFiles, setDroppedFiles] = React.useState<File[]>([]);
  const [uploadKey, setUploadKey] = React.useState(0);
  const [dragOver, setDragOver] = React.useState(false);
  const dragDepth = React.useRef(0);

  const { prefs, update: updatePrefs } = usePreferences();
  const users = useMockQuery(() => getApi().auth.listUsers(), []);
  const ownersById = React.useMemo(
    () => new Map((users.data ?? []).map((u) => [u.id, u.name])),
    [users.data],
  );

  // View preference is derived until the user explicitly toggles (no effect).
  const view: "list" | "grid" = viewOverride ?? prefs.documents.defaultView;
  const viewMode = trashed ? "list" : view;

  // Re-open the upload dialog whenever the ?upload=1 param reappears.
  const uploadParam = openUploadOnMount;
  const [uploadParamSeen, setUploadParamSeen] = React.useState(uploadParam);
  if (uploadParam !== uploadParamSeen) {
    setUploadParamSeen(uploadParam);
    setUploadOpen(uploadParam);
  }

  // Reset selection + page whenever the browsing context changes (spec §5.4).
  const range = modifiedRange(filters.modified);
  const queryKey = JSON.stringify({
    folderId, trashed, search, filters, sortBy, sortDirection,
  });
  const [lastResetKey, setLastResetKey] = React.useState(queryKey);
  if (queryKey !== lastResetKey) {
    setLastResetKey(queryKey);
    setSelected(new Set());
    setPage(1);
  }

  const query: FileBrowserQuery = {
    parentId: trashed ? (folderId ?? null) : folderId,
    search: search.trim() || undefined,
    type: filters.type,
    ownerId: filters.ownerId,
    source: filters.source,
    ocrStatus: filters.ocrStatus,
    modifiedFrom: range.from,
    modifiedTo: range.to,
    sortBy,
    sortDirection,
    page,
    pageSize: PAGE_SIZE,
    includeTrashed: trashed,
  };

  const listing = useMockQuery(() => getApi().documents.list(query), [JSON.stringify(query), version]);
  const pathQuery = useMockQuery(() => getApi().documents.getPath(folderId), [folderId, version]);

  const items = listing.data?.items ?? [];
  const activeFilterCount =
    (filters.type ? 1 : 0) +
    (filters.ownerId ? 1 : 0) +
    (filters.source ? 1 : 0) +
    (filters.ocrStatus ? 1 : 0) +
    (filters.modified !== "any" ? 1 : 0);

  const selectedItems = items.filter((i) => selected.has(i.id));

  const changeView = async (next: "list" | "grid") => {
    setViewOverride(next);
    try {
      // Remembered as the default view (Settings › Document Preferences).
      await updatePrefs({ documents: { defaultView: next } });
    } catch {
      // The view still changes for this visit; the saved default is unchanged.
    }
  };

  const afterMutate = () => {};
  const newFolderSeen = useOpenedOnce(newFolderOpen);
  const uploadSeen = useOpenedOnce(uploadOpen);
  const renameSeen = useOpenedOnce(renameItem !== null);
  const moveSeen = useOpenedOnce(moveItems.length > 0);
  const previewSeen = useOpenedOnce(previewId !== null);
  useIdlePreload(loadAllDialogs);
  const openPreview = (item: FileSystemItem) => setPreviewId(item.id);
  const openRename = (item: FileSystemItem) => setRenameItem(item);
  const openMove = (items: FileSystemItem[]) => setMoveItems(items);
  const queueTrash = (items: FileSystemItem[]) => setConfirmTrash(items);
  const queueDestroy = (items: FileSystemItem[]) => setConfirmDestroy(items);

  const isFileDrag = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");
  const dropHandlers = trashed
    ? {}
    : {
        onDragEnter: (e: React.DragEvent) => {
          if (!isFileDrag(e)) return;
          e.preventDefault();
          dragDepth.current += 1;
          setDragOver(true);
        },
        onDragOver: (e: React.DragEvent) => {
          if (isFileDrag(e)) e.preventDefault();
        },
        onDragLeave: (e: React.DragEvent) => {
          if (!isFileDrag(e)) return;
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragOver(false);
        },
        onDrop: (e: React.DragEvent) => {
          if (!isFileDrag(e)) return;
          e.preventDefault();
          dragDepth.current = 0;
          setDragOver(false);
          const files = Array.from(e.dataTransfer.files);
          if (!files.length) return;
          if (files.length > UPLOAD_LIMITS.maxFilesPerBatch) {
            showProblem(
              `Only the first ${UPLOAD_LIMITS.maxFilesPerBatch} files were added — that's the limit per upload.`,
            );
          }
          setDroppedFiles(files);
          setUploadKey((k) => k + 1);
          setUploadOpen(true);
        },
      };

  const openUpload = () => {
    setDroppedFiles([]);
    setUploadOpen(true);
  };

  const currentFolder = pathQuery.data?.at(-1);
  const currentFolderName = folderId ? (currentFolder?.name ?? "this folder") : "My documents";

  const setFiltersAndReset = (next: DocumentsFilterState) => {
    setFilters(next);
    setPage(1);
  };

  const sort: SortState = { id: sortBy, direction: sortDirection };
  const onSortChange = (next: SortState) => {
    setSortBy(next.id as FileBrowserQuery["sortBy"]);
    setSortDirection(next.direction);
  };

  const openItem = (item: FileSystemItem) => {
    if (trashed) return;
    if (item.kind === "folder") router.push(`${ROUTES.documents}?folderId=${item.id}`);
    else setPreviewId(item.id);
  };

  const restore = async (targets: FileSystemItem[]) => {
    try {
      await getApi().documents.restore(targets.map((i) => i.id));
      setSelected(new Set());
    } catch (error) {
      showProblem(error instanceof Error ? error.message : "Restore failed.");
    }
  };

  const downloadAll = async (targets: FileSystemItem[]) => {
    const files = targets.filter((i) => i.kind === "file");
    if (!files.length) {
      showProblem("Folders can't be downloaded yet — select files instead.");
      return;
    }
    for (const file of files) await downloadDocument(file);
  };

  const menuHandlers = {
    trashed,
    onPreview: openPreview,
    onRename: openRename,
    onMove: openMove,
    onTrash: queueTrash,
    onDestroyForever: queueDestroy,
    onAfterMutate: afterMutate,
  };

  // Keyboard shortcuts: "/" search · Esc clear selection · Delete → trash.
  const searchRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.closest("input, textarea, select, [contenteditable=true]");
      if (document.querySelector("[role=dialog], [role=alertdialog], [role=menu]")) return;
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key === "Escape" && selectedItems.length) {
        setSelected(new Set());
      } else if ((event.key === "Delete" || event.key === "Backspace") && !typing && selectedItems.length) {
        event.preventDefault();
        if (trashed) setConfirmDestroy(selectedItems);
        else setConfirmTrash(selectedItems);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selectedItems, trashed]);

  const columns: ListColumn<FileSystemItem>[] = [
    {
      id: "name",
      header: "Name",
      className: "w-full max-w-0",
      sortable: true,
      required: true,
      cell: (item) => {
        const doc = item.kind === "file" ? item : undefined;
        return (
          <span className="flex min-w-0 items-center gap-3" lang="und" title={item.name}>
            {doc ? (
              <FileTypeIcon mimeType={doc.mimeType} name={doc.name} className="size-5 shrink-0" />
            ) : (
              <FolderIcon className="size-5 shrink-0 fill-amber-400/30 text-amber-500 dark:text-amber-400" />
            )}
            <span className={cn("truncate", !doc && "font-medium")}>{item.name}</span>
            {doc?.ocrStatus === "failed" ? (
              <CircleAlert className="size-3.5 shrink-0 text-red-500" aria-label="OCR failed" />
            ) : null}
          </span>
        );
      },
    },
    {
      id: "owner",
      header: "Owner",
      className: "hidden w-40 xl:table-cell",
      cell: (item) => (
        <span className="block truncate text-muted-foreground">
          {item.ownerId === session?.user.id ? "me" : (ownersById.get(item.ownerId) ?? "—")}
        </span>
      ),
    },
    {
      id: "updatedAt",
      header: "Modified",
      sortable: true,
      className: "hidden w-36 md:table-cell",
      cell: (item) => (
        <span className="whitespace-nowrap text-muted-foreground" title={new Date(item.updatedAt).toUTCString()}>
          {formatRelative(item.updatedAt)}
        </span>
      ),
    },
    {
      id: "category",
      header: "Type",
      sortable: true,
      className: "hidden w-32 lg:table-cell",
      cell: (item) => (
        <span className="text-muted-foreground">
          {item.kind === "folder" ? "Folder" : (CATEGORY_LABEL[item.category] ?? item.category)}
        </span>
      ),
    },
    {
      id: "sizeBytes",
      header: "Size",
      sortable: true,
      className: "hidden w-24 sm:table-cell",
      cell: (item) => (
        <span className="whitespace-nowrap text-muted-foreground tabular-nums">
          {item.kind === "file" ? formatBytes(item.sizeBytes) : "—"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      required: true,
      align: "right",
      // Wide enough for the buttons that appear on hover, so they never cover another column.
      className: "w-14 md:pl-28",
      cell: (item) => <DocumentRowActions item={item} {...menuHandlers} />,
    },
  ];

  const quickActions = (item: FileSystemItem) =>
    trashed ? (
      <QuickAction label="Restore" onClick={() => void restore([item])}>
        <RotateCcw className="size-4" />
      </QuickAction>
    ) : (
      <>
        {item.kind === "file" ? (
          <QuickAction label="Download" onClick={() => void downloadDocument(item)}>
            <Download className="size-4" />
          </QuickAction>
        ) : (
          <QuickAction label="Rename" onClick={() => openRename(item)}>
            <Pencil className="size-4" />
          </QuickAction>
        )}
        <QuickAction label="Move" onClick={() => openMove([item])}>
          <FolderInput className="size-4" />
        </QuickAction>
        <QuickAction label="Move to trash" onClick={() => queueTrash([item])}>
          <Trash2 className="size-4" />
        </QuickAction>
      </>
    );

  const isRootEmpty = !trashed && !search && activeFilterCount === 0;
  const total = listing.data?.total ?? 0;

  const toolbar =
    selectedItems.length > 0 ? (
      <SelectionBar
        count={selectedItems.length}
        trashed={trashed}
        onClear={() => setSelected(new Set())}
        onDownload={() => void downloadAll(selectedItems)}
        onMove={() => setMoveItems(selectedItems)}
        onTrash={() => setConfirmTrash(selectedItems)}
        onRestore={() => void restore(selectedItems)}
        onDestroyForever={() => setConfirmDestroy(selectedItems)}
      />
    ) : (
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        <LogSearch
          inputRef={searchRef}
          value={searchInput}
          onChange={setSearchInput}
          placeholder={trashed ? "Search trash" : `Search ${folderId ? currentFolderName : "documents"}`}
        />
        {!trashed ? (
          <DocumentsFilterMenu
            filters={filters}
            onFiltersChange={setFiltersAndReset}
            owners={users.data ?? []}
            activeFilterCount={activeFilterCount}
          />
        ) : null}
        {activeFilterCount > 0 ? (
          <Button variant="ghost" size="sm" onClick={() => setFiltersAndReset(EMPTY_FILTERS)}>
            Clear filters
          </Button>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {!trashed ? (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button />}>
                <Plus className="size-4" />
                New
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onClick={() => setNewFolderOpen(true)}>
                  <FolderPlus className="size-4" />
                  New folder
                </DropdownMenuItem>
                <DropdownMenuItem onClick={openUpload}>
                  <Upload className="size-4" />
                  Upload files
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          {!trashed ? (
            <div className="flex items-center rounded-lg border p-0.5" role="group" aria-label="View mode">
              <Button
                variant={viewMode === "list" ? "secondary" : "ghost"}
                size="icon-sm"
                aria-label="List view"
                aria-pressed={viewMode === "list"}
                onClick={() => void changeView("list")}
              >
                <List className="size-4" />
              </Button>
              <Button
                variant={viewMode === "grid" ? "secondary" : "ghost"}
                size="icon-sm"
                aria-label="Grid view"
                aria-pressed={viewMode === "grid"}
                onClick={() => void changeView("grid")}
              >
                <LayoutGrid className="size-4" />
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    );

  const pager = (
    <ListPager page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />
  );

  return (
    <AppPageLayout scroll="fill">
      <div className="relative flex min-h-0 flex-1 flex-col" {...dropHandlers}>
        <DriveHeader
          trashed={trashed}
          path={folderId ? (pathQuery.data ?? []) : []}
          onNewFolder={() => setNewFolderOpen(true)}
          onUpload={openUpload}
          onRenameFolder={(folder) => setRenameItem(folder)}
          onTrashFolder={(folder) => setConfirmTrash([folder])}
        />

        {dragOver ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-primary/5 backdrop-blur-[1px]"
          >
            <div className="flex flex-col items-center gap-2 rounded-2xl bg-background px-6 py-5 text-center shadow-lg">
              <Upload className="size-6 text-primary" />
              <p className="font-medium">Drop files to upload</p>
              <p className="text-sm text-muted-foreground" lang="und">
                to {currentFolderName}
              </p>
            </div>
          </div>
        ) : null}

        <div className="pb-3">{toolbar}</div>

        {viewMode === "list" ? (
          <ListTable<FileSystemItem>
            columns={columns}
            rows={items}
            rowKey={(item) => item.id}
            rowLabel={(item) => item.name}
            loading={listing.loading}
            error={listing.error}
            errorTitle="Couldn't load documents"
            variant="raised"
            density="compact"
            pageSize={false}
            selected={selected}
            onSelectedChange={setSelected}
            sort={sort}
            onSortChange={onSortChange}
            onRowClick={openItem}
            rowContextMenu={(item) => <RowContextItems item={item} {...menuHandlers} />}
            rowActions={quickActions}
            footer={pager}
            emptyTitle={
              trashed
                ? "Trash is empty"
                : search
                  ? "No files match your search"
                  : activeFilterCount > 0
                    ? "No files match these filters"
                    : "This folder is empty"
            }
            emptyDescription={
              trashed
                ? "Deleted items appear here and can be restored or removed forever."
                : "Try different keywords or clear some filters."
            }
            empty={
              isRootEmpty ? (
                <div className="flex flex-col items-center">
                  <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <Upload className="size-5" />
                  </span>
                  <p className="mt-3 text-sm font-medium">
                    {folderId ? "This folder is empty" : "No documents yet"}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Drop files here, or upload from your computer.
                  </p>
                  <div className="mt-4 flex gap-2">
                    <Button size="sm" onClick={openUpload}>
                      <Upload className="size-4" />
                      Upload files
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setNewFolderOpen(true)}>
                      <FolderPlus className="size-4" />
                      New folder
                    </Button>
                  </div>
                </div>
              ) : undefined
            }
          />
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto">
              {listing.loading && !listing.data ? null : items.length === 0 ? (
                <EmptyState
                  icon={<Upload className="size-8" />}
                  title={search || activeFilterCount ? "Nothing matches" : "This folder is empty"}
                  description="Drop files here, or use New › Upload files."
                />
              ) : (
                <DocumentGrid
                  items={items}
                  selected={selected}
                  onToggleSelect={(id, checked) => {
                    setSelected((prev) => {
                      const next = new Set(prev);
                      if (checked) next.add(id);
                      else next.delete(id);
                      return next;
                    });
                  }}
                  onPreview={(item) => setPreviewId(item.id)}
                  onRename={setRenameItem}
                  onMove={setMoveItems}
                  onTrash={setConfirmTrash}
                  onDestroyForever={setConfirmDestroy}
                  onAfterMutate={afterMutate}
                  trashed={trashed}
                />
              )}
            </div>
            <div className="overflow-hidden rounded-xl">{pager}</div>
          </div>
        )}
      </div>

      {/* Dialogs */}
      {newFolderSeen ? (
        <NewFolderDialog
          open={newFolderOpen}
          onOpenChange={setNewFolderOpen}
          parentId={folderId}
          onCreated={() => afterMutate()}
        />
      ) : null}
      {uploadSeen ? <UploadDialog
        key={uploadKey}
        initialFiles={droppedFiles}
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        parentId={folderId}
        defaultAutoRun={prefs.documents.ocrAutoRunOnUpload}
      /> : null}
      {renameSeen ? (
        <RenameDialog item={renameItem} onOpenChange={(open) => !open && setRenameItem(null)} onRenamed={afterMutate} />
      ) : null}
      {moveSeen ? (
        <MoveDialog items={moveItems} onOpenChange={(open) => !open && setMoveItems([])} onMoved={afterMutate} />
      ) : null}
      {previewSeen ? (
        <DocumentPreviewSheet documentId={previewId} onOpenChange={(open) => !open && setPreviewId(null)} />
      ) : null}

      <AlertDialog open={!!confirmTrash} onOpenChange={(open) => !open && setConfirmTrash(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Move {confirmTrash?.length === 1 ? `"${confirmTrash[0]?.name}"` : `${confirmTrash?.length} items`} to trash?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Trashed items disappear from the normal browser and can be restored from the
              Trash view. Folder contents are hidden together with the folder.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                void (async () => {
                  if (!confirmTrash) return;
                  try {
                    await getApi().documents.trash(confirmTrash.map((i) => i.id));
                    afterMutate();
                  } catch (error) {
                    showProblem(error instanceof Error ? error.message : "Move to trash failed.");
                  } finally {
                    setConfirmTrash(null);
                  }
                })();
              }}
            >
              Move to trash
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!confirmDestroy} onOpenChange={(open) => !open && setConfirmDestroy(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete forever?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes the selected items and their OCR history. You can&apos;t undo this.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep in trash</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                void (async () => {
                  if (!confirmDestroy) return;
                  try {
                    await getApi().documents.removePermanently(confirmDestroy.map((i) => i.id));
                    afterMutate();
                  } catch (error) {
                    showProblem(error instanceof Error ? error.message : "Delete failed.");
                  } finally {
                    setConfirmDestroy(null);
                  }
                })();
              }}
            >
              Delete forever
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppPageLayout>
  );
}

/**
 * Drive-style page header: clickable folder path whose last segment opens
 * the current-folder menu (new folder, upload, rename, trash), plus
 * My documents / Trash tabs.
 */
function DriveHeader({
  trashed,
  path,
  onNewFolder,
  onUpload,
  onRenameFolder,
  onTrashFolder,
}: {
  trashed: boolean;
  path: Folder[];
  onNewFolder: () => void;
  onUpload: () => void;
  onRenameFolder: (folder: Folder) => void;
  onTrashFolder: (folder: Folder) => void;
}) {
  const current = path.at(-1);
  // Long paths collapse the middle: My documents › … › parent › current.
  const ancestors = path.slice(0, -1);
  const shownAncestors = ancestors.length > 2 ? ancestors.slice(-1) : ancestors;
  const collapsed = ancestors.length > 2;

  const tab = (active: boolean) =>
    cn(
      "flex items-center gap-1.5 rounded-md px-3 py-1 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
      active ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
    );

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
      {trashed ? (
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight">Trash</h1>
          <p className="text-sm text-muted-foreground">
            Items in trash can be restored or deleted forever.
          </p>
        </div>
      ) : (
        <nav aria-label="Folder path" className="flex min-w-0 items-center gap-0.5 text-lg">
          {current ? (
            <Link
              href={ROUTES.documents}
              className="shrink-0 rounded-md px-2 py-1 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              My documents
            </Link>
          ) : null}
          {collapsed ? (
            <>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              <span className="px-1 text-muted-foreground" title={ancestors.slice(0, -1).map((f) => f.name).join(" › ")}>
                …
              </span>
            </>
          ) : null}
          {shownAncestors.map((folder) => (
            <React.Fragment key={folder.id}>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              <Link
                href={`${ROUTES.documents}?folderId=${folder.id}`}
                className="max-w-40 truncate rounded-md px-2 py-1 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                lang="und"
                title={folder.name}
              >
                {folder.name}
              </Link>
            </React.Fragment>
          ))}
          {current ? <ChevronRight className="size-4 shrink-0 text-muted-foreground" /> : null}
          <h1 className="flex min-w-0">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  className="h-auto min-w-0 gap-1 px-2 py-1 text-lg font-semibold"
                  aria-label={`Actions for ${current?.name ?? "My documents"}`}
                />
              }
            >
              <span className="truncate" lang="und" title={current?.name}>
                {current?.name ?? "My documents"}
              </span>
              <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52">
              <DropdownMenuItem onClick={onNewFolder}>
                <FolderPlus className="size-4" />
                New folder
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onUpload}>
                <Upload className="size-4" />
                Upload files
              </DropdownMenuItem>
              {current ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => onRenameFolder(current)}>
                    <Pencil className="size-4" />
                    Rename folder
                  </DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onClick={() => onTrashFolder(current)}>
                    <Trash2 className="size-4" />
                    Move folder to trash
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
          </h1>
        </nav>
      )}

      <nav aria-label="Documents location" className="flex rounded-lg bg-muted p-0.5">
        <Link href={ROUTES.documents} aria-current={!trashed ? "page" : undefined} className={tab(!trashed)}>
          <FolderIcon className="size-4" />
          My documents
        </Link>
        <Link
          href={`${ROUTES.documents}?trashed=1`}
          aria-current={trashed ? "page" : undefined}
          className={tab(trashed)}
        >
          <Trash2 className="size-4" />
          Trash
        </Link>
      </nav>
    </div>
  );
}

type MenuHandlers = {
  trashed?: boolean;
  onPreview: (item: FileSystemItem) => void;
  onRename: (item: FileSystemItem) => void;
  onMove: (items: FileSystemItem[]) => void;
  onTrash: (items: FileSystemItem[]) => void;
  onDestroyForever: (items: FileSystemItem[]) => void;
  onAfterMutate: () => void;
};

function useRowActions({ item, ...h }: MenuHandlers & { item: FileSystemItem }) {
  return useItemActions({
    item,
    trashed: h.trashed,
    onPreview: item.kind === "file" ? () => h.onPreview(item) : undefined,
    onRename: () => h.onRename(item),
    onMove: () => h.onMove([item]),
    onTrash: () => h.onTrash([item]),
    onDestroyForever: () => h.onDestroyForever([item]),
    onAfterMutate: h.onAfterMutate,
  });
}

/** Row kebab menu wired to the page-level dialog callbacks. */
function DocumentRowActions(props: MenuHandlers & { item: FileSystemItem }) {
  const actions = useRowActions(props);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className="rounded-full"
            aria-label={`More actions for ${props.item.name}`}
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
}

/** Right-click menu for a list row (rendered only while open). */
function RowContextItems(props: MenuHandlers & { item: FileSystemItem }) {
  const actions = useRowActions(props);
  return <ContextMenuItems actions={actions} />;
}

/** Small icon button shown on row hover. */
function QuickAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="rounded-full"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

/** Drive-style bar that replaces the toolbar while items are selected. */
function SelectionBar({
  count,
  trashed,
  onClear,
  onDownload,
  onMove,
  onTrash,
  onRestore,
  onDestroyForever,
}: {
  count: number;
  trashed: boolean;
  onClear: () => void;
  onDownload: () => void;
  onMove: () => void;
  onTrash: () => void;
  onRestore: () => void;
  onDestroyForever: () => void;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Selected items"
      className="flex min-h-9 flex-wrap items-center gap-1 rounded-full bg-muted py-0.5 pr-2 pl-1"
    >
      <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label="Clear selection" title="Clear selection (Esc)" onClick={onClear}>
        <X className="size-4" />
      </Button>
      <span className="pr-3 pl-1 text-sm font-medium tabular-nums">{count} selected</span>
      {trashed ? (
        <>
          <Button variant="ghost" size="sm" onClick={onRestore}>
            <RotateCcw className="size-4" />
            Restore
          </Button>
          <Button variant="ghost" size="sm" className="text-red-600 dark:text-red-400" onClick={onDestroyForever}>
            <Trash2 className="size-4" />
            Delete forever
          </Button>
        </>
      ) : (
        <>
          <Button variant="ghost" size="sm" onClick={onDownload}>
            <Download className="size-4" />
            Download
          </Button>
          <Button variant="ghost" size="sm" onClick={onMove}>
            <FolderInput className="size-4" />
            Move
          </Button>
          <Button variant="ghost" size="sm" title="Move to trash (Delete)" onClick={onTrash}>
            <Trash2 className="size-4" />
            Trash
          </Button>
        </>
      )}
    </div>
  );
}
