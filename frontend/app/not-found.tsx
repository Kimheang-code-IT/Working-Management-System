import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { ROUTES } from "@/lib/config/env";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center p-6 text-center">
      <p className="text-sm text-muted-foreground">404</p>
      <h1 className="mt-1 text-xl font-semibold tracking-tight">Page not found</h1>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">
        The link may be old, or the page may have moved.
      </p>
      {/* Sends signed-out visitors to sign in. */}
      <Button className="mt-5" nativeButton={false} render={<Link href={ROUTES.dashboard} />}>
        Go to the dashboard
      </Button>
    </main>
  );
}
