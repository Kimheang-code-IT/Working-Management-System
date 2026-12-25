"use client";

import { useRouter } from "next/navigation";

import { PageTabs } from "@/components/shared/page-header";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ROUTES } from "@/lib/config/env";
import { useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";

type Tab = "scan" | "mine" | "records" | "stations";

/** The attendance pages this person can use. Each has its own address, so a phone can keep "Scan QR" as a bookmark. */
export function AttendanceTabs({ current }: { current: Tab }) {
  const tx = useText();
  const router = useRouter();
  const { can, scope, employeeId } = useAccess();
  const all: { id: Tab; label: string; href: string; shown: boolean }[] = [
    { id: "scan", label: "Scan QR", href: ROUTES.attendanceScan, shown: !!employeeId && can("attendance.create") },
    { id: "mine", label: "My attendance", href: ROUTES.attendance, shown: !!employeeId },
    { id: "records", label: "Records", href: ROUTES.attendanceRecords, shown: scope("attendance.view") !== "own" },
    { id: "stations", label: "QR stations", href: ROUTES.attendanceStations, shown: can("attendance.manage") },
  ];
  const tabs = all.filter((tab) => tab.shown);
  return (
    <Tabs value={current} onValueChange={(id) => router.push(all.find((tab) => tab.id === id)!.href)} className="contents">
      <PageTabs>
        <TabsList>
          {tabs.map((tab) => <TabsTrigger key={tab.id} value={tab.id}>{tx(tab.label)}</TabsTrigger>)}
        </TabsList>
      </PageTabs>
    </Tabs>
  );
}
