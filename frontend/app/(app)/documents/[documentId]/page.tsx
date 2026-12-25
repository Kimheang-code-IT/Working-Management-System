import type { Metadata } from "next";

import { DocumentDetail } from "@/features/documents/document-detail";

export const metadata: Metadata = { title: "Document" };

export default async function Page({
  params,
}: {
  params: Promise<{ documentId: string }>;
}) {
  const { documentId } = await params;
  return <DocumentDetail documentId={documentId} />;
}
