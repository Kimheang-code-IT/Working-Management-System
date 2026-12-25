import type { Metadata } from "next";
import { Suspense } from "react";

import { StationsPage } from "@/features/attendance/stations-page";

export const metadata: Metadata = { title: "QR Stations" };

export default function Page() {
  return (
    <Suspense>
      <StationsPage />
    </Suspense>
  );
}
