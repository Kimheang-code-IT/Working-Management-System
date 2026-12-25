"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { api, clearApiCache, errorMessageOf } from "@/lib/api/api-client";
import type { ModuleKey, Scope, Session } from "@/lib/api/types";
import { writeSessionHint } from "@/lib/auth-routing";
import { ROUTES } from "@/lib/config/env";

/** Who is signed in and what they may do. The session itself is the API's; nothing secret is kept here. */

interface SessionContextValue {
  session: Session | null;
  loading: boolean;
  /** Returns the problem to show, or undefined when signed in. */
  login: (email: string, password: string) => Promise<string | undefined>;
  logout: () => Promise<void>;
  /** Re-reads the session after a profile, role or workspace change. */
  refresh: () => Promise<void>;
}

const SessionContext = React.createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [session, setSessionState] = React.useState<Session | null>(null);
  const [loading, setLoading] = React.useState(true);
  const router = useRouter();
  const owner = React.useRef("");

  const setSession = React.useCallback((next: Session | null) => {
    const id = next ? `${next.user.id}:${next.workspace.id}` : "";
    if (id !== owner.current) {
      owner.current = id;
      clearApiCache();
    }
    writeSessionHint(next !== null);
    setSessionState(next);
  }, []);

  React.useEffect(() => {
    let alive = true;
    api
      .get<Session>("/auth/me")
      .then((value) => alive && setSession(value))
      // Not signed in or unreachable: fail closed, the layout goes to the login page.
      .catch(() => alive && setSession(null))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [setSession]);

  const login = React.useCallback(
    async (email: string, password: string) => {
      try {
        setSession(await api.post<Session>("/auth/login", { email, password }));
        return undefined;
      } catch (error) {
        return errorMessageOf(error);
      }
    },
    [setSession],
  );

  const logout = React.useCallback(async () => {
    // Signed out here even if the server can't be reached.
    await api.post("/auth/logout").catch(() => {});
    setSession(null);
    router.push(ROUTES.login);
  }, [router, setSession]);

  const refresh = React.useCallback(async () => {
    try {
      setSession(await api.get<Session>("/auth/me"));
    } catch {
      // Keep the current session on a transient failure; calls still fail with 401 if it really ended.
    }
  }, [setSession]);

  const value = React.useMemo(() => ({ session, loading, login, logout, refresh }), [session, loading, login, logout, refresh]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = React.useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}

/** Permission checks for showing or hiding controls. The API decides for real. */
export function useAccess() {
  const { session } = useSession();
  return React.useMemo(
    () => ({
      can: (code: string) => !!session?.permissions[code],
      scope: (code: string): Scope | undefined => session?.permissions[code],
      moduleOn: (module: ModuleKey) => !!session?.workspace.modules[module],
      userId: session?.user.id,
      employeeId: session?.employee?.id,
    }),
    [session],
  );
}
