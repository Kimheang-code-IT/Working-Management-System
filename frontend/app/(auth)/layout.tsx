"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";

import { routeAfterLogin } from "@/lib/auth-routing";
import { ROUTES } from "@/lib/config/env";
import { useSession } from "@/lib/session";

/** Card centred on pale glass panes (.auth-bg in globals.css). Moves a signed-in person on from the login page. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const { session } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  React.useEffect(() => {
    if (session && pathname === ROUTES.login) router.replace(routeAfterLogin(new URLSearchParams(window.location.search).get("next")));
  }, [session, pathname, router]);

  return (
    <main className="flex min-h-svh flex-col items-center justify-center auth-bg p-4">
      <div className="w-full max-w-md md:max-w-4xl">{children}</div>
    </main>
  );
}
