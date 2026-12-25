"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { ConfirmDialog, Details, RowMenu } from "@/components/shared/kit";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState, LoadingState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MoveDialog, RenameDialog, ShareDialog } from "@/features/documents/dialogs";
import { FileView } from "@/features/documents/file-view";
import { downloadDocument, folderUrl, useItemActions } from "@/features/documents/item-menu";
import { api, useAction, useQuery } from "@/lib/api/api-client";
import type { DocumentItem, DocumentUsage, Ref } from "@/lib/api/types";
import { ROUTES } from "@/lib/config/env";
import { formatBytes, formatDateTime } from "@/lib/formatters";
import { useText } from "@/lib/preferences";

const usageUrl = (u: DocumentUsage) => ({ project: ROUTES.project(u.target_id), meeting: ROUTES.meeting(u.target_id), request: `${ROUTES.requests}?request=${u.target_id}`, task: null })[u.target_type];

export function DocumentDetail({ documentId }: { documentId: string }) {
  const tx = useText();
  const { data: doc, error } = useQuery<DocumentItem & { path: Ref[] }>(`/documents/${documentId}`);
  if (error) return <AppPageLayout><ErrorState message={error} action={<Button variant="outline" nativeButton={false} render={<Link href={ROUTES.documents} />}>{tx("My documents")}</Button>} /></AppPageLayout>;
  if (!doc) return <AppPageLayout><LoadingState /></AppPageLayout>;
  return <Loaded doc={doc} />;
}

function Loaded({ doc }: { doc: DocumentItem & { path: Ref[] } }) {
  const tx = useText();
  const router = useRouter();
  const { run } = useAction();
  const usage = useQuery<DocumentUsage[]>(`/documents/${doc.id}/usage`);
  const [dialog, setDialog] = React.useState<"rename" | "move" | "share" | "trash" | "destroy" | null>(null);
  const close = () => setDialog(null);
  const actions = useItemActions(doc, {
    trashed: !!doc.trashed_at,
    onPreview: () => undefined,
    onRename: () => setDialog("rename"),
    onMove: () => setDialog("move"),
    onShare: () => setDialog("share"),
    onTrash: () => setDialog("trash"),
    onDestroy: () => setDialog("destroy"),
    onRestore: () => void run(() => api.post(`/documents/${doc.id}/restore`)),
  });
  const parent = doc.path.at(-1);
  return (
    <AppPageLayout>
      <div className="mx-auto flex w-full max-w-6xl flex-col">
        <PageHeader
          title={<span className="break-all" lang="und">{doc.name}</span>}
          status={doc.trashed_at ? <Badge variant="secondary">{tx("This file is in the trash.")}</Badge> : null}
          actions={
            <>
              <Button variant="outline" onClick={() => void downloadDocument(doc)}><Download className="size-4" />{tx("Download")}</Button>
              <RowMenu label={doc.name} items={actions.filter((a) => !["preview", "open", "download"].includes(a.id))} />
            </>
          }
        />
        <div className="grid grid-cols-1 gap-6 pb-6 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="flex h-[70vh] min-h-96 flex-col overflow-hidden rounded-xl border bg-muted/30"><FileView doc={doc} /></div>
          <div className="flex min-w-0 flex-col gap-6">
            <Details
              items={[
                ["Owner", doc.owner.name],
                ["Your access", tx({ owner: "Full access", edit: "Can edit", view: "Can view" }[doc.access])],
                ["Folder", parent ? <Link key="f" className="hover:underline" href={folderUrl(parent.id)}>{parent.name}</Link> : null],
                ["Size", formatBytes(doc.size_bytes)],
                ["Uploaded", formatDateTime(doc.created_at)],
                ["Changed", formatDateTime(doc.updated_at)],
              ]}
            />
            <section className="text-sm">
              <h2 className="font-medium">{tx("Attached to")}</h2>
              {usage.data?.length ? (
                <ul className="mt-2 flex flex-col gap-2">
                  {usage.data.map((u) => {
                    const href = usageUrl(u);
                    return <li key={u.id}>{href ? <Link className="hover:underline" href={href}>{u.label}</Link> : u.label}</li>;
                  })}
                </ul>
              ) : <p className="mt-1 text-muted-foreground">{usage.error ?? tx("Not attached to anything you can see.")}</p>}
            </section>
          </div>
        </div>
      </div>
      {dialog === "rename" ? <RenameDialog item={doc} onClose={close} /> : null}
      {dialog === "move" ? <MoveDialog items={[doc]} onClose={close} /> : null}
      {dialog === "share" ? <ShareDialog item={doc} onClose={close} /> : null}
      {dialog === "trash" ? <ConfirmDialog title="Move to trash?" description="People it is shared with lose access. You can restore it from the trash." confirmLabel="Move to trash" onConfirm={() => api.post(`/documents/${doc.id}/trash`)} onClose={close} /> : null}
      {dialog === "destroy" ? (
        <ConfirmDialog
          title="Delete forever?"
          description="The file is deleted. This can't be undone."
          confirmLabel="Delete forever"
          onConfirm={async () => {
            await api.delete(`/documents/${doc.id}`);
            router.push(`${ROUTES.documents}?view=trash`);
          }}
          onClose={close}
        />
      ) : null}
    </AppPageLayout>
  );
}
