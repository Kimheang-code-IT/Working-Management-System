"use client";

import * as React from "react";

import type { Dashboard } from "@/lib/api/types";
import { formatDay } from "@/lib/formatters";
import { useText } from "@/lib/preferences";
import { cn } from "@/lib/utils";

type Day = NonNullable<Dashboard["attendance"]>["week"][number];

/** Top to bottom of each column. Status colours always come with their name. */
const SERIES = [
  { key: "absent", label: "Absent", color: "#dc3c3d" },
  { key: "late", label: "Late", color: "#fbb315" },
  { key: "present", label: "On time", color: "#0aac23" },
] as const;

const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });

/** People on time, late and absent on the last working days. */
export function AttendanceChart({ days }: { days: Day[] }) {
  const tx = useText();
  const [active, setActive] = React.useState<string | null>(null);
  const top = Math.max(1, ...days.map((d) => d.present + d.late + d.absent));
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {[...SERIES].reverse().map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: s.color }} />
            {tx(s.label)}
          </span>
        ))}
      </figcaption>
      <div aria-hidden className="relative flex h-44 pl-7">
        {[...new Set([top, Math.round(top / 2), 0])].map((tick) => (
          <span key={tick} className="absolute right-0 left-0 border-t border-border text-[11px] text-muted-foreground tabular-nums" style={{ bottom: `${20 + (tick / top) * 146}px` }}>
            <span className="absolute -top-2 left-0 bg-background pr-1">{tick}</span>
          </span>
        ))}
        {days.map((day) => (
          <div key={day.date} className="relative flex flex-1 flex-col items-center justify-end" onMouseEnter={() => setActive(day.date)} onMouseLeave={() => setActive(null)}>
            <div className={cn("flex w-6 flex-col gap-0.5 transition-opacity", active && active !== day.date && "opacity-50")}>
              {SERIES.filter((s) => day[s.key]).map((s, i) => (
                <span key={s.key} className={cn(i === 0 && "rounded-t")} style={{ background: s.color, height: `${(day[s.key] / top) * 146 - (i ? 2 : 0)}px` }} />
              ))}
            </div>
            <span className="flex h-5 items-end text-[11px] text-muted-foreground">{tx(weekday.format(new Date(`${day.date}T00:00:00Z`)))}</span>
            {active === day.date ? (
              <div className="pointer-events-none absolute bottom-full z-10 -mb-8 rounded-lg border bg-popover px-3 py-2 text-xs whitespace-nowrap shadow-md">
                <p className="font-medium">{formatDay(day.date)}</p>
                {[...SERIES].reverse().map((s) => (
                  <p key={s.key} className="mt-1 flex items-center gap-1.5">
                    <span className="size-2 rounded-[2px]" style={{ background: s.color }} />
                    <span className="text-muted-foreground">{tx(s.label)}</span>
                    <span className="ml-auto pl-3 tabular-nums">{day[s.key]}</span>
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <table className="sr-only">
        <caption>{tx("Attendance on the last working days")}</caption>
        <thead>
          <tr>
            <th>{tx("Date")}</th>
            {SERIES.map((s) => <th key={s.key}>{tx(s.label)}</th>)}
          </tr>
        </thead>
        <tbody>
          {days.map((day) => (
            <tr key={day.date}>
              <th>{formatDay(day.date)}</th>
              {SERIES.map((s) => <td key={s.key}>{day[s.key]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
