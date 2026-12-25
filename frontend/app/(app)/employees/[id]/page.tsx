import type { Metadata } from "next";
import { Suspense } from "react";

import { EmployeeDetail } from "@/features/employees/employee-detail";

export const metadata: Metadata = { title: "Employee" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <EmployeeDetail key={id} id={id} />
    </Suspense>
  );
}
