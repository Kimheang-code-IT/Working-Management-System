import type { Metadata } from "next";
import { Suspense } from "react";

import { MyAttendancePage } from "@/features/attendance/attendance-page";

export const metadata: Metadata = { title: "My Attendance" };

export default function Page() {
  return (
    <Suspense>
      <MyAttendancePage />
    </Suspense>
  );
}
