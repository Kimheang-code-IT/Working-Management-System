"use client";

import * as React from "react";
import Link from "next/link";
import { Lock, Paperclip, X } from "lucide-react";

import { FileTypeIcon } from "@/components/shared/file-type-icon";
import { LogSearch } from "@/components/shared/list-table";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api, useAction, useQuery } from "@/lib/api/api-client";
import type { DocumentItem, DocumentLink, DriveItem, LinkTarget, Page } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { formatBytes } from "@/lib/formatters";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

/** Documents attached to a project, task, meeting or request. Attaching alone gives nobody access. */
export function Attachments({ type, id, canAdd = true }: { type: LinkTarget; id: string; canAdd?: boolean }) {
  const tx = useText();
  const { can } = useAccess();
  const { run, pending } = useAction();
  const [adding, setAdding] = React.useState(false);
  const enabled = can("documents.view");
  const links = useQuery<DocumentLink[]>(enabled ? "/document-links" : null, { target_type: type, target_id: id });
  if (!enabled) return null;

  return (
    <section>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{tx("Documents")}</h3>
        {canAdd ? (
          <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
            <Paperclip className="size-4" />
            {tx("Attach")}
          </Button>
        ) : null}
      </div>
      {links.error ? <p className="mt-1 text-sm text-destructive">{links.error}</p> : null}
      {links.data?.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">{tx("No documents attached.")}</p> : null}
      <ul className="mt-1 divide-y">
        {links.data?.map((link) => (
          <li key={link.id} className="flex items-center gap-2 py-2 text-sm">
            {link.document ? (
              <>
                <FileTypeIcon name={link.document.name} />
                <Link href={ROUTES.documentDetail(link.document.id)} className="min-w-0 flex-1 truncate hover:underline" lang="und">
                  {link.document.name}
                </Link>
                <span className="text-xs text-muted-foreground">{formatBytes(link.document.size_bytes)}</span>
              </>
            ) : (
              <>
                <Lock className="size-4 text-muted-foreground" />
                <span className="flex-1 text-muted-foreground">{tx("You don't have access to this document.")}</span>
              </>
            )}
            {link.can_remove ? (
              <Button size="icon-xs" variant="ghost" disabled={pending} aria-label={`${tx("Remove attachment")}: ${link.document?.name ?? ""}`} onClick={() => void run(() => api.delete(`/document-links/${link.id}`))}>
                <X className="size-3.5" />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {adding ? <AttachDialog type={type} id={id} onClose={() => setAdding(false)} /> : null}
    </section>
  );
}

function AttachDialog({ type, id, onClose }: { type: LinkTarget; id: string; onClose: () => void }) {
  const tx = useText();
  const { can } = useAccess();
  const { run, pending } = useAction();
  const [q, setQ] = React.useState("");
  const [chosen, setChosen] = React.useState<DocumentItem>();
  const [give, setGive] = React.useState(false);
  const search = useDebouncedValue(q.trim());
  const found = useQuery<Page<DriveItem>>("/documents", { view: "all", q: search, sort: "-updated_at", page_size: 50 });
  const files = (found.data?.items ?? []).filter((item): item is DocumentItem => item.kind === "file");
  // Only the owner can open a document to more people.
  const canGive = chosen?.access === "owner" && can("documents.share");

  const attach = async () => {
    const done = await run(() => api.post("/document-links", { document_id: chosen?.id, target_type: type, target_id: id, give_access: canGive && give }));
    if (done) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{tx("Attach a document")}</DialogTitle>
          <DialogDescription>{tx("Choose a file you can open. People who can't open it only see that something is attached.")}</DialogDescription>
        </DialogHeader>
        <LogSearch value={q} onChange={setQ} placeholder={tx("Search documents")} className="sm:w-full" />
        <div role="radiogroup" aria-label={tx("Documents")} className="max-h-64 min-h-32 overflow-y-auto rounded-xl border p-1">
          {files.map((file) => (
            <button
              key={file.id}
              type="button"
              role="radio"
              aria-checked={chosen?.id === file.id}
              onClick={() => setChosen(file)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-muted aria-checked:font-medium"
            >
              <FileTypeIcon name={file.name} />
              <span className="min-w-0 flex-1 truncate" lang="und">
                {file.name}
              </span>
              <span className="text-xs text-muted-foreground">{file.owner.name}</span>
            </button>
          ))}
          {!found.loading && files.length === 0 ? <p className="p-4 text-center text-muted-foreground">{found.error ?? tx("No documents found.")}</p> : null}
        </div>
        {canGive ? (
          <Field orientation="horizontal">
            <Switch id="attach-access" checked={give} onCheckedChange={setGive} />
            <FieldLabel htmlFor="attach-access">{tx("Also let the people involved open it")}</FieldLabel>
          </Field>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {tx("Cancel")}
          </Button>
          <Button disabled={!chosen || pending} onClick={() => void attach()}>
            {tx("Attach")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
