import type { Metadata } from "next";
import { Suspense } from "react";

import { EmployeesPage } from "@/features/employees/employees-page";

export const metadata: Metadata = { title: "Employee List" };

export default function Page() {
  return (
    <Suspense>
      <EmployeesPage />
    </Suspense>
  );
}
