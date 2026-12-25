"use client";

import * as React from "react";
import { Maximize, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { QrCode, scanUrl } from "@/features/attendance/qr-code";
import { api, errorMessageOf } from "@/lib/api/api-client";
import { ApiHttpError } from "@/lib/api/http-client";
import type { StationDisplay } from "@/lib/api/types";
import { useText } from "@/lib/preferences";

/** How often a printed-style code is checked, so a screen notices when its station is turned off. */
const STATIC_CHECK_SECONDS = 60;
const RETRY_SECONDS = 5;

/**
 * The QR code of one station for an office computer, tablet or television. Works without signing in: the key in the
 * address opens this code and nothing else.
 */
export function StationScreen() {
  const tx = useText();
  const [shown, setShown] = React.useState<StationDisplay | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    let next: ReturnType<typeof setTimeout>;
    let expiry: ReturnType<typeof setTimeout>;
    const load = async () => {
      let wait = RETRY_SECONDS;
      try {
        const display = await api.post<StationDisplay>("/attendance/display", { key: window.location.hash.slice(1) });
        if (!alive) return;
        setShown(display);
        setProblem(null);
        wait = display.refresh_seconds ?? STATIC_CHECK_SECONDS;
        clearTimeout(expiry);
        // Without a connection the old code disappears when it stops working. Counted here, so a wrong clock doesn't matter.
        if (display.refresh_seconds) expiry = setTimeout(() => setShown(null), display.refresh_seconds * 1500);
      } catch (error) {
        if (!alive) return;
        setProblem(errorMessageOf(error));
        // Refused, not just unreachable: the code is no longer valid.
        if (error instanceof ApiHttpError && error.status >= 400 && error.status < 500) {
          setShown(null);
          wait = STATIC_CHECK_SECONDS / 2;
        }
      }
      next = setTimeout(() => void load(), wait * 1000);
    };
    void load();
    return () => {
      alive = false;
      clearTimeout(next);
      clearTimeout(expiry);
    };
  }, []);

  // Keeps a tablet from going to sleep, where the browser can do that.
  React.useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    const keepOn = () => {
      if (document.visibilityState === "visible") navigator.wakeLock?.request("screen").then((l) => (lock = l), () => undefined);
    };
    keepOn();
    document.addEventListener("visibilitychange", keepOn);
    return () => {
      document.removeEventListener("visibilitychange", keepOn);
      void lock?.release();
    };
  }, []);

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-[3vmin] bg-white p-6 text-center text-black">
      {shown ? (
        <>
          <div>
            <p className="text-lg text-neutral-600">{shown.workspace}</p>
            <h1 className="text-3xl font-semibold tracking-tight">{shown.station}</h1>
          </div>
          <QrCode key={shown.code} text={scanUrl(shown.code)} label={`${tx("Attendance QR code")}: ${shown.station}`} className="size-[min(64svh,88vw)] print:size-[14cm]" />
          {/* Both languages: nobody is signed in here. */}
          <div className="text-xl">
            <p lang="km">ស្កេនដើម្បីចុះវត្តមានចូល ឬចេញ</p>
            <p lang="en">Scan to check in or out</p>
          </div>
          {shown.refresh_seconds ? (
            <div key={`bar-${shown.code}`} aria-hidden className="h-1 w-48 overflow-hidden rounded-full bg-neutral-200">
              <div className="h-full origin-left animate-[qr-time_linear_forwards] bg-black" style={{ animationDuration: `${shown.refresh_seconds}s` }} />
            </div>
          ) : null}
        </>
      ) : problem ? null : <Spinner className="size-8" />}
      {problem ? <p role="alert" className="max-w-md text-red-700">{tx(problem)}</p> : null}
      {shown ? (
        <div className="absolute top-4 right-4 flex gap-2 print:hidden">
          <Button variant="ghost" className="text-black hover:bg-neutral-100 hover:text-black" onClick={() => void document.documentElement.requestFullscreen?.()}><Maximize className="size-4" />{tx("Full screen")}</Button>
          {shown.mode === "static" ? <Button variant="ghost" className="text-black hover:bg-neutral-100 hover:text-black" onClick={() => window.print()}><Printer className="size-4" />{tx("Print")}</Button> : null}
        </div>
      ) : null}
    </main>
  );
}
