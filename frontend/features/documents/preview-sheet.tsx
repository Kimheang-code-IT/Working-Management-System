"use client";

import { FileTypeIcon } from "@/components/shared/file-type-icon";
import { ErrorState } from "@/components/shared/states";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { FileView } from "@/features/documents/file-view";
import { getApi, useDataVersion, useMockQuery } from "@/lib/api/api-client";

/**
 * Shows the file with the buttons of a browser preview. Details and OCR are
 * in the item's menu and on the document's own page.
 */
export function DocumentPreviewSheet({
  documentId,
  onOpenChange,
}: {
  documentId: string | null;
  onOpenChange: (open: boolean) => void;
}) {
  const version = useDataVersion();
  const query = useMockQuery(
    () => (documentId ? getApi().documents.get(documentId) : Promise.resolve(null)),
    [documentId, version],
  );
  const doc = query.data?.kind === "file" ? query.data : null;

  return (
    <Sheet open={!!documentId} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-none data-[side=right]:md:w-[50vw] data-[side=right]:md:min-w-md"
      >
        <SheetHeader className="h-16 shrink-0 justify-center border-b py-0 pr-16 pl-5">
          <SheetTitle className="flex min-w-0 items-center gap-2 text-sm">
            {doc ? (
              <>
                <FileTypeIcon mimeType={doc.mimeType} name={doc.name} className="size-4 shrink-0" />
                <span className="truncate" lang="und">
                  {doc.name}
                </span>
              </>
            ) : (
              "Document preview"
            )}
          </SheetTitle>
          <SheetDescription className="sr-only">Preview of the file</SheetDescription>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col bg-muted/40">
          {doc ? (
            <FileView doc={doc} />
          ) : query.error ? (
            <div className="p-5">
              <ErrorState message={query.error} />
            </div>
          ) : (
            <Skeleton className="m-5 flex-1 rounded-lg" />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
