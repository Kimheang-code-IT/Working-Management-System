import type { Metadata } from "next";
import { Suspense } from "react";

import { AttendanceRecordsPage } from "@/features/attendance/attendance-page";

export const metadata: Metadata = { title: "Attendance Records" };

export default function Page() {
  return (
    <Suspense>
      <AttendanceRecordsPage />
    </Suspense>
  );
}
