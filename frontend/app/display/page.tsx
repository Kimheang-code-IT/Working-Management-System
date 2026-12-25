import type { Metadata } from "next";
import { Suspense } from "react";

import { StationScreen } from "@/features/attendance/station-screen";

export const metadata: Metadata = { title: "Attendance QR" };

export default function Page() {
  return (
    <Suspense>
      <StationScreen />
    </Suspense>
  );
}
