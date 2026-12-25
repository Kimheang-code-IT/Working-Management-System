"use client";

import * as React from "react";
import Link from "next/link";
import { cn } from "cn";

import { AssistantIcon } from "@/components/assistant/assistant-icon";
import { PreviewNotice } from "@/components/preview-notice";
import { PasswordInput } from "@/components/shared/password-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessageOf, getApi } from "@/lib/api/api-client";
import { ROUTES } from "@/lib/config/env";
import { isEmail } from "@/lib/validation";

type FormError = { field: "email" | "code" | "password" | "confirm" | "form"; message: string };

/**
 * Two steps: confirm the email, then choose a new password with the code sent
 * to it. The code proves the address is theirs; without it anyone could reset
 * anyone's password.
 */
export function ForgotPasswordForm({ className, ...props }: React.ComponentProps<"div">) {
  const [done, setDone] = React.useState(false);
  const [step, setStep] = React.useState<"email" | "password">("email");
  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [demoCode, setDemoCode] = React.useState<string>();
  const [error, setError] = React.useState<FormError>();
  const [pending, setPending] = React.useState(false);

  const messageFor = (field: FormError["field"]) =>
    error?.field === field ? <FieldError id={`reset-${field}-error`}>{error.message}</FieldError> : null;
  const invalid = (field: FormError["field"]) =>
    error?.field === field ? { "aria-invalid": true, "aria-describedby": `reset-${field}-error` } : {};

  const run = async (action: () => Promise<void>, field: FormError["field"]) => {
    setError(undefined);
    setPending(true);
    try {
      await action();
    } catch (failure) {
      setError({ field, message: errorMessageOf(failure) });
    } finally {
      setPending(false);
    }
  };

  const sendCode = () =>
    run(async () => {
      const result = await getApi().auth.requestPasswordReset(email.trim());
      setDemoCode(result.demoCode);
      setCode("");
      setStep("password");
    }, step === "email" ? "email" : "form");

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (step === "email") {
      if (!isEmail(email.trim())) return setError({ field: "email", message: "Enter a valid email address." });
      void sendCode();
      return;
    }
    if (!/^\d{6}$/.test(code)) return setError({ field: "code", message: "Enter the 6-digit code." });
    if (password.length < 8) return setError({ field: "password", message: "Password must be at least 8 characters." });
    if (password !== confirm) return setError({ field: "confirm", message: "Passwords do not match." });
    void run(async () => {
      await getApi().auth.resetPassword({ email: email.trim(), code, newPassword: password });
      setDone(true);
    }, "form");
  };

  const changeEmail = () => {
    setStep("email");
    setCode("");
    setPassword("");
    setConfirm("");
    setDemoCode(undefined);
    setError(undefined);
  };

  return (
    <div className={cn("mx-auto flex w-full max-w-md flex-col gap-3", className)} {...props}>
      <Card className="p-0">
        <CardContent className="p-6 md:px-10 md:py-7">
          {done ? (
            <div className="flex flex-col items-center gap-1 text-center" role="status">
              <AssistantIcon className="mb-2 size-10 text-black dark:text-white" />
              <h1 className="text-2xl font-bold">Password changed</h1>
              <p className="text-sm text-muted-foreground">You can sign in with your new password.</p>
              <Button className="mt-4 h-9 w-full" nativeButton={false} render={<Link href={ROUTES.login} />}>
                Go to sign in
              </Button>
            </div>
          ) : (
          <form onSubmit={handleSubmit} noValidate>
            <FieldGroup className="gap-3.5 **:data-[slot=field]:gap-1.5 [&_input]:h-9 [&_[data-slot=input-group]]:h-9 [&_[data-slot=button][type=submit]]:h-9">
              <div className="flex flex-col items-center gap-1 text-center">
                <AssistantIcon className="mb-2 size-10 text-black dark:text-white" />
                <h1 className="text-2xl font-bold">{step === "email" ? "Reset your password" : "Choose a new password"}</h1>
                <p className="text-sm text-balance text-muted-foreground" aria-live="polite">
                  {step === "email" ? (
                    "Enter your account email to reset your password."
                  ) : demoCode ? (
                    <>
                      We can&apos;t send emails yet. Use this code:{" "}
                      <span className="font-mono font-medium text-foreground">{demoCode}</span>
                    </>
                  ) : (
                    "If this email has an account, we sent it a 6-digit code."
                  )}
                </p>
              </div>

              {step === "email" ? (
                <Field>
                  <FieldLabel htmlFor="reset-email">Email</FieldLabel>
                  <Input
                    id="reset-email"
                    type="email"
                    placeholder="you@example.com"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.currentTarget.value)}
                    required
                    {...invalid("email")}
                  />
                  {messageFor("email") ?? <FieldDescription>Use the email you signed up with.</FieldDescription>}
                </Field>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2 text-sm">
                    <span className="min-w-0 truncate" title={email}>{email}</span>
                    <button type="button" className="shrink-0 underline underline-offset-4" onClick={changeEmail}>
                      Change
                    </button>
                  </div>
                  <Field>
                    <div className="flex items-center justify-between">
                      <FieldLabel htmlFor="reset-code">6-digit code</FieldLabel>
                      <button
                        type="button"
                        className="text-sm underline-offset-4 hover:underline disabled:opacity-50"
                        disabled={pending}
                        onClick={() => void sendCode()}
                      >
                        Get a new code
                      </button>
                    </div>
                    <Input
                      id="reset-code"
                      autoFocus
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={code}
                      onChange={(e) => setCode(e.currentTarget.value.replace(/\D/g, ""))}
                      required
                      {...invalid("code")}
                    />
                    {messageFor("code")}
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="reset-password">New password</FieldLabel>
                    <PasswordInput
                      id="reset-password"
                      autoComplete="new-password"
                      placeholder="Minimum 8 characters"
                      value={password}
                      onChange={(e) => setPassword(e.currentTarget.value)}
                      required
                      {...invalid("password")}
                    />
                    {messageFor("password")}
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="reset-confirm">Confirm new password</FieldLabel>
                    <PasswordInput
                      id="reset-confirm"
                      autoComplete="new-password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.currentTarget.value)}
                      required
                      {...invalid("confirm")}
                    />
                    {messageFor("confirm")}
                  </Field>
                  {messageFor("form")}
                </>
              )}

              <Field>
                <Button type="submit" disabled={pending}>
                  {step === "email" ? (pending ? "Checking…" : "Continue") : pending ? "Saving…" : "Change password"}
                </Button>
              </Field>
              <FieldDescription className="text-center">
                Remembered it? <Link href={ROUTES.login}>Back to sign in</Link>
              </FieldDescription>
            </FieldGroup>
          </form>
          )}
        </CardContent>
      </Card>
      <PreviewNotice />
    </div>
  );
}
