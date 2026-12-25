"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { AppSidebar } from "@/components/layout/app-sidebar";
import { SiteHeader } from "@/components/layout/site-header";
import { AssistantHost } from "@/components/assistant/assistant-host";
import { AssistantProvider } from "@/components/assistant/assistant-context";
import { SettingsProvider } from "@/components/layout/settings";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";
import { PageProblemLine } from "@/components/shared/problem-line";
import { Button } from "@/components/ui/button";
import { useIsCompact } from "@/hooks/use-mobile";
import { useSession } from "@/lib/session";
import { usePreferences } from "@/lib/preferences";
import { ROUTES } from "@/lib/config/env";

/**
 * App shell (spec §4.2): one sidebar-08 layout, one header, one AI assistant
 * host, Settings dialog host, demo session guard. No page repeats the shell.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { session, loading } = useSession();
  const { prefs, status: prefsStatus } = usePreferences();
  const router = useRouter();
  const compact = useIsCompact();
  // The saved sidebar state is the default; toggling only changes this visit.
  const [sidebarOpen, setSidebarOpen] = React.useState<boolean | null>(null);

  React.useEffect(() => {
    if (!loading && !session) {
      router.replace(ROUTES.login);
    }
  }, [loading, session, router]);

  // Preferences always settle (ready, or error with safe defaults), so this
  // never waits forever; it just avoids a flash of the wrong theme/sidebar.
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
          <p className="mt-2 text-sm text-muted-foreground">
            Sign in again to continue. Your work is saved.
          </p>
          <Button className="mt-4" nativeButton={false} render={<a href={ROUTES.login} />}>
            Go to sign in
          </Button>
        </div>
      </div>
    );
  }

  return (
    // Remounts per workspace so no page keeps state from the previous one.
    <AssistantProvider key={session.workspace?.id}>
      <SettingsProvider>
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
          <AssistantHost />
        </SidebarProvider>
      </SettingsProvider>
    </AssistantProvider>
  );
}
