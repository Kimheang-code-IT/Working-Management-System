"use client";

import * as React from "react";
import { Plus, Send } from "lucide-react";

import { SectionError, SectionSkeleton, SettingGroup, SettingRow, UnsupportedNote } from "@/components/settings/shared";
import { ConfirmDialog, FilterSelect, FormDialog, ListToolbar, RowMenu, Status, useList, type FormField, type Values } from "@/components/shared/kit";
import { ListTable, StackedCell, type ListColumn } from "@/components/shared/list-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, errorMessageOf, refreshQueries, useAction, useQuery } from "@/lib/api/api-client";
import type { TelegramConfiguration, TelegramDelivery, TelegramDestination, TelegramEvents, TelegramTemplate, TelegramTestResult } from "@/lib/api/types";
import { RUNTIME } from "@/lib/config/runtime";
import { formatDateTime } from "@/lib/formatters";
import { TELEGRAM_GROUP, optionsOf, telegramEventLabel } from "@/lib/labels";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

/** Settings > Telegram Integration. Each tab has its own permission. */
export function TelegramSection() {
  const tx = useText();
  const { can } = useAccess();
  const tabs = [
    { id: "configuration", label: "Configuration", permission: "telegram.manage", content: <Configuration /> },
    { id: "events", label: "Notification events", permission: "telegram.events", content: <Events /> },
    { id: "templates", label: "Message templates", permission: "telegram.events", content: <Templates /> },
    { id: "logs", label: "Delivery logs", permission: "telegram.logs", content: <Deliveries />, fill: true },
  ].filter((tab) => can(tab.permission));
  return (
    <>
      {RUNTIME.mode === "mock" ? <UnsupportedNote>{tx("Sample data: no message is really sent.")}</UnsupportedNote> : null}
      <Tabs defaultValue={tabs[0]?.id} className="min-h-0 flex-1 gap-4">
        <div className="no-scrollbar max-w-full shrink-0 overflow-x-auto">
          <TabsList>{tabs.map((tab) => <TabsTrigger key={tab.id} value={tab.id}>{tx(tab.label)}</TabsTrigger>)}</TabsList>
        </div>
        {tabs.map((tab) => (
          <TabsContent key={tab.id} value={tab.id} className={tab.fill ? "flex min-h-0 flex-col" : "min-h-0 overflow-y-auto"}>{tab.content}</TabsContent>
        ))}
      </Tabs>
    </>
  );
}

// ── Configuration ───────────────────────────────────────────────────────────

const LANGUAGES = [{ value: "en", label: "English" }, { value: "km", label: "ភាសាខ្មែរ" }, { value: "both", label: "English and Khmer" }];
const DESTINATION: FormField[] = [
  { name: "name", label: "Name", required: true },
  { name: "chat_id", label: "Chat ID", required: true, placeholder: "-1001234567890", hint: "Add the bot to the group first. Groups have a number that starts with -, channels can also use @name." },
  { name: "topic_id", label: "Topic ID", type: "number", hint: "Only for one topic of a group with topics." },
];
const destinationBody = (values: Values, is_default: boolean) => ({ name: values.name, chat_id: values.chat_id, topic_id: values.topic_id, is_default });

function Configuration() {
  const tx = useText();
  const { run, pending } = useAction();
  const { data, error } = useQuery<TelegramConfiguration>("/telegram");
  const [dialog, setDialog] = React.useState<"token" | "forget" | "new" | null>(null);
  const [editing, setEditing] = React.useState<TelegramDestination | null>(null);
  const [removing, setRemoving] = React.useState<TelegramDestination | null>(null);
  const [result, setResult] = React.useState<string[]>([]);
  if (error) return <SectionError message={error} onRetry={refreshQueries} />;
  if (!data) return <SectionSkeleton />;
  const change = (patch: object) => void run(() => api.patch("/telegram", patch));
  // The answer stays on the page: it is what somebody setting this up is waiting for.
  const attempt = (action: () => Promise<string[]>) =>
    void run(async () => {
      setResult([]);
      setResult(await action().catch((problem) => [`${tx("Failed")}: ${tx(errorMessageOf(problem))}`]));
      refreshQueries();
    });
  const test = () =>
    attempt(async () => {
      const answer = await api.post<TelegramTestResult>("/telegram/test");
      return [`${tx("Connected to")} @${answer.bot_username}`, ...answer.destinations.map((d) => `${d.name}: ${tx(d.ok ? "The bot can reach it" : d.message)}`)];
    });

  return (
    <div className="flex flex-col gap-6">
      {data.available ? null : <p role="alert" className="text-sm text-destructive">{tx("The server has no encryption key yet (WMS_ENCRYPTION_KEY), so a bot token can't be stored.")}</p>}
      <SettingGroup title={tx("Bot")}>
        <SettingRow label={tx("Telegram messages")} htmlFor="telegram-enabled" description={tx(data.has_token ? "Turning this off cancels messages that are still waiting." : "Enter the bot token first.")}>
          <Switch id="telegram-enabled" checked={data.enabled} disabled={pending || !data.has_token} onCheckedChange={(enabled) => change({ enabled })} />
        </SettingRow>
        <SettingRow label={tx("Bot token")} description={tx("Create a bot with @BotFather in Telegram and copy its token here. It is stored encrypted and never shown again.")}>
          {data.has_token ? <span className="text-sm tracking-widest" aria-label={tx("Saved")}>••••••••</span> : null}
          <Button size="sm" variant="outline" disabled={pending || !data.available} onClick={() => setDialog("token")}>{tx(data.has_token ? "Replace" : "Enter token")}</Button>
          {data.has_token ? <Button size="sm" variant="ghost" disabled={pending} onClick={() => setDialog("forget")}>{tx("Remove")}</Button> : null}
        </SettingRow>
        {data.has_token ? (
          <SettingRow
            label={data.bot_username ? `@${data.bot_username}` : tx("Bot")}
            badge={<Status value={data.status} />}
            description={data.last_error ? tx(data.last_error) : data.last_test_at ? `${tx("Last successful test")}: ${formatDateTime(data.last_test_at)}` : undefined}
          >
            <Button size="sm" variant="outline" disabled={pending} onClick={test}>{tx("Test connection")}</Button>
          </SettingRow>
        ) : null}
        <SettingRow label={tx("Language of messages")}>
          <FilterSelect label="Language" allLabel={null} value={data.language} options={LANGUAGES} onChange={(language) => change({ language })} />
        </SettingRow>
      </SettingGroup>
      <div role="status" className="text-sm empty:hidden">{result.map((line) => <p key={line}>{line}</p>)}</div>
      <SettingGroup title={tx("Destinations")}>
        {data.destinations.map((d) => (
          <SettingRow key={d.id} label={d.name} badge={d.is_default ? <Badge variant="secondary">{tx("Default")}</Badge> : null} description={`${d.chat_id}${d.topic_id ? ` · ${tx("Topic")} ${d.topic_id}` : ""}`}>
            <Button size="sm" variant="outline" disabled={pending} aria-label={`${tx("Send test message")}: ${d.name}`} onClick={() => attempt(async () => { await api.post(`/telegram/destinations/${d.id}/test`); return [`${d.name}: ${tx("The test message was sent.")}`]; })}><Send className="size-4" />{tx("Send test message")}</Button>
            <RowMenu label={d.name} items={[
              { label: "Edit", onSelect: () => setEditing(d) },
              { label: "Make default", hidden: d.is_default, onSelect: () => void run(() => api.patch(`/telegram/destinations/${d.id}`, destinationBody(d, true))) },
              { label: "Delete", destructive: true, onSelect: () => setRemoving(d) },
            ]} />
          </SettingRow>
        ))}
        <SettingRow label={<span className="font-normal text-muted-foreground">{tx(data.destinations.length ? "Events without their own destination go to the default one." : "Add the group or channel that gets the messages.")}</span>}>
          <Button size="sm" disabled={pending || !data.has_token} onClick={() => setDialog("new")}><Plus className="size-4" />{tx("New destination")}</Button>
        </SettingRow>
      </SettingGroup>
      {dialog === "token" ? <FormDialog title="Bot token" fields={[{ name: "bot_token", label: "Bot token", type: "password", required: true, hint: "It is checked with Telegram before it is saved." }]} onSubmit={(values) => api.patch("/telegram", values)} onClose={() => setDialog(null)} /> : null}
      {dialog === "forget" ? <ConfirmDialog title="Remove the bot token?" description="Telegram is turned off, and people have to link their accounts again." confirmLabel="Remove" onConfirm={() => api.delete("/telegram/token")} onClose={() => setDialog(null)} /> : null}
      {dialog === "new" ? <FormDialog title="New destination" fields={DESTINATION} onSubmit={(values) => api.post("/telegram/destinations", destinationBody(values, false))} onClose={() => setDialog(null)} /> : null}
      {editing ? <FormDialog title="Edit destination" fields={DESTINATION} initial={editing} onSubmit={(values) => api.patch(`/telegram/destinations/${editing.id}`, destinationBody(values, editing.is_default))} onClose={() => setEditing(null)} /> : null}
      {removing ? <ConfirmDialog title="Delete this destination?" description="Its events go to the default destination from now on." confirmLabel="Delete" onConfirm={() => api.delete(`/telegram/destinations/${removing.id}`)} onClose={() => setRemoving(null)} /> : null}
    </div>
  );
}

// ── Events ──────────────────────────────────────────────────────────────────

function Events() {
  const tx = useText();
  const { run, pending } = useAction();
  const { data, error } = useQuery<TelegramEvents>("/telegram/events");
  if (error) return <SectionError message={error} onRetry={refreshQueries} />;
  if (!data) return <SectionSkeleton rows={8} />;
  const destinations = data.destinations.map((d) => ({ value: d.id, label: d.name }));
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">{tx("Messages never contain reasons, leave types, document names or other private details.")}</p>
      {Object.entries(TELEGRAM_GROUP).map(([group, title]) => (
        <SettingGroup key={group} title={tx(title)}>
          {data.events.filter((e) => e.group === group).map((e) => {
            const save = (patch: object) => void run(() => api.put(`/telegram/events/${e.event}`, { enabled: e.enabled, destination_id: e.destination_id, ...patch }));
            return (
              <SettingRow key={e.event} label={tx(telegramEventLabel(e.event))} htmlFor={e.event}>
                {e.enabled && destinations.length > 1 ? <FilterSelect label="To" allLabel="Default" value={e.destination_id} options={destinations} onChange={(v) => save({ destination_id: v ?? null })} /> : null}
                <Switch id={e.event} checked={e.enabled} disabled={pending} onCheckedChange={(enabled) => save({ enabled })} />
              </SettingRow>
            );
          })}
        </SettingGroup>
      ))}
    </div>
  );
}

// ── Templates ───────────────────────────────────────────────────────────────

function Templates() {
  const tx = useText();
  const { data, error } = useQuery<TelegramTemplate[]>("/telegram/templates");
  const [editing, setEditing] = React.useState<TelegramTemplate | null>(null);
  if (error) return <SectionError message={error} onRetry={refreshQueries} />;
  if (!data) return <SectionSkeleton rows={8} />;
  return (
    <div className="flex flex-col gap-6">
      {Object.entries(TELEGRAM_GROUP).map(([group, title]) => (
        <SettingGroup key={group} title={tx(title)}>
          {data.filter((t) => t.group === group).map((t) => (
            <SettingRow key={t.event} label={tx(telegramEventLabel(t.event))} badge={t.customised ? <Badge variant="secondary">{tx("Changed")}</Badge> : null} description={<span className="line-clamp-2 whitespace-pre-line">{t.en}</span>}>
              <Button size="sm" variant="outline" aria-label={`${tx("Edit")}: ${tx(telegramEventLabel(t.event))}`} onClick={() => setEditing(t)}>{tx("Edit")}</Button>
            </SettingRow>
          ))}
        </SettingGroup>
      ))}
      {editing ? (
        <FormDialog
          title={telegramEventLabel(editing.event)}
          fields={[{ name: "en", label: "English", type: "textarea", required: true }, { name: "km", label: "ភាសាខ្មែរ", type: "textarea", required: true }]}
          initial={editing}
          onSubmit={(values) => api.put(`/telegram/templates/${editing.event}`, values)}
          onClose={() => setEditing(null)}
        >
          {(values) => <TemplateHelp template={editing} values={values} onReset={() => setEditing(null)} />}
        </FormDialog>
      ) : null}
    </div>
  );
}

function TemplateHelp({ template, values, onReset }: { template: TelegramTemplate; values: Values; onReset: () => void }) {
  const tx = useText();
  const { run, pending } = useAction();
  const [preview, setPreview] = React.useState<{ text?: string; error?: string }>();
  const show = async () => {
    const body = { en: values.en, km: values.km };
    setPreview(await api.post<{ text: string }>(`/telegram/templates/${template.event}/preview`, body).catch((error) => ({ error: errorMessageOf(error) })));
  };
  const reset = async () => {
    if (await run(() => api.delete(`/telegram/templates/${template.event}`))) onReset();
  };
  return (
    <div className="grid gap-3 text-sm">
      <p className="text-muted-foreground">
        {tx("These are filled in:")} {template.variables.map((v) => <code key={v} className="mr-1.5 rounded bg-muted px-1 py-0.5 text-xs">{`{${v}}`}</code>)}
      </p>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => void show()}>{tx("Preview")}</Button>
        {template.customised ? <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => void reset()}>{tx("Back to the default text")}</Button> : null}
      </div>
      {preview ? <p role="status" className={preview.error ? "text-destructive" : "max-h-48 overflow-y-auto rounded-lg border p-3 break-words whitespace-pre-line"}>{preview.error ? tx(preview.error) : preview.text}</p> : null}
    </div>
  );
}

// ── Deliveries ──────────────────────────────────────────────────────────────

function Deliveries() {
  const tx = useText();
  const { can } = useAccess();
  const { run, pending } = useAction();
  const list = useList<TelegramDelivery>("/telegram/deliveries", { sort: "-created_at" });
  const columns: ListColumn<TelegramDelivery>[] = [
    { id: "event", header: "Event", sortable: true, className: "max-w-56", cell: (d) => <StackedCell primary={tx(telegramEventLabel(d.event))} secondary={d.destination} /> },
    { id: "created_at", header: "Created", sortable: true, cell: (d) => <span className="whitespace-nowrap">{formatDateTime(d.created_at)}</span> },
    { id: "sent_at", header: "Sent", sortable: true, className: "hidden sm:table-cell", cell: (d) => <span className="whitespace-nowrap">{d.sent_at ? formatDateTime(d.sent_at) : "—"}</span> },
    { id: "attempts", header: "Retries", sortable: true, className: "hidden lg:table-cell", cell: (d) => Math.max(0, d.attempts - 1) },
    { id: "status", header: "Status", sortable: true, className: "max-w-56", cell: (d) => <StackedCell primary={<Status value={d.status} />} secondary={d.error ? <span title={tx(d.error)}>{tx(d.error)}</span> : undefined} /> },
  ];
  return (
    <>
      <ListToolbar list={list} placeholder="Search deliveries">
        <FilterSelect label="Status" value={list.filters.status} options={optionsOf(["pending", "sent", "failed", "cancelled"])} onChange={(v) => list.setFilter("status", v)} />
        <FilterSelect label="Module" value={list.filters.group} options={Object.entries(TELEGRAM_GROUP).map(([value, label]) => ({ value, label }))} onChange={(v) => list.setFilter("group", v)} />
      </ListToolbar>
      <ListTable
        {...list.table}
        columns={columns}
        rowKey={(d) => d.id}
        rowLabel={(d) => tx(telegramEventLabel(d.event))}
        rowActions={can("telegram.retry") ? (d) => <RowMenu label={tx(telegramEventLabel(d.event))} items={[{ label: "Send again", hidden: !["failed", "cancelled"].includes(d.status) || d.event === "test", disabled: pending, onSelect: () => void run(() => api.post(`/telegram/deliveries/${d.id}/retry`)) }]} /> : undefined}
        emptyTitle="No messages"
        emptyDescription="Messages and their results are listed here for 90 days."
      />
    </>
  );
}
