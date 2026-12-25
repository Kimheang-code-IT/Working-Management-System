"use client";

import * as React from "react";

import { showProblem } from "@/lib/problem";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Upload, X, CircleAlert, File } from "lucide-react";
import { DOCUMENT_EXTENSIONS, UPLOAD_LIMITS } from "@/lib/config/env";
import { api, errorMessageOf } from "@/lib/api/api-client";
import { fileExtension, formatBytes } from "@/lib/formatters";
import { useText } from "@/lib/preferences";
import { cn } from "@/lib/utils";

/** Drag and drop or pick several files; each is checked, sent on its own and shows its own problem. */

type PendingFile = {
  id: string;
  file: File;
  error?: string;
  progress: number;
  uploaded?: boolean;
};

function validateFile(file: File): string | undefined {
  const ext = fileExtension(file.name);
  if (!ext) return "Files without an extension are not accepted.";
  if (!DOCUMENT_EXTENSIONS.includes(ext)) {
    return `“.${ext}” files are not supported.`;
  }
  if (file.size > UPLOAD_LIMITS.maxFileBytes) {
    return `Exceeds the ${formatBytes(UPLOAD_LIMITS.maxFileBytes)} limit (${formatBytes(file.size)}).`;
  }
  return undefined;
}

function toPending(files: File[]): PendingFile[] {
  return files.map((file) => ({
    id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 8)}`,
    file,
    error: validateFile(file),
    progress: 0,
  }));
}

export function UploadDialog({
  open,
  onOpenChange,
  parentId,
  initialFiles,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  parentId: string | null;
  /** Files dropped onto the Documents page; remount (key) to apply new ones. */
  initialFiles?: File[];
}) {
  const [pendingFiles, setPendingFiles] = React.useState<PendingFile[]>(() =>
    initialFiles?.length
      ? toPending(initialFiles.slice(0, UPLOAD_LIMITS.maxFilesPerBatch))
      : [],
  );
  const tx = useText();
  const [uploading, setUploading] = React.useState(false);
  const [dragActive, setDragActive] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const addFiles = React.useCallback((files: FileList | File[]) => {
    setPendingFiles((prev) => {
      const remaining = UPLOAD_LIMITS.maxFilesPerBatch - prev.length;
      if (remaining <= 0) {
        showProblem(`Up to ${UPLOAD_LIMITS.maxFilesPerBatch} files at a time.`);
        return prev;
      }
      const incoming = Array.from(files);
      if (incoming.length > remaining) {
        showProblem(
          `Showing the first ${remaining} file(s) — up to ${UPLOAD_LIMITS.maxFilesPerBatch} files at a time.`,
        );
      }
      return [...prev, ...toPending(incoming.slice(0, remaining))];
    });
  }, []);

  // Reset the queue each time the dialog opens (state adjusted during render).
  const [lastOpen, setLastOpen] = React.useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) setPendingFiles([]);
  }

  const removeFile = (id: string) => {
    setPendingFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const startUpload = async () => {
    const valid = pendingFiles.filter((f) => !f.error && !f.uploaded);
    if (valid.length === 0) {
      showProblem("No valid files to upload. Remove the rejected files first.");
      return;
    }
    setUploading(true);
    let failed = 0;
    try {
      for (const entry of valid) {
        setPendingFiles((prev) => prev.map((f) => (f.id === entry.id ? { ...f, progress: 50 } : f)));
        try {
          const form = new FormData();
          form.append("file", entry.file);
          if (parentId) form.append("parent_id", parentId);
          await api.post("/documents", form);
          setPendingFiles((prev) =>
            prev.map((f) => (f.id === entry.id ? { ...f, uploaded: true } : f)),
          );
        } catch (err) {
          failed += 1;
          setPendingFiles((prev) =>
            prev.map((f) =>
              f.id === entry.id
                ? { ...f, error: errorMessageOf(err) }
                : f,
            ),
          );
        }
      }
      // Files with a problem stay in the list, so the dialog stays open for them.
      if (!failed) onOpenChange(false);
    } finally {
      setUploading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !uploading && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{tx("Upload files")}</DialogTitle>
          <DialogDescription>
            {tx("Files are private until you share them. Largest file:")} {formatBytes(UPLOAD_LIMITS.maxFileBytes)}
          </DialogDescription>
        </DialogHeader>

        <div
          className={cn(
            "flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors",
            dragActive ? "border-primary bg-primary/5" : "border-border",
          )}
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            if (e.dataTransfer.files.length > 0) addFiles(e.dataTransfer.files);
          }}
          role="button"
          tabIndex={0}
          aria-label="Add files by dropping them here or pressing Enter to browse"
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
        >
          <Upload className="size-6 text-muted-foreground" />
          <p className="text-sm font-medium">{tx("Drop files here or click to browse")}</p>
          <p className="text-xs text-muted-foreground">
            {tx("PDF, images, Excel, Word, PowerPoint, text, audio or video")}
          </p>
          <input
            ref={inputRef}
            type="file"
            multiple
            className="sr-only"
            aria-hidden
            tabIndex={-1}
            accept={DOCUMENT_EXTENSIONS.map((e) => `.${e}`).join(",")}
            onChange={(e) => {
              if (e.currentTarget.files?.length) addFiles(e.currentTarget.files);
              e.currentTarget.value = "";
            }}
          />
        </div>

        {pendingFiles.length > 0 ? (
          <div className="max-h-48 space-y-2 overflow-y-auto">
            {pendingFiles.map((entry) => (
              <div key={entry.id} className="rounded-xl border p-2.5">
                <div className="flex items-center gap-2">
                  <File className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-sm">{entry.file.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {formatBytes(entry.file.size)}
                  </span>
                  {entry.uploaded ? (
                    <span className="shrink-0 text-xs text-emerald-700 dark:text-emerald-400">
                      Done
                    </span>
                  ) : (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Remove ${entry.file.name}`}
                      onClick={() => removeFile(entry.id)}
                    >
                      <X className="size-3" />
                    </Button>
                  )}
                </div>
                {entry.error ? (
                  <p className="mt-1 flex items-start gap-1 text-xs text-red-600 dark:text-red-400">
                    <CircleAlert className="mt-0.5 size-3 shrink-0" />
                    {entry.error}
                  </p>
                ) : (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={entry.uploaded ? 100 : entry.progress} aria-valuemin={0} aria-valuemax={100}>
                    <div
                      className="h-full rounded-full bg-primary transition-[width] duration-150"
                      style={{ width: `${entry.uploaded ? 100 : entry.progress}%` }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : null}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={uploading}>
            {tx("Cancel")}
          </Button>
          <Button onClick={() => void startUpload()} disabled={uploading || pendingFiles.every((f) => f.error || f.uploaded)}>
            {uploading ? tx("Uploading…") : `${tx("Upload")} (${pendingFiles.filter((f) => !f.error && !f.uploaded).length})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

