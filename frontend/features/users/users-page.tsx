"use client";

import * as React from "react";
import { Copy, Plus } from "lucide-react";

import { AppPageLayout } from "@/components/shared/app-page-layout";
import { ConfirmDialog, FilterSelect, FormDialog, ListToolbar, RowMenu, optionsFrom, peopleOptions, useDirectory, useList } from "@/components/shared/kit";
import { ListTable, StackedCell, StatusDot, type ListColumn } from "@/components/shared/list-table";
import { PageHeader, PageTabs } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RolesTab } from "@/features/users/roles-tab";
import { api, useQuery } from "@/lib/api/api-client";
import type { CreatedUser, Role, UserAccount } from "@/lib/api/types";
import { formatRelative } from "@/lib/formatters";
import { useText } from "@/lib/preferences";
import { showProblem } from "@/lib/problem";
import { useAccess } from "@/lib/session";

export function UsersPage() {
  const tx = useText();
  const { can } = useAccess();
  return (
    <AppPageLayout scroll="fill">
      <div className="flex flex-col">
        <PageHeader title="Users & Roles" />
        <Tabs defaultValue="users" className="min-h-0 flex-1">
          <PageTabs>
            <TabsList>
              <TabsTrigger value="users">{tx("Users")}</TabsTrigger>
              {can("roles.view") ? <TabsTrigger value="roles">{tx("Roles")}</TabsTrigger> : null}
            </TabsList>
          </PageTabs>
          <TabsContent value="users" className="flex min-h-0 flex-col"><UsersTab /></TabsContent>
          {can("roles.view") ? <TabsContent value="roles" className="flex min-h-0 flex-col"><RolesTab /></TabsContent> : null}
        </Tabs>
      </div>
    </AppPageLayout>
  );
}

type Dialog = { type: "create" } | { type: "edit" | "toggle" | "reset"; user: UserAccount } | { type: "password"; name: string; password: string };

function UsersTab() {
  const tx = useText();
  const { can, userId } = useAccess();
  const manage = can("users.manage");
  const list = useList<UserAccount>("/users", { sort: "name" });
  const roles = useQuery<Role[]>("/roles");
  const [dialog, setDialog] = React.useState<Dialog | null>(null);
  const close = () => setDialog(null);
  // Showing the password replaces the dialog that asked for it, so its own "close" must not remove it.
  const closeUnlessPassword = () => setDialog((now) => (now?.type === "password" ? now : null));

  const columns: ListColumn<UserAccount>[] = [
    { id: "name", header: "Name", sortable: true, className: "max-w-64", cell: (u) => <StackedCell primary={<span className="font-medium">{u.name}</span>} secondary={u.email} /> },
    { id: "roles", header: "Roles", cell: (u) => <span className="flex flex-wrap gap-1">{u.roles.map((r) => <Badge key={r.id} variant="secondary">{tx(r.name)}</Badge>)}</span> },
    { id: "employee", header: "Employee", sortable: true, className: "hidden lg:table-cell", cell: (u) => u.employee?.name ?? "—" },
    { id: "last_login_at", header: "Last sign-in", sortable: true, className: "hidden md:table-cell", cell: (u) => (u.last_login_at ? formatRelative(u.last_login_at, tx) : tx("Never")) },
    { id: "status", header: "Status", className: "hidden sm:table-cell", cell: (u) => <StatusDot tone={!u.is_active ? "neutral" : u.must_change_password ? "warning" : "success"}>{tx(!u.is_active ? "Inactive" : u.must_change_password ? "Temporary password" : "Active")}</StatusDot> },
  ];

  return (
    <>
      <ListToolbar list={list} placeholder="Search users">
        <FilterSelect label="Role" value={list.filters.role_id} options={optionsFrom(roles.data)} onChange={(v) => list.setFilter("role_id", v)} />
        <FilterSelect label="Status" value={list.filters.status} options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }]} onChange={(v) => list.setFilter("status", v)} />
        {manage ? <Button onClick={() => setDialog({ type: "create" })}><Plus className="size-4" />{tx("New user")}</Button> : null}
      </ListToolbar>
      <ListTable
        {...list.table}
        columns={columns}
        rowKey={(u) => u.id}
        rowLabel={(u) => u.name}
        rowActions={manage ? (user) => (
          <RowMenu
            label={user.name}
            items={[
              { label: "Edit", onSelect: () => setDialog({ type: "edit", user }) },
              { label: "Reset password", hidden: user.id === userId || !user.is_active, onSelect: () => setDialog({ type: "reset", user }) },
              { label: user.is_active ? "Deactivate" : "Activate", destructive: user.is_active, hidden: user.id === userId, onSelect: () => setDialog({ type: "toggle", user }) },
            ]}
          />
        ) : undefined}
        emptyTitle="No users found"
        emptyDescription="Try another search or filter."
      />
      {dialog?.type === "create" && (roles.data || roles.error) ? <CreateUser roles={roles.data ?? []} onClose={closeUnlessPassword} onCreated={(u) => setDialog({ type: "password", name: u.name, password: u.temporary_password })} /> : null}
      {dialog?.type === "edit" ? (
        <FormDialog
          title="Edit user"
          description={dialog.user.email}
          fields={[
            { name: "name", label: "Name", required: true },
            // Nobody changes their own access.
            ...(dialog.user.id === userId ? [] : [{ name: "role_ids", label: "Roles", type: "multi" as const, options: optionsFrom(roles.data) }]),
          ]}
          initial={{ name: dialog.user.name, role_ids: dialog.user.roles.map((r) => r.id) }}
          onSubmit={(values) => api.patch(`/users/${dialog.user.id}`, values)}
          onClose={close}
        />
      ) : null}
      {dialog?.type === "reset" ? (
        <ConfirmDialog
          title="Reset this password?"
          description="The person is signed out everywhere and needs the temporary password you get next."
          confirmLabel="Reset password"
          onConfirm={async () => {
            const { temporary_password } = await api.post<{ temporary_password: string }>(`/users/${dialog.user.id}/reset-password`);
            setDialog({ type: "password", name: dialog.user.name, password: temporary_password });
          }}
          onClose={closeUnlessPassword}
        />
      ) : null}
      {dialog?.type === "toggle" ? (
        <ConfirmDialog
          title={dialog.user.is_active ? "Deactivate this user?" : "Activate this user?"}
          description={dialog.user.is_active ? "They are signed out and can't sign in. Their records stay." : "They can sign in again with their password."}
          confirmLabel={dialog.user.is_active ? "Deactivate" : "Activate"}
          destructive={dialog.user.is_active}
          onConfirm={() => api.patch(`/users/${dialog.user.id}`, { is_active: !dialog.user.is_active })}
          onClose={close}
        />
      ) : null}
      {dialog?.type === "password" ? <PasswordDialog name={dialog.name} password={dialog.password} onClose={close} /> : null}
    </>
  );
}

function CreateUser({ roles, onCreated, onClose }: { roles: Role[]; onCreated: (user: CreatedUser) => void; onClose: () => void }) {
  const people = useDirectory().filter((p) => !p.user_id);
  return (
    <FormDialog
      title="New user"
      description="You get a temporary password to pass on. They choose their own when they first sign in."
      fields={[
        { name: "name", label: "Name", required: true },
        { name: "email", label: "Email", type: "email", required: true },
        { name: "role_ids", label: "Roles", type: "multi", options: optionsFrom(roles) },
        { name: "employee_id", label: "Employee", type: "select", options: peopleOptions(people), hint: "Needed for tasks, attendance and requests." },
      ]}
      initial={{ role_ids: roles.filter((r) => r.key === "employee").map((r) => r.id) }}
      submitLabel="Create user"
      onSubmit={async (values) => onCreated(await api.post<CreatedUser>("/users", values))}
      onClose={onClose}
    />
  );
}

/** Shown once; it isn't stored anywhere in readable form. */
function PasswordDialog({ name, password, onClose }: { name: string; password: string; onClose: () => void }) {
  const tx = useText();
  const [copied, setCopied] = React.useState(false);
  const copy = () => navigator.clipboard.writeText(password).then(() => setCopied(true), () => showProblem("Copying didn't work. Select the password and copy it."));
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tx("Temporary password")}: {name}</DialogTitle>
          <DialogDescription>{tx("Pass it on in person or by phone. You can't see it again after closing this window.")}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 rounded-xl bg-muted p-3">
          <code className="flex-1 text-base select-all">{password}</code>
          <Button size="sm" variant="outline" onClick={() => void copy()}><Copy className="size-4" />{tx(copied ? "Copied" : "Copy")}</Button>
        </div>
        <DialogFooter><Button onClick={onClose}>{tx("Done")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
