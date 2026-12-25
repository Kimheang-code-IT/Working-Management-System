"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";

import { isGuestPath, routeAfterLogin, sessionRoleOf } from "@/lib/auth-routing";
import { useSession } from "@/lib/session";

/**
 * Auth layout: card centred on pale glass panes (.auth-bg in globals.css).
 *
 * Also the single place that moves a signed-in user on from login/sign-up,
 * to `?next=` when their role may open it, otherwise to their role's home.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const { session } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  React.useEffect(() => {
    if (!session || !isGuestPath(pathname)) return;
    const next = new URLSearchParams(window.location.search).get("next");
    router.replace(routeAfterLogin(sessionRoleOf(session.user), next));
  }, [session, pathname, router]);

  return (
    <main className="flex min-h-svh flex-col items-center justify-center auth-bg p-4">
      <div className="w-full max-w-md md:max-w-4xl">{children}</div>
    </main>
  );
}
