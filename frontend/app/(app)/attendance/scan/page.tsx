import type { Metadata } from "next";
import { Suspense } from "react";

import { ScanPage } from "@/features/attendance/scan-page";

export const metadata: Metadata = { title: "Scan QR" };

export default function Page() {
  return (
    <Suspense>
      <ScanPage />
    </Suspense>
  );
}
