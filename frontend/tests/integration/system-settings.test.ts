import { beforeEach, describe, expect, it } from "vitest";

import { api } from "@/lib/api/api-client";
import { createHttpClient } from "@/lib/api/http-client";
import type { Backup, BackupJob, BackupOverview, BackupSchedule, JobProgress, Page, Session, TelegramConfiguration, TelegramDelivery, TelegramEvents, TelegramTemplate } from "@/lib/api/types";
import { resetDb } from "@/lib/mock/db";

const signIn = (who: string) => api.post<Session>("/auth/login", { email: `${who}@example.com`, password: "sample-password" });
const problem = (promise: Promise<unknown>) => promise.then(() => null, (error: { status: number; fields?: object }) => ({ status: error.status, fields: Object.keys(error.fields ?? {}) }));

beforeEach(async () => {
  resetDb();
  await signIn("sokha");
});

describe("backups on sample data", () => {
  it("are only for the system administrator", async () => {
    for (const who of ["sreymom", "bopha"]) {
      const session = await signIn(who);
      expect(Object.keys(session.permissions).filter((p) => p.startsWith("backups.") || p.startsWith("telegram."))).toEqual([]);
      expect((await problem(api.get("/backups")))?.status).toBe(403);
      expect((await problem(api.get("/telegram")))?.status).toBe(403);
    }
  });

  it("makes, checks, restores and undoes", async () => {
    const job = await api.post<BackupJob>("/backups", { kind: "full" });
    expect((await api.get<JobProgress>(`/backup-jobs/${job.id}/progress`)).status).toBe("succeeded");
    const backup = await api.get<Backup>(`/backups/${job.backup_id}`);
    expect(backup).toMatchObject({ status: "completed", type: "manual", created_by: "Sokha Chan" });
    await api.post(`/backups/${backup.id}/check`);
    expect(await problem(api.post(`/backups/${backup.id}/restore`, { password: "short", confirm: "RESTORE" }))).toEqual({ status: 422, fields: ["password"] });
    expect(await problem(api.post(`/backups/${backup.id}/restore`, { password: "sample-password", confirm: "yes" }))).toEqual({ status: 422, fields: ["confirm"] });
    const restore = await api.post<BackupJob>(`/backups/${backup.id}/restore`, { password: "sample-password", confirm: "RESTORE" });
    expect((await api.get<Page<Backup>>("/backups", { type: "safety" })).total).toBe(1);
    expect((await api.get<Page<BackupJob>>("/backup-jobs")).items[0]).toMatchObject({ id: restore.id, can_undo: true });
    await api.post(`/backup-jobs/${restore.id}/undo`, { password: "sample-password", confirm: "RESTORE" });
    expect((await api.get<Page<BackupJob>>("/backup-jobs")).items.map((j) => j.can_undo)).toEqual([true, false]);
  });

  it("takes only backup files and keeps the schedule", async () => {
    expect(await problem(api.post("/backups/upload?name=x", new File(["x"], "photo.png")))).toEqual({ status: 422, fields: ["file"] });
    await api.post("/backups/upload?name=x", new File(["x"], "old.wmsbackup"));
    expect((await api.get<Page<Backup>>("/backups", { type: "uploaded" })).items[0].name).toBe("uploaded-old");
    const { next_run_at, ...plan } = await api.get<BackupSchedule>("/backups/schedule");
    expect(next_run_at).not.toBeNull();
    expect((await api.put<BackupSchedule>("/backups/schedule", { ...plan, enabled: false })).next_run_at).toBeNull();
    expect((await api.get<BackupOverview>("/backups/overview")).next_run_at).toBeNull();
  });
});

describe("Telegram on sample data", () => {
  it("never gives the token back", async () => {
    const token = `123456:${"A".repeat(35)}`;
    expect(await problem(api.patch("/telegram", { bot_token: "nonsense" }))).toEqual({ status: 422, fields: ["bot_token"] });
    const saved = await api.patch<TelegramConfiguration>("/telegram", { bot_token: token });
    expect(saved.has_token).toBe(true);
    expect(JSON.stringify(saved) + JSON.stringify(localStorage)).not.toContain(token);
  });

  it("routes events and checks templates", async () => {
    const { events, destinations } = await api.get<TelegramEvents>("/telegram/events");
    expect(events.filter((e) => e.enabled).every((e) => e.group === "system")).toBe(true);
    await api.put("/telegram/events/attendance.late", { enabled: true, destination_id: destinations[1].id });
    await api.delete(`/telegram/destinations/${destinations[1].id}`);
    expect((await api.get<TelegramEvents>("/telegram/events")).events.find((e) => e.event === "attendance.late")).toMatchObject({ enabled: true, destination_id: null });

    const url = "/telegram/templates/attendance.late";
    expect(await problem(api.put(url, { en: "{employee} {reason}", km: "x" }))).toEqual({ status: 422, fields: ["en"] });
    expect(await api.post(`${url}/preview`, { en: "{employee} was late", km: "x" })).toEqual({ text: "Bopha Meas was late" });
    expect((await api.put<TelegramTemplate>(url, { en: "{employee} was late", km: "x" })).customised).toBe(true);
    expect((await api.delete<TelegramTemplate>(url)).customised).toBe(false);
  });

  it("sends a failed message again, once", async () => {
    const [failed] = (await api.get<Page<TelegramDelivery>>("/telegram/deliveries", { status: "failed" })).items;
    await api.post(`/telegram/deliveries/${failed.id}/retry`);
    expect((await problem(api.post(`/telegram/deliveries/${failed.id}/retry`)))?.status).toBe(409);
  });
});

it("sends a file to the API as it is", async () => {
  let sent: RequestInit | undefined;
  const http = createHttpClient({
    baseUrl: "https://api.test", configError: null,
    fetch: async (_url, init) => ((sent = init), new Response("{}", { status: 200 })),
  });
  const file = new File(["WMSBACKUP1"], "a.wmsbackup");
  await http("/api/v1/backups/upload", { method: "POST", body: file });
  expect(sent?.body).toBe(file);
  expect((sent?.headers as Record<string, string>)["Content-Type"]).toBe("application/octet-stream");
});
