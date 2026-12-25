import type { Access, DocumentItem, DocumentLink, DocumentUsage, DriveItem, FolderItem, Grant, GrantSubject, LinkTarget } from "@/lib/api/types";
import { DOCUMENT_EXTENSIONS, UPLOAD_LIMITS } from "@/lib/config/env";
import { fileExtension, fileTypeBucket } from "@/lib/formatters";
import { db, newId, type DocumentRow, type FolderRow } from "@/lib/mock/db";
import { deleteFile, getFile, putFile } from "@/lib/mock/files";
import { audit, conflict, fail, find, forbidden, invalid, matches, need, nameRef, notify, oneOf, paginate, sorted, text, userRef, type Args, type Ctx } from "@/lib/mock/core";
import { meetings, projects, tasks } from "@/lib/mock/work";
import { requests } from "@/lib/mock/time";

/** Folders, documents, sharing and links. Everything is private until its owner shares it. */

type Row = FolderRow | DocumentRow;
const isFile = (row: Row): row is DocumentRow => "mime_type" in row;
const all = (): Row[] => [...db().folders, ...db().documents];
const folderById = (id: string | null) => (id ? db().folders.find((f) => f.id === id) : undefined);

/** The item and the folders above it, nearest first. */
function chain(row: Row): Row[] {
  const result: Row[] = [row];
  for (let up = folderById(row.parent_id); up && !result.includes(up); up = folderById(up.parent_id)) result.push(up);
  return result;
}

function reaches(ctx: Ctx, type: GrantSubject, id: string): boolean {
  if (type === "workspace") return true;
  if (type === "user") return id === ctx.user.id;
  if (!ctx.employee) return false;
  if (type === "department") return ctx.employee.department_id === id;
  const project = db().projects.find((p) => p.id === id);
  return !!project && (project.manager_id === ctx.employee.id || project.member_ids.includes(ctx.employee.id));
}

/** Sharing a folder shares everything inside it. */
function accessTo(ctx: Ctx, row: Row): Access | null {
  if (row.owner_id === ctx.user.id || ctx.permissions["documents.manage"]) return "owner";
  const path = chain(row);
  if (path.some((x) => x.owner_id === ctx.user.id)) return "edit";
  const grants = db().grants.filter((g) => path.some((x) => x.id === g.item_id) && reaches(ctx, g.subject_type, g.subject_id));
  return grants.some((g) => g.access === "edit") ? "edit" : grants.length ? "view" : null;
}
const inTrash = (row: Row) => chain(row).some((x) => x.trashed_at);

function out(ctx: Ctx, row: Row): DriveItem {
  const shared = {
    id: row.id, name: row.name, parent_id: row.parent_id, owner: userRef(row.owner_id), access: accessTo(ctx, row) ?? "view", shared: db().grants.some((g) => g.item_id === row.id),
    created_at: row.created_at, updated_at: row.updated_at, trashed_at: row.trashed_at,
  };
  return isFile(row) ? { ...shared, kind: "file", mime_type: row.mime_type, size_bytes: row.size_bytes } : { ...shared, kind: "folder" };
}

/** The row, if this person may use it that way. Items they can't see "don't exist". */
function open(ctx: Ctx, id: unknown, level: Access = "view", allowTrash = false): Row {
  need(ctx, "documents.view");
  const row = find(all(), id, "Item");
  const access = accessTo(ctx, row);
  if (!access || (inTrash(row) && !allowTrash)) return fail(404, "not_found", "Item was not found.");
  if (inTrash(row) && access !== "owner") return fail(404, "not_found", "Item was not found.");
  if (level === "owner" && access !== "owner") return forbidden("Only the owner can do that.");
  if (level === "edit" && access === "view") return forbidden("You can view this item but not change it.");
  return row;
}

function cleanName(value: unknown): string {
  const name = text({ name: value }, "name", "Name", 150);
   
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(name) || name === "." || name === "..") invalid("name", 'A name can\'t contain \\ / : * ? " < > |');
  return name;
}
function freeName(name: string, parent_id: string | null, owner_id: string, except?: string): string {
  const taken = new Set(all().filter((x) => x.id !== except && x.parent_id === parent_id && (parent_id || x.owner_id === owner_id) && !x.trashed_at).map((x) => x.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  const ext = fileExtension(name);
  const base = ext ? name.slice(0, -ext.length - 1) : name;
  for (let n = 2; ; n++) {
    const next = `${base} (${n})${ext ? `.${ext}` : ""}`;
    if (!taken.has(next.toLowerCase())) return next;
  }
}
/** A folder this person may put things in; null is their own top level. */
function target(ctx: Ctx, id: unknown): string | null {
  if (!id) return null;
  const row = open(ctx, id, "edit");
  return isFile(row) ? invalid("parent_id", "Choose a folder.") : row.id;
}

/** First bytes of the formats that have a signature; a renamed file is refused. */
const SIGNATURES: Record<string, number[][]> = {
  pdf: [[0x25, 0x50, 0x44, 0x46]], png: [[0x89, 0x50, 0x4e, 0x47]], jpg: [[0xff, 0xd8, 0xff]], jpeg: [[0xff, 0xd8, 0xff]], gif: [[0x47, 0x49, 0x46, 0x38]], webp: [[0x52, 0x49, 0x46, 0x46]],
  xlsx: [[0x50, 0x4b]], docx: [[0x50, 0x4b]], pptx: [[0x50, 0x4b]], xls: [[0xd0, 0xcf]], doc: [[0xd0, 0xcf]], ppt: [[0xd0, 0xcf]],
};
const MIME: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", csv: "text/csv", txt: "text/plain", md: "text/plain", mp4: "video/mp4", mp3: "audio/mpeg",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xls: "application/vnd.ms-excel", doc: "application/msword", ppt: "application/vnd.ms-powerpoint",
};

export async function checkUpload(form: unknown): Promise<{ file: File; parent_id: string | null }> {
  const file = form instanceof FormData ? form.get("file") : null;
  if (!(form instanceof FormData) || !(file instanceof File)) return invalid("file", "Choose a file.");
  const ext = fileExtension(file.name);
  if (!DOCUMENT_EXTENSIONS.includes(ext)) invalid("file", "This type of file can't be uploaded.");
  if (!file.size) invalid("file", "This file is empty.");
  if (file.size > UPLOAD_LIMITS.maxFileBytes) fail(413, "too_large", "This file is larger than 20 MB.", { file: ["This file is larger than 20 MB."] });
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (SIGNATURES[ext] && !SIGNATURES[ext].some((bytes) => bytes.every((b, i) => head[i] === b))) invalid("file", "The contents don't match the file type.");
  return { file, parent_id: (form.get("parent_id") as string | null) || null };
}

export const storeUpload = async (id: string, file: File) => putFile(id, new Blob([file], { type: MIME[fileExtension(file.name)] ?? "application/octet-stream" }));

export async function content(ctx: Ctx, id: string): Promise<Blob> {
  const row = open(ctx, id, "view", true);
  if (!isFile(row)) return invalid("id", "A folder can't be downloaded.");
  if (row.sample) {
    const response = await fetch(row.sample);
    if (response.ok) return new Blob([await response.arrayBuffer()], { type: row.mime_type });
  }
  return (await getFile(row.id)) ?? fail(404, "file_missing", "The contents of this file are no longer in this browser.");
}

function descendants(folder_id: string): Row[] {
  return all().filter((x) => x.parent_id === folder_id).flatMap((x) => (isFile(x) ? [x] : [x, ...descendants(x.id)]));
}

export const drive = {
  /** One list for My documents, Shared with me and Trash. Searching looks through every folder of the view. */
  browse({ ctx, query }: Args) {
    need(ctx, "documents.view");
    const view = oneOf(["mine", "shared", "trash", "all"] as const, query.view ?? "mine", "view");
    const parent = query.parent_id ? open(ctx, query.parent_id) : null;
    const searching = !!query.q || !!query.type;
    const mine = (x: Row) => x.owner_id === ctx.user.id;
    const rows = all().filter((x) => {
      if (view === "trash") return !!x.trashed_at && (mine(x) || !!ctx.permissions["documents.manage"]) && matches(query.q, x.name);
      if (inTrash(x)) return false;
      if (parent) return !!accessTo(ctx, x) && matches(query.q, x.name) && (searching ? chain(x).slice(1).includes(parent) : x.parent_id === parent.id);
      if (view === "all") return !!accessTo(ctx, x) && matches(query.q, x.name);
      const up = folderById(x.parent_id);
      if (view === "mine") return matches(query.q, x.name) && mine(x) && (searching || !up || !accessTo(ctx, up));
      return !mine(x) && !!accessTo(ctx, x) && matches(query.q, x.name) && (searching || !up || mine(up) || !accessTo(ctx, up));
    });
    const items = rows.map((x) => out(ctx, x)).filter((x) => !query.type || (x.kind === "folder" ? query.type === "folder" : fileTypeBucket(x.name) === query.type));
    // Folders stay above files whatever the order.
    const rowsInOrder = sorted(items, query, "name");
    const ordered = [...rowsInOrder.filter((x) => x.kind === "folder"), ...rowsInOrder.filter((x) => x.kind === "file")];
    return paginate(ordered, { page: query.page, page_size: query.page_size });
  },
  /** Folders a person can move things into. */
  folders({ ctx }: Args): FolderItem[] {
    need(ctx, "documents.view");
    return db().folders.filter((f) => !inTrash(f) && ["owner", "edit"].includes(accessTo(ctx, f) ?? "")).map((f) => out(ctx, f) as FolderItem).sort((a, b) => a.name.localeCompare(b.name));
  },
  get({ ctx, id }: Args) {
    const row = open(ctx, id, "view", true);
    // Only the part of the path this person can open.
    const path = chain(row).slice(1).filter((x) => accessTo(ctx, x)).reverse().map(({ id, name }) => ({ id, name }));
    return { ...out(ctx, row), path };
  },
  createFolder({ ctx, body }: Args) {
    need(ctx, "documents.create");
    const parent_id = target(ctx, body.parent_id);
    const row: FolderRow = { id: newId(), name: freeName(cleanName(body.name), parent_id, ctx.user.id), parent_id, owner_id: ctx.user.id, created_at: ctx.now, updated_at: ctx.now, trashed_at: null };
    db().folders.push(row);
    audit(ctx, "create", "folder", row.id, row.name);
    return out(ctx, row);
  },
  addDocument(ctx: Ctx, id: string, file: File, parent: string | null) {
    need(ctx, "documents.create");
    const parent_id = target(ctx, parent);
    const row: DocumentRow = {
      id, name: freeName(cleanName(file.name), parent_id, ctx.user.id), parent_id, owner_id: ctx.user.id, created_at: ctx.now, updated_at: ctx.now, trashed_at: null,
      mime_type: MIME[fileExtension(file.name)] ?? "application/octet-stream", size_bytes: file.size, sample: null,
    };
    db().documents.push(row);
    audit(ctx, "upload", "document", row.id, row.name);
    return out(ctx, row) as DocumentItem;
  },
  /** Rename and move. */
  update({ ctx, id, body }: Args) {
    const row = open(ctx, id, "edit");
    if ("name" in body) {
      const name = cleanName(body.name);
      if (isFile(row) && fileExtension(name) !== fileExtension(row.name)) invalid("name", `Keep the .${fileExtension(row.name)} ending.`);
      row.name = freeName(name, row.parent_id, row.owner_id, row.id);
    }
    if ("parent_id" in body && body.parent_id !== row.parent_id) {
      if (accessTo(ctx, row) !== "owner") forbidden("Only the owner can move this item.");
      const parent_id = target(ctx, body.parent_id);
      const parent = folderById(parent_id);
      if (parent && chain(parent).includes(row)) conflict("A folder can't be moved into itself.");
      row.name = freeName(row.name, parent_id, row.owner_id, row.id);
      row.parent_id = parent_id;
    }
    row.updated_at = ctx.now;
    audit(ctx, "update", isFile(row) ? "document" : "folder", row.id, row.name);
    return out(ctx, row);
  },
  trash({ ctx, id }: Args) {
    const row = open(ctx, id, "owner");
    row.trashed_at = ctx.now;
    audit(ctx, "trash", isFile(row) ? "document" : "folder", row.id, row.name);
  },
  restore({ ctx, id }: Args) {
    const row = open(ctx, id, "owner", true);
    if (!row.trashed_at) conflict("This item isn't in the trash.");
    const parent = folderById(row.parent_id);
    // Its folder may be gone; then it comes back at the top level.
    if (row.parent_id && (!parent || inTrash(parent))) row.parent_id = null;
    row.trashed_at = null;
    row.name = freeName(row.name, row.parent_id, row.owner_id, row.id);
    audit(ctx, "restore", isFile(row) ? "document" : "folder", row.id, row.name);
    return out(ctx, row);
  },
  /** Returns the files whose contents can go once this has been saved. */
  remove({ ctx, id }: Args): string[] {
    need(ctx, "documents.delete");
    const row = open(ctx, id, "owner", true);
    if (!row.trashed_at) conflict("Move the item to the trash first.");
    const gone = [row, ...(isFile(row) ? [] : descendants(row.id))];
    if (gone.some((x) => x.owner_id !== ctx.user.id) && !ctx.permissions["documents.manage"]) conflict("This folder contains files of other people. Ask them to move their files first.");
    const linked = gone.find((x) => db().links.some((l) => l.document_id === x.id));
    if (linked) conflict(`"${linked.name}" is attached to other records. Remove those attachments first.`);
    const ids = new Set(gone.map((x) => x.id));
    db().folders = db().folders.filter((f) => !ids.has(f.id));
    db().documents = db().documents.filter((d) => !ids.has(d.id));
    db().grants = db().grants.filter((g) => !ids.has(g.item_id));
    audit(ctx, "delete", isFile(row) ? "document" : "folder", row.id, row.name);
    return gone.filter(isFile).map((x) => x.id);
  },

  grants({ ctx, id }: Args): Grant[] {
    open(ctx, id, "owner");
    return db().grants.filter((g) => g.item_id === id).map((g) => ({ id: g.id, subject_type: g.subject_type, access: g.access, subject: subjectRef(g.subject_type, g.subject_id) }));
  },
  share({ ctx, id, body }: Args): Grant[] {
    need(ctx, "documents.share");
    const row = open(ctx, id, "owner");
    const wanted = Array.isArray(body.grants) ? (body.grants as { subject_type: unknown; subject_id: unknown; access: unknown }[]) : [];
    const before = db().grants.filter((g) => g.item_id === id);
    const next = wanted.map((g) => grantRow(ctx, row, g));
    if (new Set(next.map((g) => `${g.subject_type}:${g.subject_id}`)).size !== next.length) invalid("grants", "Someone is on the list twice.");
    db().grants = [...db().grants.filter((g) => g.item_id !== id), ...next];
    audit(ctx, "share", isFile(row) ? "document" : "folder", row.id, row.name);
    tellShared(ctx, row, next.filter((g) => !before.some((b) => b.subject_type === g.subject_type && b.subject_id === g.subject_id)));
    return drive.grants({ ctx, id, body: {}, query: {} });
  },
  /** Where a document is attached. Records the person can't open are left out. */
  usage({ ctx, id }: Args): DocumentUsage[] {
    open(ctx, id, "view", true);
    return db().links.filter((l) => l.document_id === id).flatMap((l) => {
      const label = targetLabel(ctx, l.target_type, l.target_id);
      return label ? [{ id: l.id, target_type: l.target_type, target_id: l.target_id, label }] : [];
    });
  },

  links({ ctx, query }: Args): DocumentLink[] {
    need(ctx, "documents.view");
    const type = oneOf(["project", "task", "meeting", "request"] as const, query.target_type, "target_type");
    if (!targetLabel(ctx, type, String(query.target_id))) fail(404, "not_found", "Record was not found.");
    return db().links.filter((l) => l.target_type === type && l.target_id === query.target_id).map((l) => {
      const row = db().documents.find((d) => d.id === l.document_id);
      const visible = row && accessTo(ctx, row) && !inTrash(row);
      return { id: l.id, document: visible ? (out(ctx, row) as DocumentItem) : null, can_remove: l.created_by === ctx.user.id || targetEditable(ctx, type, l.target_id) };
    });
  },
  /** Attaching never gives anyone access, unless the owner asks for that as well. */
  link({ ctx, body }: Args): void {
    const type = oneOf(["project", "task", "meeting", "request"] as const, body.target_type, "target_type");
    const target_id = String(body.target_id ?? "");
    if (!targetLabel(ctx, type, target_id)) fail(404, "not_found", "Record was not found.");
    const row = open(ctx, body.document_id);
    if (!isFile(row)) return invalid("document_id", "Choose a file, not a folder.");
    if (db().links.some((l) => l.document_id === row.id && l.target_type === type && l.target_id === target_id)) conflict("This document is already attached.");
    db().links.push({ id: newId(), document_id: row.id, target_type: type, target_id, created_by: ctx.user.id });
    audit(ctx, "attach", type, target_id, row.name);
    if (body.give_access !== true) return;
    need(ctx, "documents.share");
    if (accessTo(ctx, row) !== "owner") forbidden("Only the owner can give others access.");
    const added = audience(type, target_id).filter((g) => g.subject_id !== row.owner_id && !db().grants.some((x) => x.item_id === row.id && x.subject_type === g.subject_type && x.subject_id === g.subject_id))
      .map((g) => ({ id: newId(), item_id: row.id, access: "view" as const, ...g }));
    db().grants.push(...added);
    if (added.length) audit(ctx, "share", "document", row.id, row.name);
    tellShared(ctx, row, added);
  },
  unlink({ ctx, id }: Args): void {
    need(ctx, "documents.view");
    const link = find(db().links, id, "Attachment");
    if (!targetLabel(ctx, link.target_type, link.target_id)) fail(404, "not_found", "Attachment was not found.");
    if (link.created_by !== ctx.user.id && !targetEditable(ctx, link.target_type, link.target_id)) forbidden();
    db().links = db().links.filter((l) => l.id !== id);
    audit(ctx, "detach", link.target_type, link.target_id, db().documents.find((d) => d.id === link.document_id)?.name ?? "Document");
  },
};

const emptyArgs = (ctx: Ctx, id: string): Args => ({ ctx, id, query: {}, body: {} });

function lookup(ctx: Ctx, type: LinkTarget, id: string): { label: string; editable: boolean } | null {
  try {
    if (type === "project") {
      const p = projects.get(emptyArgs(ctx, id));
      return { label: p.name, editable: p.can_edit };
    }
    if (type === "task") {
      const t = tasks.get(emptyArgs(ctx, id));
      return { label: `${t.code} ${t.title}`, editable: t.can_edit };
    }
    if (type === "meeting") {
      const m = meetings.get(emptyArgs(ctx, id));
      return { label: m.title, editable: m.can_edit };
    }
    const r = requests.get(emptyArgs(ctx, id));
    return { label: `${r.employee.name}, ${r.start_date}`, editable: r.can_cancel };
  } catch {
    return null; // not visible to this person, or its module is off
  }
}
const targetLabel = (ctx: Ctx, type: LinkTarget, id: string) => lookup(ctx, type, id)?.label;
const targetEditable = (ctx: Ctx, type: LinkTarget, id: string) => !!lookup(ctx, type, id)?.editable;

/** Who works with a record: the people "also give access" reaches. */
function audience(type: LinkTarget, id: string): { subject_type: GrantSubject; subject_id: string }[] {
  const users = (ids: (string | null | undefined)[]) =>
    [...new Set(ids.map((e) => db().employees.find((x) => x.id === e)?.user_id).filter((u): u is string => !!u))].map((subject_id) => ({ subject_type: "user" as const, subject_id }));
  if (type === "project") return [{ subject_type: "project", subject_id: id }];
  if (type === "task") return [{ subject_type: "project", subject_id: find(db().tasks, id, "Task").project_id }];
  if (type === "meeting") {
    const m = find(db().meetings, id, "Meeting");
    return users([m.organizer_id, ...m.participant_ids]);
  }
  const r = find(db().requests, id, "Request");
  return users([r.employee_id, r.approver_id]);
}

function subjectRef(type: GrantSubject, id: string) {
  if (type === "workspace") return { id: "workspace", name: "Everyone in the workspace" };
  if (type === "user") return userRef(id);
  return nameRef(type === "department" ? db().departments : db().projects, id) ?? { id, name: "Removed" };
}
function grantRow(ctx: Ctx, row: Row, g: { subject_type: unknown; subject_id: unknown; access: unknown }) {
  const subject_type = oneOf(["user", "department", "project", "workspace"] as const, g.subject_type, "grants");
  const access = oneOf(["view", "edit"] as const, g.access, "grants");
  let subject_id = "workspace";
  if (subject_type === "user") subject_id = find(db().users, g.subject_id, "User").id;
  if (subject_type === "department") subject_id = find(db().departments, g.subject_id, "Department").id;
  if (subject_type === "project") subject_id = projects.get(emptyArgs(ctx, String(g.subject_id))).id;
  if (subject_type === "user" && subject_id === row.owner_id) invalid("grants", "The owner already has access.");
  return { id: newId(), item_id: row.id, subject_type, subject_id, access };
}
function tellShared(ctx: Ctx, row: Row, grants: { subject_type: GrantSubject; subject_id: string }[]): void {
  const link = isFile(row) ? `/documents/${row.id}` : `/documents?view=shared&folder=${row.id}`;
  for (const user of db().users) {
    const person: Ctx = { ...ctx, user, employee: db().employees.find((e) => e.user_id === user.id) ?? null };
    // Sharing with the whole workspace doesn't notify everyone.
    if (user.id !== ctx.user.id && grants.some((g) => g.subject_type !== "workspace" && reaches(person, g.subject_type, g.subject_id))) {
      notify(user.id, "document_shared", `share:${row.id}`, `${ctx.user.name} shared a ${isFile(row) ? "file" : "folder"}`, row.name, link);
    }
  }
}

/** For the documents report: everything this person can open. */
export const visibleDocuments = (ctx: Ctx): DocumentItem[] => {
  need(ctx, "documents.view");
  return db().documents.filter((d) => accessTo(ctx, d) && !inTrash(d)).map((d) => out(ctx, d) as DocumentItem);
};
export { deleteFile };
