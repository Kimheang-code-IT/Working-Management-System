"use client";

import * as React from "react";
import { CircleCheck, CircleX, KeyRound, LogOut, Monitor, ShieldCheck } from "lucide-react";

import { showProblem } from "@/lib/problem";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PasswordInput } from "@/components/shared/password-input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useReauth } from "@/components/settings/reauth";
import {
  SectionError,
  SectionHeader,
  SectionSkeleton,
  SettingGroup,
  SettingRow,
} from "@/components/settings/shared";
import { errorMessageOf, getApi, useMockQuery } from "@/lib/api/api-client";
import { formatDateTime } from "@/lib/formatters";
import { usePreferences, useT } from "@/lib/preferences";

export function AccountSection({ onOpenSection }: { onOpenSection: (section: "notifications") => void }) {
  const t = useT();
  const [attempt, setAttempt] = React.useState(0);
  const { data: security, error, loading } = useMockQuery(() => getApi().account.getSecurity(), [attempt]);
  const { prefs } = usePreferences();
  const { withReauth, dialog } = useReauth();
  const [passwordOpen, setPasswordOpen] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  if (error) return <SectionError message={error} onRetry={() => setAttempt((n) => n + 1)} />;
  if (loading || !security) return <SectionSkeleton rows={6} />;

  const others = security.sessions.filter((s) => !s.current);
  const securityAlerts = prefs.notifications.security;

  const revoke = async (id: string) => {
    setBusyId(id);
    try {
      await getApi().account.revokeSession(id);
    } catch (err) {
      showProblem(errorMessageOf(err));
    } finally {
      setBusyId(null);
    }
  };

  const revokeOthers = async () => {
    setBusyId("others");
    try {
      await withReauth("Confirm your password to sign out your other devices.", (token) =>
        getApi().account.revokeOtherSessions(token),
      );
    } catch (err) {
      showProblem(errorMessageOf(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <SectionHeader
        title={t("settings.account")}
        description="Sign-in methods, devices and recent sign-ins. Sensitive changes ask for your password again."
      />

      <SettingGroup title="Sign-in">
        <SettingRow
          label="Email verification"
          description={
            security.pendingEmail
              ? `A new address (${security.pendingEmail}) is waiting for verification under Profile.`
              : "Your sign-in email address."
          }
        >
          <Badge variant={security.emailVerified ? "secondary" : "outline"}>
            {security.emailVerified ? <CircleCheck className="size-3.5" aria-hidden /> : <CircleX className="size-3.5" aria-hidden />}
            {security.emailVerified ? t("profile.verified") : t("profile.unverified")}
          </Badge>
        </SettingRow>
        <SettingRow
          label="Password"
          description={security.passwordChange.available ? "Change the password you use to sign in." : security.passwordChange.reason}
        >
          <Button size="sm" variant="outline" disabled={!security.passwordChange.available} onClick={() => setPasswordOpen(true)}>
            <KeyRound className="size-4" aria-hidden />
            Change password
          </Button>
        </SettingRow>
        <SettingRow
          label="Two-factor authentication"
          description={security.twoFactor.available ? "Ask for a code from your authenticator app when you sign in." : security.twoFactor.reason}
          badge={security.twoFactor.available ? null : <Badge variant="outline">{t("common.notAvailable")}</Badge>}
        >
          <Switch
            checked={security.twoFactor.enabled}
            disabled
            aria-label="Two-factor authentication"
          />
        </SettingRow>
      </SettingGroup>

      <SettingGroup title="Connected sign-in providers">
        {security.providers.map((provider) => (
          <SettingRow
            key={provider.id}
            label={provider.name}
            description={provider.available ? undefined : "Not offered by this SmartOCR server yet."}
          >
            <Badge variant={provider.connected ? "secondary" : "outline"}>
              {provider.connected ? "Connected" : provider.available ? "Not connected" : t("common.notAvailable")}
            </Badge>
          </SettingRow>
        ))}
      </SettingGroup>

      <SettingGroup title="Active sessions">
        {security.sessions.length === 0 ? (
          <SettingRow label="No session records" description="Sessions appear here after you sign in again." />
        ) : (
          security.sessions.map((session) => (
            <SettingRow
              key={session.id}
              label={
                <span className="flex items-center gap-2">
                  <Monitor className="size-4 text-muted-foreground" aria-hidden />
                  {session.device}
                </span>
              }
              badge={session.current ? <Badge variant="secondary">This device</Badge> : null}
              description={`Signed in ${formatDateTime(session.createdAt)} · last active ${formatDateTime(session.lastActiveAt)}`}
            >
              {session.current ? null : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyId !== null}
                  onClick={() => void revoke(session.id)}
                  aria-label={`Sign out ${session.device}`}
                >
                  {busyId === session.id ? <Spinner className="size-4" /> : <LogOut className="size-4" aria-hidden />}
                  Sign out
                </Button>
              )}
            </SettingRow>
          ))
        )}
        <SettingRow
          label="Sign out all other devices"
          description={others.length ? `Ends ${others.length} other session${others.length === 1 ? "" : "s"}. This device stays signed in.` : "No other devices are signed in."}
        >
          <Button size="sm" variant="outline" disabled={!others.length || busyId !== null} onClick={() => void revokeOthers()}>
            {busyId === "others" ? <Spinner className="size-4" /> : <ShieldCheck className="size-4" aria-hidden />}
            Sign out others
          </Button>
        </SettingRow>
      </SettingGroup>

      <SettingGroup title="Recent sign-ins">
        {security.loginHistory.length === 0 ? (
          <SettingRow label="No sign-ins recorded yet" />
        ) : (
          security.loginHistory.slice(0, 8).map((event) => (
            <SettingRow
              key={event.id}
              label={formatDateTime(event.at)}
              description={event.success ? event.device : `${event.device} · ${event.reason ?? "Failed"}`}
            >
              <Badge variant={event.success ? "secondary" : "destructive"}>{event.success ? "Signed in" : "Blocked"}</Badge>
            </SettingRow>
          ))
        )}
      </SettingGroup>

      <SettingGroup title="Security notifications">
        <SettingRow
          label="Security alerts"
          description="New sign-ins, password and email changes. These are required and can't be turned off."
          badge={<Badge variant="outline">{t("notifications.required")}</Badge>}
        >
          <span className="text-xs text-muted-foreground">
            {securityAlerts.inApp ? t("notifications.inApp") : null}
            {securityAlerts.inApp && securityAlerts.email ? " · " : null}
            {securityAlerts.email ? t("notifications.email") : null}
          </span>
          <Button size="sm" variant="ghost" onClick={() => onOpenSection("notifications")}>
            {t("settings.notifications")}
          </Button>
        </SettingRow>
      </SettingGroup>

      <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} withReauth={withReauth} />
      {dialog}
    </div>
  );
}

function ChangePasswordDialog({
  open,
  onOpenChange,
  withReauth,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  withReauth: ReturnType<typeof useReauth>["withReauth"];
}) {
  const [current, setCurrent] = React.useState("");
  const [next, setNext] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const close = () => {
    setCurrent("");
    setNext("");
    setConfirm("");
    setError(null);
    onOpenChange(false);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (next.length < 12) return setError("Use at least 12 characters for the new password.");
    if (next !== confirm) return setError("The new passwords don't match.");
    if (next === current) return setError("Choose a password you haven't used here.");
    setBusy(true);
    setError(null);
    try {
      const done = await withReauth("Confirm your password to change it.", async (token) => {
        await getApi().account.changePassword({ currentPassword: current, newPassword: next }, token);
        return true;
      });
      if (done) {
        close();
      }
    } catch (err) {
      setError(errorMessageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => (!value ? close() : undefined)}>
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Change password</DialogTitle>
            <DialogDescription>Your other devices are signed out after the change.</DialogDescription>
          </DialogHeader>
          {(
            [
              ["current-password", "Current password", current, setCurrent, "current-password"],
              ["new-password", "New password", next, setNext, "new-password"],
              ["confirm-password", "Confirm new password", confirm, setConfirm, "new-password"],
            ] as const
          ).map(([id, label, value, set, autoComplete]) => (
            <div key={id} className="flex flex-col gap-1.5">
              <label htmlFor={id} className="text-sm font-medium">
                {label}
              </label>
              <PasswordInput id={id} autoComplete={autoComplete} value={value} onChange={(e) => set(e.target.value)} />
            </div>
          ))}
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Spinner className="size-4" /> : null}
              Change password
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
