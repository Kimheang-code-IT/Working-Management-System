"use client";

import * as React from "react";
import { Plus } from "lucide-react";

import { ConfirmDialog, FilterSelect, RowMenu } from "@/components/shared/kit";
import { ListTable, StackedCell, type ListColumn } from "@/components/shared/list-table";
import { PageTools } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { api, errorMessageOf, refreshQueries, useQuery } from "@/lib/api/api-client";
import type { PermissionInfo, Role, Scope } from "@/lib/api/types";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

const SCOPES: { value: Scope; label: string }[] = [
  { value: "own", label: "Own" },
  { value: "team", label: "Team" },
  { value: "all", label: "Everyone" },
];
const MODULES: Record<string, string> = {
  employees: "Employees", projects: "Projects", tasks: "Tasks", attendance: "Attendance", requests: "Leave & Permission", documents: "Documents",
  meetings: "Meetings", reports: "Reports", users: "Users", roles: "Roles", settings: "Settings", audit: "Audit history",
};

export function RolesTab() {
  const tx = useText();
  const { can } = useAccess();
  const manage = can("roles.manage");
  const { data, error, loading } = useQuery<Role[]>("/roles");
  const [open, setOpen] = React.useState<Role | "new" | null>(null);
  const [removing, setRemoving] = React.useState<Role | null>(null);
  const columns: ListColumn<Role>[] = [
    { id: "name", header: "Role", className: "max-w-96", cell: (r) => <StackedCell primary={<span className="flex items-center gap-2 font-medium">{tx(r.name)}{r.key ? <Badge variant="outline">{tx("Default")}</Badge> : null}</span>} secondary={r.description ? tx(r.description) : ""} /> },
    { id: "users", header: "Users", cell: (r) => r.user_count },
    { id: "permissions", header: "Permissions", className: "hidden sm:table-cell", cell: (r) => Object.keys(r.permissions).length },
  ];
  return (
    <>
      {manage ? <PageTools><Button onClick={() => setOpen("new")}><Plus className="size-4" />{tx("New role")}</Button></PageTools> : null}
      <ListTable
        density="compact"
        columns={columns}
        rows={data ?? []}
        loading={loading}
        error={error}
        onRetry={refreshQueries}
        rowKey={(r) => r.id}
        rowLabel={(r) => r.name}
        onRowClick={setOpen}
        rowActions={(r) => <RowMenu label={r.name} items={[{ label: manage && r.key !== "admin" ? "Edit" : "Open", onSelect: () => setOpen(r) }, { label: "Delete", destructive: true, hidden: !manage || !!r.key, onSelect: () => setRemoving(r) }]} />}
        emptyTitle="No roles"
      />
      {open ? <RoleDialog role={open === "new" ? null : open} editable={manage && (open === "new" || open.key !== "admin")} onClose={() => setOpen(null)} /> : null}
      {removing ? <ConfirmDialog title="Delete this role?" description="A role can only be deleted while nobody has it." confirmLabel="Delete role" onConfirm={() => api.delete(`/roles/${removing.id}`)} onClose={() => setRemoving(null)} /> : null}
    </>
  );
}

function RoleDialog({ role, editable, onClose }: { role: Role | null; editable: boolean; onClose: () => void }) {
  const tx = useText();
  const { scope: myScope } = useAccess();
  const catalogue = useQuery<PermissionInfo[]>("/permissions");
  const [name, setName] = React.useState(role?.name ?? "");
  const [description, setDescription] = React.useState(role?.description ?? "");
  const [permissions, setPermissions] = React.useState<Record<string, Scope>>(role?.permissions ?? {});
  const [error, setError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);

  const set = (code: string, scope: Scope | null) =>
    setPermissions((now) => {
      const next = { ...now };
      const view = `${code.split(".")[0]}.view`;
      if (scope) {
        next[code] = scope;
        // Changing records needs seeing them; without seeing them nothing else works.
        if (!next[view] && catalogue.data?.some((p) => p.code === view)) next[view] = scope;
      } else if (code === view) {
        for (const other of Object.keys(next)) if (other.startsWith(`${code.split(".")[0]}.`)) delete next[other];
      } else delete next[code];
      return next;
    });
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return setError("Enter a name.");
    setBusy(true);
    setError(undefined);
    try {
      const body = { name: name.trim(), description: description.trim() || null, permissions };
      await (role ? api.patch(`/roles/${role.id}`, body) : api.post("/roles", body));
      onClose();
    } catch (failure) {
      setError(errorMessageOf(failure));
      setBusy(false);
    }
  };
  const groups = [...new Set((catalogue.data ?? []).map((p) => p.module))];

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <form noValidate className="grid gap-5" onSubmit={(event) => void save(event)}>
          <DialogHeader>
            <DialogTitle>{role ? tx(role.name) : tx("New role")}</DialogTitle>
            <DialogDescription>{tx(role?.key === "admin" ? "The Admin role always has full access." : "Own: only their own records. Team: also the people and projects they manage.")}</DialogDescription>
          </DialogHeader>
          {editable ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field className="gap-1.5"><FieldLabel htmlFor="role-name">{tx("Name")}</FieldLabel><Input id="role-name" value={name} onChange={(e) => setName(e.currentTarget.value)} /></Field>
              <Field className="gap-1.5"><FieldLabel htmlFor="role-description">{tx("Description")}</FieldLabel><Input id="role-description" value={description} onChange={(e) => setDescription(e.currentTarget.value)} /></Field>
            </div>
          ) : null}
          {catalogue.error ? <FieldError>{catalogue.error}</FieldError> : null}
          <div className="max-h-[45vh] overflow-y-auto rounded-xl border px-4">
            {groups.map((group) => (
              <section key={group} className="border-b py-3 last:border-0">
                <h3 className="text-sm font-medium">{tx(MODULES[group] ?? group)}</h3>
                {catalogue.data!.filter((p) => p.module === group).map((p) => {
                  const scope = permissions[p.code];
                  // Nobody can hand out access they don't have.
                  const locked = !editable || busy || !myScope(p.code);
                  return (
                    <div key={p.code} className="flex min-h-11 items-center gap-3 text-sm">
                      <Switch id={p.code} checked={!!scope} disabled={locked} onCheckedChange={(on) => set(p.code, on ? (p.scoped ? "own" : "all") : null)} />
                      <label htmlFor={p.code} className="flex-1">{tx(p.description)}</label>
                      {scope && p.scoped ? (
                        locked ? <span className="text-muted-foreground">{tx(SCOPES.find((s) => s.value === scope)!.label)}</span>
                          : <FilterSelect label="Records" allLabel={null} value={scope} options={SCOPES} onChange={(v) => set(p.code, v as Scope)} />
                      ) : null}
                    </div>
                  );
                })}
              </section>
            ))}
          </div>
          {error ? <FieldError>{tx(error)}</FieldError> : null}
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>{tx(editable ? "Cancel" : "Close")}</Button>
            {editable ? <Button type="submit" disabled={busy}>{tx("Save")}</Button> : null}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
