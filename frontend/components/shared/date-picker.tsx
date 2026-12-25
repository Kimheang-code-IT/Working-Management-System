"use client";

import * as React from "react";
import { CalendarDays } from "lucide-react";
import { km } from "react-day-picker/locale/km";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDay, getRegionFormat, todayIn } from "@/lib/formatters";
import { usePreferences, useText } from "@/lib/preferences";
import { cn } from "@/lib/utils";

/** "2026-01-31" as that day on this computer's calendar, and back. Never goes through a time zone. */
const toDate = (day: string) => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const toDay = (date: Date) => [String(date.getFullYear()).padStart(4, "0"), ...[date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0"))].join("-");

type DatePickerProps = Omit<React.ComponentProps<typeof PopoverTrigger>, "value" | "onChange" | "children"> & {
  /** "2026-01-31", or empty. */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Text before the date, as in the other filters. */
  prefix?: string;
  /** Without it the date can be cleared. */
  required?: boolean;
};

/** The shadcn date picker: a calendar in a popover. */
export function DatePicker({ value, onChange, placeholder = "Pick a date", prefix, required, className, ...props }: DatePickerProps) {
  const tx = useText();
  const { locale } = usePreferences().prefs.region;
  const [open, setOpen] = React.useState(false);
  const today = toDate(todayIn(getRegionFormat().timezone));
  const selected = value ? toDate(value) : undefined;
  const pick = (next: string) => {
    onChange(next);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        // A combobox is announced with its label and its value; a plain button only with its label.
        role="combobox"
        aria-required={required}
        className={cn(
          "flex h-9 w-fit items-center justify-between gap-1.5 rounded-2xl border border-transparent bg-input/50 px-3 py-2 text-sm whitespace-nowrap outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20",
          className,
        )}
        {...props}
      >
        {prefix ? <span className="text-muted-foreground">{tx(prefix)}</span> : null}
        <span className={cn(!value && !prefix && "text-muted-foreground")}>{value ? formatDay(value) : tx(placeholder)}</span>
        <CalendarDays aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto gap-0 p-0" aria-label={tx("Pick a date")}>
        <Calendar
          mode="single"
          required
          autoFocus
          captionLayout="dropdown"
          locale={locale === "km" ? km : undefined}
          today={today}
          startMonth={new Date(today.getFullYear() - 70, 0)}
          endMonth={new Date(today.getFullYear() + 10, 11)}
          defaultMonth={selected ?? today}
          selected={selected}
          onSelect={(date: Date) => pick(toDay(date))}
        />
        <div className="flex justify-between border-t p-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => pick(toDay(today))}>{tx("Today")}</Button>
          {value && !required ? <Button type="button" variant="ghost" size="sm" onClick={() => pick("")}>{tx("Clear")}</Button> : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
