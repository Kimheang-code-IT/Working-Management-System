import type { Metadata } from "next";
import { Suspense } from "react";

import { RequestsPage } from "@/features/requests/requests-page";

export const metadata: Metadata = { title: "Leave & Permission" };

export default function Page() {
  return (
    <Suspense>
      <RequestsPage />
    </Suspense>
  );
}
