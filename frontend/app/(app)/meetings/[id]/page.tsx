import type { Metadata } from "next";
import { Suspense } from "react";

import { MeetingDetail } from "@/features/meetings/meeting-detail";

export const metadata: Metadata = { title: "Meeting" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <MeetingDetail key={id} id={id} />
    </Suspense>
  );
}
