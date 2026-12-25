import Link from "next/link";

import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ROUTES } from "@/lib/config/env";

/** Accounts belong to the company, and no email is sent, so an administrator resets passwords (Users & Roles). */
export function ForgotPasswordForm() {
  return (
    <Card className="mx-auto w-full max-w-md p-0">
      <CardContent className="flex flex-col items-center gap-1 p-6 text-center md:px-10 md:py-7">
        <BrandIcon className="mb-2 size-10 text-black dark:text-white" />
        <h1 className="text-2xl font-bold">Forgot your password?</h1>
        <p className="text-sm text-balance text-muted-foreground">
          Ask your administrator for a new temporary password. You choose your own password the next time you sign in.
        </p>
        <Button className="mt-4 h-9 w-full" nativeButton={false} render={<Link href={ROUTES.login} />}>
          Back to sign in
        </Button>
      </CardContent>
    </Card>
  );
}
