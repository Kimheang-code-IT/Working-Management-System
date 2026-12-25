"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { LoadingState } from "@/components/shared/states";
import { ROUTES } from "@/lib/config/env";
import { useSession } from "@/lib/session";

/** Entry point. proxy.ts normally redirects before this renders. */
export default function RootPage() {
  const { session, loading } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (!loading) router.replace(session ? ROUTES.dashboard : ROUTES.login);
  }, [loading, session, router]);
  return (
    <div className="flex min-h-svh items-center justify-center">
      <LoadingState />
    </div>
  );
}
