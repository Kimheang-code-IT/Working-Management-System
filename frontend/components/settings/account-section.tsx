"use client";

import * as React from "react";
import { KeyRound, LogOut, Monitor } from "lucide-react";

import { PasswordForm } from "@/components/settings/password-form";
import { SectionError, SectionHeader, SectionSkeleton, SettingGroup, SettingRow } from "@/components/settings/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, refreshQueries, useAction, useQuery } from "@/lib/api/api-client";
import type { AccountSession } from "@/lib/api/types";
import { formatDateTime } from "@/lib/formatters";
import { useT, useText } from "@/lib/preferences";

export function AccountSection() {
  const t = useT();
  const tx = useText();
  const sessions = useQuery<AccountSession[]>("/auth/sessions");
  const { pending, run } = useAction();
  const [passwordOpen, setPasswordOpen] = React.useState(false);

  if (sessions.error) return <SectionError message={sessions.error} onRetry={refreshQueries} />;
  if (!sessions.data) return <SectionSkeleton rows={4} />;
  const others = sessions.data.filter((session) => !session.current).length;

  return (
    <div className="flex flex-col gap-5">
      <SectionHeader title={t("settings.account")} description={tx("Your password and the devices you are signed in on.")} />
      <SettingGroup title={tx("Sign-in")}>
        <SettingRow label={tx("Password")} description={tx("Your other devices are signed out after a change.")}>
          <Button size="sm" variant="outline" onClick={() => setPasswordOpen(true)}>
            <KeyRound className="size-4" aria-hidden />
            {tx("Change password")}
          </Button>
        </SettingRow>
      </SettingGroup>
      <SettingGroup title={tx("Active sessions")}>
        {sessions.data.map((session) => (
          <SettingRow
            key={session.id}
            label={
              <span className="flex items-center gap-2">
                <Monitor className="size-4 text-muted-foreground" aria-hidden />
                {session.device}
              </span>
            }
            badge={session.current ? <Badge variant="secondary">{tx("This device")}</Badge> : null}
            description={`${tx("Signed in")} ${formatDateTime(session.created_at)}`}
          />
        ))}
        {others ? (
          <SettingRow label={tx("Other devices")} description={tx("This device stays signed in.")}>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => void run(() => api.delete("/auth/sessions"))}>
              <LogOut className="size-4" aria-hidden />
              {tx("Sign out others")}
            </Button>
          </SettingRow>
        ) : null}
      </SettingGroup>
      <Dialog open={passwordOpen} onOpenChange={setPasswordOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{tx("Change password")}</DialogTitle>
            <DialogDescription>{tx("Your other devices are signed out after a change.")}</DialogDescription>
          </DialogHeader>
          <PasswordForm onDone={() => setPasswordOpen(false)} onCancel={() => setPasswordOpen(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
