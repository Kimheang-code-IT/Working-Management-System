import { Suspense } from "react";

import { DocumentsPage } from "@/features/documents/documents-page";
import { LoadingState } from "@/components/shared/states";

export default function Page() {
  return (
    <Suspense fallback={<LoadingState label="Loading documents…" />}>
      <DocumentsPage />
    </Suspense>
  );
}
