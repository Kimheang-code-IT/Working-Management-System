"use client";

import * as React from "react";

import { PasswordInput } from "@/components/shared/password-input";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { api, errorMessageOf } from "@/lib/api/api-client";
import { useText } from "@/lib/preferences";

/** Current and new password. Used by the account settings and at the first sign-in with a temporary password. */
export function PasswordForm({ currentLabel = "Current password", onDone, onCancel }: { currentLabel?: string; onDone: () => void; onCancel?: () => void }) {
  const tx = useText();
  const [values, setValues] = React.useState({ current: "", next: "", confirm: "" });
  const [error, setError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!values.current) return setError("Enter your current password.");
    if (values.next.length < 8) return setError("Use at least 8 characters for the new password.");
    if (values.next !== values.confirm) return setError("The new passwords don't match.");
    setBusy(true);
    setError(undefined);
    try {
      await api.post("/auth/password", { current_password: values.current, new_password: values.next });
      onDone();
    } catch (failure) {
      setError(errorMessageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  const fields = [
    ["current", currentLabel, "current-password"],
    ["next", "New password", "new-password"],
    ["confirm", "Confirm new password", "new-password"],
  ] as const;

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
      {fields.map(([key, label, autoComplete]) => (
        <Field key={key} className="gap-1.5">
          <FieldLabel htmlFor={`password-${key}`}>{tx(label)}</FieldLabel>
          <PasswordInput id={`password-${key}`} autoComplete={autoComplete} value={values[key]} onChange={(event) => setValues({ ...values, [key]: event.target.value })} />
        </Field>
      ))}
      {error ? <FieldError>{tx(error)}</FieldError> : null}
      <div className="flex justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
            {tx("Cancel")}
          </Button>
        ) : null}
        <Button type="submit" disabled={busy}>
          {busy ? <Spinner className="size-4" /> : null}
          {tx("Change password")}
        </Button>
      </div>
    </form>
  );
}
