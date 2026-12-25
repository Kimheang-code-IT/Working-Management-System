"use client";

import * as React from "react";
import { ChevronDown, MoreHorizontal, Search } from "lucide-react";

import { DatePicker } from "@/components/shared/date-picker";
import { LogSearch, StatusDot, type SortState } from "@/components/shared/list-table";
import { PageTools } from "@/components/shared/page-header";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { errorMessageOf, useQuery, type Query } from "@/lib/api/api-client";
import { ApiHttpError } from "@/lib/api/http-client";
import { useInfiniteQuery } from "@/lib/api/infinite-query";
import type { DirectoryEntry } from "@/lib/api/types";
import { STATUS, labelOf } from "@/lib/labels";
import { useText } from "@/lib/preferences";
import { cn } from "@/lib/utils";

/** The pieces every module screen is made of: list state, filters, form and confirmation dialogs, row menus. */

export type Option = { value: string; label: string };

/** Coloured dot and translated label of any API status. */
export function Status({ value }: { value: string }) {
  const tx = useText();
  return <StatusDot tone={STATUS[value]?.tone ?? "neutral"}>{tx(labelOf(value))}</StatusDot>;
}

// ── Lists ──────────────────────────────────────────────────────────────────

const PAGE_SIZE = 50;
const idOf = (row: unknown) => (row as { id?: string | null }).id ?? undefined;

/**
 * Search, filters and sorting of one server-side list, and the props that show it in a ListTable. The table loads the
 * next records itself while it is scrolled.
 */
export function useList<T>(path: string | null, options: {
  sort?: string;
  filters?: Query;
  fixed?: Query;
  /** Must divide 200, the API's largest page. */
  pageSize?: 50 | 200;
  /** What makes a record unique, for lists whose rows have no `id`. */
  rowId?: (row: T) => string;
} = {}) {
  const [q, setQ] = React.useState("");
  const [filters, setFilters] = React.useState<Query>(options.filters ?? {});
  const [sort, setSort] = React.useState(options.sort);
  const search = useDebouncedValue(q.trim(), 250);
  const query: Query = { q: search, ...filters, ...options.fixed, sort };
  const list = useInfiniteQuery<T>(path, query, options.pageSize ?? PAGE_SIZE, options.rowId ?? idOf);

  return {
    q, filters, query, setQ, data: list.data, total: list.total,
    filtered: !!search || Object.entries(filters).some(([, value]) => !!value),
    setFilter: (key: string, value: Query[string]) => setFilters((current) => ({ ...current, [key]: value })),
    table: {
      rows: list.items, total: list.total, loading: list.loading, error: list.error, onRetry: list.retry, density: "compact" as const,
      stale: list.stale, hasMore: list.hasMore, loadingMore: list.loadingMore, onLoadMore: list.loadMore, listKey: list.listKey,
      sort: sort ? ({ id: sort.replace(/^-/, ""), direction: sort.startsWith("-") ? "desc" : "asc" } as SortState) : undefined,
      onSortChange: (next: SortState) => setSort(next.direction === "desc" ? `-${next.id}` : next.id),
    },
  };
}

/** Search box and filters of a list; on a page they sit in its header. */
export function ListToolbar({ list, placeholder, children }: { list: { q: string; setQ: (value: string) => void }; placeholder: string; children?: React.ReactNode }) {
  const tx = useText();
  return (
    <PageTools>
      <LogSearch value={list.q} onChange={list.setQ} placeholder={tx(placeholder)} />
      {children}
    </PageTools>
  );
}

/** One filter: "Status: Active". The first choice clears it. */
export function FilterSelect({ label, value, options, onChange, allLabel = "All" }: { label: string; value: unknown; options: Option[]; onChange: (value: string | undefined) => void; allLabel?: string | null }) {
  const tx = useText();
  const all = [...(allLabel === null ? [] : [{ value: "", label: allLabel }]), ...options];
  return (
    <Select value={String(value ?? "")} onValueChange={(next) => onChange((next as string) || undefined)}>
      <SelectTrigger aria-label={tx(label)}>
        <span className="text-muted-foreground">{tx(label)}</span>
        <SelectValue>{(current: string) => tx(all.find((o) => o.value === current)?.label ?? "All")}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {all.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {tx(option.label)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function DateFilter({ label, value, onChange }: { label: string; value: unknown; onChange: (value: string | undefined) => void }) {
  const tx = useText();
  return <DatePicker aria-label={tx(label)} prefix={label} placeholder="Any" value={String(value ?? "")} onChange={(next) => onChange(next || undefined)} />;
}

export type MenuItem = { label: string; onSelect: () => void; destructive?: boolean; hidden?: boolean; disabled?: boolean };

/** "…" button with a row's actions; nothing when there are none. */
export function RowMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const tx = useText();
  const shown = items.filter((item) => !item.hidden);
  if (!shown.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`${tx("Actions")}: ${label}`} />}>
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {shown.map((item) => (
          <DropdownMenuItem key={item.label} variant={item.destructive ? "destructive" : "default"} disabled={item.disabled} onClick={item.onSelect}>
            {tx(item.label)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  return (
    <span className="flex items-center gap-2">
      <span role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-20 overflow-hidden rounded-full bg-muted-foreground/20">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${value}%` }} />
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">{value}%</span>
    </span>
  );
}

// ── Choices from the API ───────────────────────────────────────────────────

const NONE: never[] = [];
export function useDirectory(): DirectoryEntry[] {
  return useQuery<DirectoryEntry[]>("/directory").data ?? NONE;
}
export const peopleOptions = (people: DirectoryEntry[]): Option[] => people.map((p) => ({ value: p.id, label: p.name }));
/** Options of a plain list such as departments; keeps `current` even when it is no longer offered. */
export function optionsFrom(rows: { id: string; name: string }[] | undefined, current?: { id: string; name: string } | null): Option[] {
  const options = (rows ?? []).map((row) => ({ value: row.id, label: row.name }));
  return current && !options.some((o) => o.value === current.id) ? [{ value: current.id, label: current.name }, ...options] : options;
}

/** Several choices with search. */
export function MultiSelect({ id, value, options, onChange, invalid }: { id?: string; value: string[]; options: Option[]; onChange: (value: string[]) => void; invalid?: boolean }) {
  const tx = useText();
  const [q, setQ] = React.useState("");
  const names = value.map((v) => options.find((o) => o.value === v)?.label).filter(Boolean);
  const shown = options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Popover onOpenChange={() => setQ("")}>
      <PopoverTrigger
        id={id}
        aria-invalid={invalid}
        className="flex min-h-9 w-full items-center justify-between gap-2 rounded-2xl bg-input/50 px-3 py-1.5 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/30 aria-invalid:ring-3 aria-invalid:ring-destructive/20"
      >
        <span className={cn("line-clamp-2", !names.length && "text-muted-foreground")}>{names.length ? names.join(", ") : tx("Choose people")}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-2 p-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" value={q} onChange={(event) => setQ(event.currentTarget.value)} placeholder={tx("Search")} aria-label={tx("Search")} />
        </div>
        <div className="max-h-56 overflow-y-auto">
          {shown.map((option) => (
            <label key={option.value} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted">
              <Checkbox checked={value.includes(option.value)} onCheckedChange={(on) => onChange(on ? [...value, option.value] : value.filter((v) => v !== option.value))} />
              {option.label}
            </label>
          ))}
          {shown.length ? null : <p className="px-2 py-3 text-center text-muted-foreground">{tx("No results")}</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ── Forms ──────────────────────────────────────────────────────────────────

export type Values = Record<string, unknown>;
export type FormField = {
  name: string;
  label: string;
  type?: "text" | "password" | "textarea" | "number" | "date" | "time" | "email" | "tel" | "url" | "select" | "multi" | "switch";
  options?: Option[];
  required?: boolean;
  hint?: string;
  placeholder?: string;
  /** Two short fields share a row. */
  half?: boolean;
  /** Shown only while this is true. */
  when?: (values: Values) => boolean;
  step?: number;
};

/** The API answers with field errors; everything else is one message under the form. */
function readErrors(error: unknown): Record<string, string> {
  const fields = error instanceof ApiHttpError && error.fields ? Object.entries(error.fields).map(([key, messages]) => [key, messages[0]]) : [];
  return fields.length ? Object.fromEntries(fields) : { "": errorMessageOf(error) };
}

export function FieldInput({ field, value, onChange, id, invalid }: { field: FormField; value: unknown; onChange: (value: unknown) => void; id: string; invalid: boolean }) {
  const tx = useText();
  const common = { id, "aria-invalid": invalid, "aria-describedby": invalid ? `${id}-error` : undefined, "aria-required": field.required };
  if (field.type === "textarea") return <Textarea {...common} rows={3} value={String(value ?? "")} placeholder={field.placeholder && tx(field.placeholder)} onChange={(event) => onChange(event.currentTarget.value)} />;
  if (field.type === "date") return <DatePicker id={id} aria-invalid={invalid} aria-describedby={common["aria-describedby"]} required={field.required} className="w-full" value={String(value ?? "")} onChange={(next) => onChange(next || null)} />;
  if (field.type === "multi") return <MultiSelect id={id} invalid={invalid} value={(value as string[]) ?? []} options={field.options ?? []} onChange={onChange} />;
  if (field.type === "select") {
    const options = [...(field.required ? [] : [{ value: "", label: "None" }]), ...(field.options ?? [])];
    return (
      <Select value={String(value ?? "")} onValueChange={(next) => onChange(next || null)}>
        <SelectTrigger {...common} className="w-full">
          <SelectValue>{(current: string) => tx(options.find((o) => o.value === current)?.label ?? "Choose")}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {tx(option.label)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  return <Input {...common} type={field.type ?? "text"} step={field.step} value={String(value ?? "")} placeholder={field.placeholder && tx(field.placeholder)} onChange={(event) => onChange(event.currentTarget.value)} />;
}

/** Create and edit dialog. Mount it only while open, so every opening starts from `initial`. */
export function FormDialog({ title, description, fields, initial = {}, submitLabel = "Save", onSubmit, onClose, children, wide }: {
  title: string;
  description?: string;
  fields: FormField[];
  initial?: Values;
  submitLabel?: string;
  /** Rejecting keeps the dialog open and shows the problem. */
  onSubmit: (values: Values) => Promise<unknown>;
  onClose: () => void;
  /** Extra content under the fields, given the current values. */
  children?: (values: Values) => React.ReactNode;
  wide?: boolean;
}) {
  const tx = useText();
  const [values, setValues] = React.useState<Values>(initial);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const baseId = React.useId();
  const shown = fields.filter((field) => !field.when || field.when(values));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const missing = shown.filter((f) => f.required && (values[f.name] === undefined || values[f.name] === null || String(values[f.name]).trim() === ""));
    if (missing.length) {
      setErrors(Object.fromEntries(missing.map((f) => [f.name, "This field is required."])));
      return document.getElementById(`${baseId}-${missing[0].name}`)?.focus();
    }
    setBusy(true);
    setErrors({});
    try {
      // An empty number is no number, not zero.
      const sent = (f: FormField) => (f.type !== "number" ? (values[f.name] ?? null) : String(values[f.name] ?? "").trim() === "" ? null : Number(values[f.name]));
      await onSubmit(Object.fromEntries(shown.map((f) => [f.name, sent(f)])));
      onClose();
    } catch (failure) {
      setErrors(readErrors(failure));
      setBusy(false);
    }
  };
  // Problems with something that isn't on the form still have to be visible.
  const general = Object.entries(errors).filter(([key]) => !shown.some((f) => f.name === key)).map(([, message]) => message);

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className={wide ? "sm:max-w-2xl" : "sm:max-w-lg"}>
        <form noValidate className="grid gap-5" onSubmit={(event) => void submit(event)}>
          <DialogHeader>
            <DialogTitle>{tx(title)}</DialogTitle>
            {description ? <DialogDescription>{tx(description)}</DialogDescription> : null}
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            {shown.map((field) => {
              const id = `${baseId}-${field.name}`;
              const error = errors[field.name];
              const set = (value: unknown) => {
                setValues((current) => ({ ...current, [field.name]: value }));
                setErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== field.name)));
              };
              return field.type === "switch" ? (
                <Field key={field.name} orientation="horizontal" className="sm:col-span-2">
                  <Switch id={id} checked={!!values[field.name]} onCheckedChange={set} />
                  <FieldLabel htmlFor={id}>{tx(field.label)}</FieldLabel>
                </Field>
              ) : (
                <Field key={field.name} data-invalid={!!error} className={cn("gap-1.5", !field.half && "sm:col-span-2")}>
                  <FieldLabel htmlFor={id}>
                    {tx(field.label)}
                    {field.required ? <span aria-hidden className="-ml-1 text-muted-foreground">*</span> : null}
                  </FieldLabel>
                  <FieldInput field={field} id={id} value={values[field.name]} onChange={set} invalid={!!error} />
                  {error ? <FieldError id={`${id}-error`}>{tx(error)}</FieldError> : field.hint ? <FieldDescription className="text-xs">{tx(field.hint)}</FieldDescription> : null}
                </Field>
              );
            })}
          </div>
          {children?.(values)}
          {general.map((message) => (
            <FieldError key={message}>{tx(message)}</FieldError>
          ))}
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
              {tx("Cancel")}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Spinner className="size-4" /> : null}
              {tx(submitLabel)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Asks before something that can't be taken back, or that needs a reason. */
export function ConfirmDialog({ title, description, confirmLabel, destructive = true, reason, onConfirm, onClose }: {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  /** Adds a reason box. */
  reason?: "required" | "optional";
  onConfirm: (reason: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const tx = useText();
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);
  const id = React.useId();

  const confirm = async () => {
    if (reason === "required" && !text.trim()) return setError("Enter a reason.");
    setBusy(true);
    setError(undefined);
    try {
      await onConfirm(text.trim());
      onClose();
    } catch (failure) {
      setError(errorMessageOf(failure));
      setBusy(false);
    }
  };

  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{tx(title)}</AlertDialogTitle>
          <AlertDialogDescription>{tx(description)}</AlertDialogDescription>
        </AlertDialogHeader>
        {reason ? (
          <Field className="gap-1.5">
            <FieldLabel htmlFor={id}>{tx(reason === "required" ? "Reason" : "Note (optional)")}</FieldLabel>
            <Textarea id={id} value={text} onChange={(event) => setText(event.currentTarget.value)} aria-invalid={!!error} />
          </Field>
        ) : null}
        {error ? <FieldError>{tx(error)}</FieldError> : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{tx("Cancel")}</AlertDialogCancel>
          <Button variant={destructive ? "destructive" : "default"} disabled={busy} onClick={() => void confirm()}>
            {busy ? <Spinner className="size-4" /> : null}
            {tx(confirmLabel)}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Label and value pairs on detail pages. */
export function Details({ items }: { items: [label: string, value: React.ReactNode][] }) {
  const tx = useText();
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{tx(label)}</dt>
          <dd className="mt-0.5 break-words">{value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
