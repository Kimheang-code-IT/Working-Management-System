import type { Metadata } from "next";
import { Suspense } from "react";

import { OpenSettings } from "@/features/settings/open-settings";

export const metadata: Metadata = { title: "Settings" };

export default function Page() {
  return (
    <Suspense>
      <OpenSettings />
    </Suspense>
  );
}
