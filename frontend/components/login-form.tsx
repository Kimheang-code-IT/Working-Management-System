"use client";

import * as React from "react";
import Link from "next/link";
import { cn } from "cn";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/shared/password-input";
import { BrandIcon } from "@/components/brand-icon";
import { AuthMediaPanel } from "@/components/auth-media-panel";
import { PreviewNotice } from "@/components/preview-notice";
import { RUNTIME, UNAVAILABLE_MESSAGE } from "@/lib/config/runtime";
import { useSession } from "@/lib/session";
import { APP_NAME, ROUTES } from "@/lib/config/env";

/** Sign-in with email and password. Accounts are created by an administrator. */
export function LoginForm({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const { login } = useSession();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | undefined>(undefined);
  const [pending, setPending] = React.useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(undefined);
    setPending(true);
    const failure = await login(email, password);
    if (failure) {
      setPending(false);
      setError(failure);
      return;
    }
    // Stay pending: the auth layout now opens the app.
  };

  return (
    <div className={cn("flex flex-col gap-3", className)} {...props}>
      <Card className="overflow-hidden p-0">
        <CardContent className="grid p-0 md:min-h-[32.5rem] md:grid-cols-2">
          <form className="flex flex-col justify-center p-6 md:px-10 md:py-7" onSubmit={handleSubmit} noValidate>
            <FieldGroup className="gap-3.5 **:data-[slot=field]:gap-1.5 [&_input]:h-9 [&_[data-slot=input-group]]:h-9 [&_[data-slot=button][type=submit]]:h-9">
              <div className="flex flex-col items-center gap-1 text-center">
                <BrandIcon className="mb-2 size-10 text-black dark:text-white" />
                <h1 className="text-2xl font-bold">Welcome back</h1>
                <p className="text-sm text-balance text-muted-foreground">
                  Sign in to your {APP_NAME} workspace
                </p>
              </div>
              <Field>
                <FieldLabel htmlFor="email">Email</FieldLabel>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.currentTarget.value)}
                  required
                  aria-invalid={!!error}
                />
              </Field>
              <Field>
                <div className="flex items-center">
                  <FieldLabel htmlFor="password">Password</FieldLabel>
                  <Link
                    href={ROUTES.forgotPassword}
                    className="ml-auto text-sm underline-offset-2 hover:underline"
                  >
                    Forgot your password?
                  </Link>
                </div>
                <PasswordInput
                  id="password"
                  placeholder="Minimum 8 characters"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.currentTarget.value)}
                  required
                  aria-invalid={!!error}
                />
                {error ? (
                  <FieldError>{error}</FieldError>
                ) : RUNTIME.configError ? (
                  <FieldError>{UNAVAILABLE_MESSAGE}</FieldError>
                ) : null}
              </Field>
              <Field>
                <Button type="submit" disabled={pending} className="w-full">
                  {pending ? "Signing in…" : "Sign in"}
                </Button>
              </Field>
            </FieldGroup>
          </form>
          <AuthMediaPanel />
        </CardContent>
      </Card>
      <PreviewNotice />
    </div>
  )
}
