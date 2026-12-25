"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { ROUTES } from "@/lib/config/env";
import { homeRouteFor } from "@/lib/navigation";
import { useSession } from "@/lib/session";
import { Spinner } from "@/components/ui/spinner";

/**
 * Entry point: signed-in users go to their home (admin portal for platform
 * admins, dashboard for everyone else), other visitors to the login screen.
 */
export default function RootPage() {
  const { session, loading } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    router.replace(session ? homeRouteFor(session.user) : ROUTES.login);
  }, [loading, session, router]);

  return (
    <div className="flex min-h-svh items-center justify-center">
      <div className="flex flex-col items-center gap-3 text-muted-foreground">
        <Spinner className="size-5" />
        <p className="text-sm">Loading SmartOCR …</p>
      </div>
    </div>
  );
}
