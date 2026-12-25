"use client";

import * as React from "react";
import { Plus, X } from "lucide-react";

import { FilterSelect, FormDialog, optionsFrom, useDirectory, type Option } from "@/components/shared/kit";
import { ErrorState, LoadingState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, useAction, useQuery } from "@/lib/api/api-client";
import type { Department, DriveItem, FolderItem, Grant, GrantSubject, Page, Project } from "@/lib/api/types";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

const itemPath = (item: Pick<DriveItem, "id" | "kind">) => `/${item.kind === "folder" ? "folders" : "documents"}/${item.id}`;

export function NewFolderDialog({ parentId, onClose }: { parentId: string | null; onClose: () => void }) {
  return <FormDialog title="New folder" fields={[{ name: "name", label: "Name", required: true }]} submitLabel="Create folder" onSubmit={(values) => api.post("/folders", { ...values, parent_id: parentId })} onClose={onClose} />;
}

export function RenameDialog({ item, onClose }: { item: DriveItem; onClose: () => void }) {
  return <FormDialog title="Rename" fields={[{ name: "name", label: "Name", required: true }]} initial={{ name: item.name }} onSubmit={(values) => api.patch(itemPath(item), values)} onClose={onClose} />;
}

const ROOT = "root";

export function MoveDialog({ items, onClose }: { items: DriveItem[]; onClose: () => void }) {
  const tx = useText();
  const { data: folders = [] } = useQuery<FolderItem[]>("/folders");
  const byId = new Map(folders.map((f) => [f.id, f]));
  const moving = new Set(items.map((i) => i.id));
  /** The folder and those above it, nearest first. */
  const line = (folder: FolderItem) => {
    const path = [folder];
    for (let up = byId.get(folder.parent_id ?? ""); up && !path.includes(up); up = byId.get(up.parent_id ?? "")) path.push(up);
    return path;
  };
  const options: Option[] = [
    { value: ROOT, label: "My documents" },
    // A folder can't go into itself.
    ...folders.filter((f) => !line(f).some((x) => moving.has(x.id))).map((f) => ({ value: f.id, label: line(f).reverse().map((x) => x.name).join(" / ") })),
  ];
  return (
    <FormDialog
      title="Move"
      description={items.length === 1 ? items[0].name : `${items.length} ${tx("items")}`}
      fields={[{ name: "parent_id", label: "Folder", type: "select", required: true, options, hint: "People with access to the folder can open what is inside." }]}
      initial={{ parent_id: items[0]?.parent_id ?? ROOT }}
      submitLabel="Move"
      onSubmit={async ({ parent_id }) => {
        for (const item of items) await api.patch(itemPath(item), { parent_id: parent_id === ROOT ? null : parent_id });
      }}
      onClose={onClose}
    />
  );
}

const SUBJECTS: { value: GrantSubject; label: string }[] = [
  { value: "user", label: "Person" },
  { value: "department", label: "Department" },
  { value: "project", label: "Project" },
  { value: "workspace", label: "Everyone" },
];
const LEVELS = [{ value: "view", label: "Can view" }, { value: "edit", label: "Can edit" }];

type Draft = Pick<Grant, "subject_type" | "subject" | "access">;

/** Who can open the item. Nothing changes until it is saved. */
export function ShareDialog({ item, onClose }: { item: DriveItem; onClose: () => void }) {
  const tx = useText();
  const { can } = useAccess();
  const { run, pending } = useAction();
  const saved = useQuery<Grant[]>(`${itemPath(item)}/grants`);
  const people = useDirectory();
  const departments = useQuery<Department[]>("/departments");
  const projects = useQuery<Page<Project>>(can("projects.view") ? "/projects" : null, { page_size: 200, sort: "name" });
  const [draft, setDraft] = React.useState<Draft[] | null>(null);
  const [type, setType] = React.useState<GrantSubject>("user");
  const [subject, setSubject] = React.useState<string>();
  const [level, setLevel] = React.useState<Grant["access"]>("view");

  const grants = draft ?? saved.data ?? [];
  const choices: Record<GrantSubject, Option[]> = {
    user: people.filter((p) => p.user_id && p.user_id !== item.owner.id).map((p) => ({ value: p.user_id!, label: p.name })),
    department: optionsFrom(departments.data),
    project: optionsFrom(projects.data?.items),
    workspace: [{ value: "workspace", label: "Everyone in the workspace" }],
  };
  const free = choices[type].filter((o) => !grants.some((g) => g.subject_type === type && g.subject.id === o.value));
  const chosen = type === "workspace" ? free[0] : free.find((o) => o.value === subject);

  const add = () => {
    if (!chosen) return;
    setDraft([...grants, { subject_type: type, subject: { id: chosen.value, name: chosen.label }, access: level }]);
    setSubject(undefined);
  };
  const save = async () => {
    const body = { grants: grants.map((g) => ({ subject_type: g.subject_type, subject_id: g.subject.id, access: g.access })) };
    if (await run(() => api.put(`${itemPath(item)}/grants`, body))) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="truncate pr-10">{tx("Share")}: {item.name}</DialogTitle>
          <DialogDescription>{tx(item.kind === "folder" ? "Sharing a folder shares everything inside it." : "Only you and the people listed here can open this file.")}</DialogDescription>
        </DialogHeader>
        {saved.error ? <ErrorState message={saved.error} /> : saved.loading ? <LoadingState /> : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <FilterSelect label="Share with" allLabel={null} value={type} options={SUBJECTS} onChange={(v) => { setType(v as GrantSubject); setSubject(undefined); }} />
              {type === "workspace" ? null : <FilterSelect label="Name" allLabel="Choose" value={chosen?.value} options={free} onChange={setSubject} />}
              <FilterSelect label="Access" allLabel={null} value={level} options={LEVELS} onChange={(v) => setLevel(v as Grant["access"])} />
              <Button variant="outline" disabled={!chosen} onClick={add}>
                <Plus className="size-4" />
                {tx("Add")}
              </Button>
            </div>
            <ul className="max-h-64 divide-y overflow-y-auto rounded-xl border">
              {grants.map((g) => (
                <li key={`${g.subject_type}:${g.subject.id}`} className="flex items-center gap-2 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{tx(g.subject.name)}</span>
                    <span className="block text-xs text-muted-foreground">{tx(SUBJECTS.find((s) => s.value === g.subject_type)!.label)}</span>
                  </span>
                  <FilterSelect label="Access" allLabel={null} value={g.access} options={LEVELS} onChange={(v) => setDraft(grants.map((x) => (x === g ? { ...x, access: v as Grant["access"] } : x)))} />
                  <Button size="icon-sm" variant="ghost" aria-label={`${tx("Stop sharing with")} ${g.subject.name}`} onClick={() => setDraft(grants.filter((x) => x !== g))}>
                    <X className="size-4" />
                  </Button>
                </li>
              ))}
              {grants.length ? null : <li className="p-4 text-center text-muted-foreground">{tx("Not shared with anyone.")}</li>}
            </ul>
          </>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={pending} onClick={onClose}>{tx("Cancel")}</Button>
          <Button disabled={!draft || pending} onClick={() => void save()}>{tx("Save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
