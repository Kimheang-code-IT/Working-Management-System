"use client";

import * as React from "react";

import { ImageRow } from "@/components/settings/image-row";
import { SectionHeader, SettingGroup, SettingRow } from "@/components/settings/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { api, errorMessageOf } from "@/lib/api/api-client";
import type { Session } from "@/lib/api/types";
import { initials } from "@/lib/avatar";
import { formatDate } from "@/lib/formatters";
import { useT, useText } from "@/lib/preferences";
import { useSession } from "@/lib/session";
import { isPhone } from "@/lib/validation";

export function ProfileSection({ dirtyRef }: { dirtyRef: React.RefObject<boolean> }) {
  const t = useT();
  const tx = useText();
  const { session, refresh } = useSession();
  if (!session) return null;
  const { user } = session;
  const setAvatar = async (avatar_url: string | null) => {
    await api.patch("/auth/profile", { avatar_url });
    await refresh();
  };
  return (
    <div className="flex flex-col gap-5">
      <SectionHeader title={t("settings.profile")} description={tx("How you appear to the people you work with.")} />
      <ImageRow image={user.avatar_url} fallback={initials(user.name)} title={t("profile.photo")} onChange={setAvatar} />
      <ProfileForm key={user.id} user={user} dirtyRef={dirtyRef} />
    </div>
  );
}

function ProfileForm({ user, dirtyRef }: { user: Session["user"]; dirtyRef: React.RefObject<boolean> }) {
  const t = useT();
  const tx = useText();
  const { refresh } = useSession();
  const [name, setName] = React.useState(user.name);
  const [phone, setPhone] = React.useState(user.phone ?? "");
  const [busy, setBusy] = React.useState(false);
  const [serverError, setServerError] = React.useState<string>();

  const dirty = name.trim() !== user.name || phone.trim() !== (user.phone ?? "");
  const nameError = name.trim() ? undefined : "Enter your full name.";
  const phoneError = phone.trim() && !isPhone(phone) ? "Enter a phone number with 7–15 digits." : undefined;

  // Lets the dialog warn before closing or switching sections.
  React.useEffect(() => {
    dirtyRef.current = dirty;
    return () => {
      dirtyRef.current = false;
    };
  }, [dirty, dirtyRef]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!dirty || nameError || phoneError) return;
    setBusy(true);
    setServerError(undefined);
    try {
      await api.patch("/auth/profile", { name: name.trim(), phone: phone.trim() || null });
      await refresh();
    } catch (failure) {
      setServerError(errorMessageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  const input = (id: string, value: string, set: (value: string) => void, error: string | undefined, props: React.ComponentProps<typeof Input>) => (
    <div className="flex w-full flex-col gap-1 sm:w-64">
      <Input id={id} value={value} maxLength={80} onChange={(event) => set(event.target.value)} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} {...props} />
      {error ? (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {tx(error)}
        </p>
      ) : null}
    </div>
  );

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-3">
      <SettingGroup>
        <SettingRow label={t("profile.fullName")} htmlFor="profile-name">
          {input("profile-name", name, setName, nameError, { autoComplete: "name" })}
        </SettingRow>
        <SettingRow label={t("profile.phone")} htmlFor="profile-phone">
          {input("profile-phone", phone, setPhone, phoneError, { autoComplete: "tel", type: "tel" })}
        </SettingRow>
        <SettingRow label={t("profile.email")} description={tx("Ask an administrator to change it.")}>
          <span className="text-sm text-muted-foreground">{user.email}</span>
        </SettingRow>
        <SettingRow label={t("profile.memberSince")}>
          <span className="text-sm text-muted-foreground">{formatDate(user.created_at)}</span>
        </SettingRow>
      </SettingGroup>
      {serverError ? (
        <p role="alert" className="text-sm text-destructive">
          {serverError}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" size="sm" disabled={!dirty || busy || !!nameError || !!phoneError}>
          {busy ? <Spinner className="size-4" /> : null}
          {busy ? t("common.saving") : t("common.save")}
        </Button>
      </div>
    </form>
  );
}
