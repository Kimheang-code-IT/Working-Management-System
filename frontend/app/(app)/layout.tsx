"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { BrandIcon } from "@/components/brand-icon";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { SettingsProvider } from "@/components/layout/settings";
import { SiteHeader } from "@/components/layout/site-header";
import { PasswordForm } from "@/components/settings/password-form";
import { PageProblemLine } from "@/components/shared/problem-line";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";
import { useIsCompact } from "@/hooks/use-mobile";
import { ROUTES } from "@/lib/config/env";
import { usePreferences, useText } from "@/lib/preferences";
import { useSession } from "@/lib/session";

/** App shell: one sidebar, one header, the settings dialog and the session guard. No page repeats the shell. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { session, loading, refresh, logout } = useSession();
  const { prefs, status: prefsStatus } = usePreferences();
  const tx = useText();
  const router = useRouter();
  const compact = useIsCompact();
  // The saved sidebar state is the default; toggling only changes this visit.
  const [sidebarOpen, setSidebarOpen] = React.useState<boolean | null>(null);

  React.useEffect(() => {
    if (!loading && !session) router.replace(ROUTES.login);
  }, [loading, session, router]);

  // Preferences always settle (ready, or error with safe defaults), so this never waits forever.
  if (loading || (session && prefsStatus === "loading")) {
    return (
      <div className="flex min-h-svh items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <Spinner className="size-5" />
          <p className="text-sm">Loading your workspace…</p>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex min-h-svh items-center justify-center p-6">
        <div className="max-w-sm text-center">
          <h1 className="text-lg font-medium">You&apos;ve been signed out</h1>
          <p className="mt-2 text-sm text-muted-foreground">Sign in again to continue. Your work is saved.</p>
          <Button className="mt-4" nativeButton={false} render={<a href={ROUTES.login} />}>
            Go to sign in
          </Button>
        </div>
      </div>
    );
  }

  if (session.user.must_change_password) {
    return (
      <main className="flex min-h-svh items-center justify-center auth-bg p-4">
        <Card className="w-full max-w-md p-0">
          <CardContent className="flex flex-col gap-5 p-6 md:px-10 md:py-7">
            <div className="flex flex-col items-center gap-1 text-center">
              <BrandIcon className="mb-2 size-10 text-black dark:text-white" />
              <h1 className="text-2xl font-bold">{tx("Choose your password")}</h1>
              <p className="text-sm text-muted-foreground">{tx("You signed in with a temporary password.")}</p>
            </div>
            <PasswordForm currentLabel="Temporary password" onDone={() => void refresh()} />
            <Button variant="link" onClick={() => void logout()}>
              {tx("Sign out")}
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    // Remounts per workspace so no page keeps state from the previous one.
    <SettingsProvider key={session.workspace.id}>
      <SidebarProvider
        className="h-dvh overflow-hidden"
        open={sidebarOpen ?? (prefs.appearance.sidebar === "expanded" && !compact)}
        onOpenChange={setSidebarOpen}
      >
        <AppSidebar />
        <SidebarInset className="min-h-0 min-w-0 flex-col overflow-hidden md:rounded-[12px]!">
          <SiteHeader />
          <PageProblemLine />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </SettingsProvider>
  );
}
