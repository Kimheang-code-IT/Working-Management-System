"use client";

import * as React from "react";
import { Camera, Mail, Trash2 } from "lucide-react";

import { showProblem } from "@/lib/problem";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { SectionError, SectionHeader, SectionSkeleton, SettingGroup, SettingRow } from "@/components/settings/shared";
import { useReauth } from "@/components/settings/reauth";
import { apiMode, errorMessageOf, getApi, useMockQuery } from "@/lib/api/api-client";
import { initials, resizeAvatar } from "@/lib/avatar";
import { formatDate } from "@/lib/formatters";
import { useT } from "@/lib/preferences";
import { useSession } from "@/lib/session";
import type { AccountProfile } from "@/lib/types";
import { cleanProfile, isEmail, profileErrors, type ProfileFields } from "@/lib/validation";

const FIELDS: { key: keyof ProfileFields; label: "profile.fullName" | "profile.displayName" | "profile.phone" | "profile.jobTitle" | "profile.organization"; autoComplete: string; type?: string; hint?: "profile.displayNameHint" }[] = [
  { key: "name", label: "profile.fullName", autoComplete: "name" },
  { key: "displayName", label: "profile.displayName", autoComplete: "nickname", hint: "profile.displayNameHint" },
  { key: "phone", label: "profile.phone", autoComplete: "tel", type: "tel" },
  { key: "position", label: "profile.jobTitle", autoComplete: "organization-title" },
  { key: "organization", label: "profile.organization", autoComplete: "organization" },
];

function toFields(profile: AccountProfile): ProfileFields {
  return {
    name: profile.name,
    displayName: profile.displayName,
    phone: profile.phone,
    position: profile.position,
    organization: profile.organization,
  };
}

export function ProfileSection({ dirtyRef }: { dirtyRef: React.RefObject<boolean> }) {
  const t = useT();
  const [attempt, setAttempt] = React.useState(0);
  const { data: profile, error, loading } = useMockQuery(() => getApi().account.getProfile(), [attempt]);

  if (error) return <SectionError message={error} onRetry={() => setAttempt((n) => n + 1)} />;
  if (loading || !profile) return <SectionSkeleton rows={6} />;
  return (
    <div className="flex flex-col gap-5">
      <SectionHeader title={t("settings.profile")} description="How you appear in SmartOCR. Only you can edit your profile." />
      <AvatarRow profile={profile} />
      <ProfileForm key={profile.id} profile={profile} dirtyRef={dirtyRef} />
      <EmailRow profile={profile} />
    </div>
  );
}

function AvatarRow({ profile }: { profile: AccountProfile }) {
  const t = useT();
  const { refresh } = useSession();
  const input = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const dataUrl = await resizeAvatar(file);
      await getApi().account.setAvatar(dataUrl);
      await refresh();
    } catch (err) {
      showProblem(errorMessageOf(err));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await getApi().account.removeAvatar();
      await refresh();
    } catch (err) {
      showProblem(errorMessageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingGroup>
      <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
        <Avatar className="size-16">
          {profile.avatarUrl ? <AvatarImage src={profile.avatarUrl} alt="" /> : null}
          <AvatarFallback className="text-lg">{initials(profile.name)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{t("profile.photo")}</p>
          <p className="text-xs text-muted-foreground">{t("profile.photoHint")}</p>
        </div>
        <div className="flex gap-2">
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(event) => void upload(event.target.files?.[0])}
          />
          <Button size="sm" variant="outline" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Spinner className="size-4" /> : <Camera className="size-4" aria-hidden />}
            {profile.avatarUrl ? t("profile.change") : t("profile.upload")}
          </Button>
          {profile.avatarUrl ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void remove()}>
              <Trash2 className="size-4" aria-hidden />
              {t("profile.removePhoto")}
            </Button>
          ) : null}
        </div>
      </div>
    </SettingGroup>
  );
}

function ProfileForm({ profile, dirtyRef }: { profile: AccountProfile; dirtyRef: React.RefObject<boolean> }) {
  const t = useT();
  const { refresh } = useSession();
  const saved = toFields(profile);
  const [draft, setDraft] = React.useState<ProfileFields>(saved);
  const [touched, setTouched] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);

  const clean = cleanProfile(draft);
  const dirty = JSON.stringify(clean) !== JSON.stringify(cleanProfile(saved));
  const errors = profileErrors(clean);
  const invalid = Object.keys(errors).length > 0;

  // Lets the dialog warn before closing or switching sections.
  React.useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty, dirtyRef]);
  React.useEffect(
    () => () => {
      dirtyRef.current = false;
    },
    [dirtyRef],
  );

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (invalid || !dirty) return;
    setBusy(true);
    setServerError(null);
    try {
      const next = await getApi().account.updateProfile(clean);
      setDraft(toFields(next));
      setTouched(false);
      await refresh();
    } catch (err) {
      setServerError(errorMessageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-3">
      <SettingGroup>
        {FIELDS.map((field) => {
          const id = `profile-${field.key}`;
          const message = touched ? errors[field.key] : undefined;
          return (
            <SettingRow
              key={field.key}
              label={t(field.label)}
              htmlFor={id}
              description={field.hint ? t(field.hint) : undefined}
            >
              <div className="flex w-full flex-col gap-1 sm:w-64">
                <Input
                  id={id}
                  type={field.type ?? "text"}
                  autoComplete={field.autoComplete}
                  value={draft[field.key] ?? ""}
                  maxLength={field.key === "displayName" ? 40 : 80}
                  onChange={(event) => setDraft((d) => ({ ...d, [field.key]: event.target.value }))}
                  onBlur={() => setTouched(true)}
                  aria-invalid={message ? true : undefined}
                  aria-describedby={message ? `${id}-error` : undefined}
                />
                {message ? (
                  <p id={`${id}-error`} className="text-xs text-destructive">
                    {message}
                  </p>
                ) : null}
              </div>
            </SettingRow>
          );
        })}
        <SettingRow label={t("profile.memberSince")}>
          <span className="text-sm text-muted-foreground">{profile.createdAt ? formatDate(profile.createdAt) : "—"}</span>
        </SettingRow>
      </SettingGroup>
      {serverError ? (
        <p role="alert" className="text-sm text-destructive">
          {serverError}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!dirty || busy}
          onClick={() => {
            setDraft(saved);
            setTouched(false);
            setServerError(null);
          }}
        >
          {t("common.cancel")}
        </Button>
        <Button type="submit" size="sm" disabled={!dirty || busy || (touched && invalid)}>
          {busy ? <Spinner className="size-4" /> : null}
          {busy ? t("common.saving") : t("common.save")}
        </Button>
      </div>
    </form>
  );
}

function EmailRow({ profile }: { profile: AccountProfile }) {
  const t = useT();
  const { refresh } = useSession();
  const { withReauth, dialog } = useReauth();
  const [step, setStep] = React.useState<"closed" | "email" | "code">("closed");
  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  const [demoCode, setDemoCode] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const reset = () => {
    setStep("closed");
    setEmail("");
    setCode("");
    setError(null);
  };

  const requestChange = async (event: React.FormEvent) => {
    event.preventDefault();
    const next = email.trim();
    if (!isEmail(next)) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await withReauth("Confirm your password to change your email address.", (token) =>
        getApi().account.requestEmailChange(next, token),
      );
      if (!result) return; // cancelled
      setDemoCode(result.demoCode ?? null);
      setStep("code");
      // The pending address shows on the profile.
      await refresh();
    } catch (err) {
      setError(errorMessageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await getApi().account.confirmEmailChange(code);
      await refresh();
      setDemoCode(null);
      reset();
    } catch (err) {
      setError(errorMessageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const cancelPending = async () => {
    try {
      await getApi().account.cancelEmailChange();
      setDemoCode(null);
      await refresh();
    } catch (err) {
      showProblem(errorMessageOf(err));
    }
  };

  return (
    <>
      <SettingGroup>
        <SettingRow
          label={t("profile.email")}
          badge={
            <Badge variant={profile.emailVerified ? "secondary" : "outline"}>
              {profile.emailVerified ? t("profile.verified") : t("profile.unverified")}
            </Badge>
          }
          description={
            <>
              <span className="font-mono text-foreground">{profile.email}</span>
              <br />
              {profile.pendingEmail ? t("profile.pending", { email: profile.pendingEmail }) : t("profile.emailHint")}
            </>
          }
        >
          {profile.pendingEmail ? (
            <>
              <Button size="sm" variant="outline" onClick={() => setStep("code")}>
                Enter code
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void cancelPending()}>
                {t("common.cancel")}
              </Button>
            </>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setStep("email")}>
              <Mail className="size-4" aria-hidden />
              {t("profile.changeEmail")}
            </Button>
          )}
        </SettingRow>
      </SettingGroup>

      <Dialog open={step !== "closed"} onOpenChange={(open) => (!open ? reset() : undefined)}>
        <DialogContent className="sm:max-w-md">
          {step === "email" ? (
            <form onSubmit={(event) => void requestChange(event)} noValidate className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle>{t("profile.changeEmail")}</DialogTitle>
                <DialogDescription>
                  We&apos;ll send a verification code to the new address. Your current email keeps working until you
                  enter the code.
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="new-email" className="text-sm font-medium">
                  New email
                </label>
                <Input
                  id="new-email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  aria-invalid={error ? true : undefined}
                />
                {error ? (
                  <p role="alert" className="text-xs text-destructive">
                    {error}
                  </p>
                ) : null}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={reset}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" disabled={busy}>
                  {busy ? <Spinner className="size-4" /> : null}
                  Send code
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <form onSubmit={(event) => void confirm(event)} noValidate className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle>Verify your new email</DialogTitle>
                <DialogDescription>
                  Enter the 6-digit code for {profile.pendingEmail ?? "your new address"}. It expires after 15 minutes.
                </DialogDescription>
              </DialogHeader>
              {apiMode() === "mock" && demoCode ? (
                <p className="rounded-md border border-dashed p-2 text-xs text-muted-foreground">
                  We can&apos;t send emails yet. Use this code: <span className="font-mono text-foreground">{demoCode}</span>.
                </p>
              ) : null}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="email-code" className="text-sm font-medium">
                  Verification code
                </label>
                <Input
                  id="email-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={6}
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                  aria-invalid={error ? true : undefined}
                />
                {error ? (
                  <p role="alert" className="text-xs text-destructive">
                    {error}
                  </p>
                ) : null}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={reset}>
                  {t("common.close")}
                </Button>
                <Button type="submit" disabled={busy || code.length !== 6}>
                  {busy ? <Spinner className="size-4" /> : null}
                  Verify
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      {dialog}
    </>
  );
}
