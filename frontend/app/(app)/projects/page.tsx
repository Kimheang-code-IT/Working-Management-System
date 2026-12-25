import type { Metadata } from "next";
import { Suspense } from "react";

import { ProjectsPage } from "@/features/projects/projects-page";

export const metadata: Metadata = { title: "All Projects" };

export default function Page() {
  return (
    <Suspense>
      <ProjectsPage />
    </Suspense>
  );
}
