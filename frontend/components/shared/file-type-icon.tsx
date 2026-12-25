import {
  FolderClosed,
  FileText,
  Image,
  File,
  FileSpreadsheet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { fileTypeBucket } from "@/lib/formatters";

/** Icon of a file by its name, or a folder. */
export function FileTypeIcon({
  name,
  folder = false,
  className,
}: {
  name?: string;
  folder?: boolean;
  className?: string;
}) {
  if (folder) {
    return (
      <FolderClosed
        className={cn("size-4 text-amber-700 dark:text-amber-400", className)}
      />
    );
  }
  const bucket = fileTypeBucket(name ?? "");
  const Icon =
    bucket === "pdf"
      ? FileText
      : bucket === "image"
        ? Image
        : bucket === "spreadsheet"
          ? FileSpreadsheet
          : File;
  return (
    <Icon
      className={cn(
        "size-4 text-muted-foreground",
        bucket === "pdf" && "text-red-500",
        bucket === "image" && "text-violet-500",
        bucket === "spreadsheet" && "text-emerald-700",
        className,
      )}
    />
  );
}

