"use client";

import * as React from "react";

import { ErrorState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";

/** Shown by every error.tsx: the rest of the app keeps working. */
export function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  React.useEffect(() => console.error(error), [error]);
  return (
    <div className="flex min-h-[60vh] flex-1 flex-col items-center justify-center p-6">
      <h1 className="sr-only">Error</h1>
      <ErrorState
        message={`This page couldn't be shown.${error.digest ? ` Reference: ${error.digest}` : ""}`}
        action={<Button onClick={reset}>Try again</Button>}
      />
    </div>
  );
}
