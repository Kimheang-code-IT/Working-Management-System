import type { Metadata } from "next";
import { Suspense } from "react";

import { ProjectDetail } from "@/features/projects/project-detail";

export const metadata: Metadata = { title: "Project" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <ProjectDetail key={id} id={id} />
    </Suspense>
  );
}
