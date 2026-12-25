import type { Metadata } from "next";
import { Suspense } from "react";

import { DocumentsPage } from "@/features/documents/documents-page";
import { LoadingState } from "@/components/shared/states";

export const metadata: Metadata = { title: "Documents" };

export default function Page() {
  return (
    <Suspense fallback={<LoadingState label="Loading documents…" />}>
      <DocumentsPage />
    </Suspense>
  );
}
