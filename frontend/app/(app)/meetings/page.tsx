import type { Metadata } from "next";
import { Suspense } from "react";

import { MeetingsPage } from "@/features/meetings/meetings-page";

export const metadata: Metadata = { title: "Meetings" };

export default function Page() {
  return (
    <Suspense>
      <MeetingsPage />
    </Suspense>
  );
}
