"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ListFilter, X } from "lucide-react";
import { OCR_STATUS_LABEL } from "@/lib/formatters";
import type { FileBrowserQuery, OcrStatus } from "@/lib/types";
import type { DocumentTypeFilter } from "@/lib/types";

/**
 * Documents filter popover (extracted from the original documents toolbar;
 * now used as a DataTable `filters` slot). Type/Owner/Source/Status/Modified
 * compose together and are resettable (spec §8).
 */

export type DocumentsFilterState = {
  type?: DocumentTypeFilter;
  ownerId?: string;
  source?: FileBrowserQuery["source"];
  ocrStatus?: OcrStatus;
  modified: "any" | "today" | "week" | "month";
};

const TYPE_OPTIONS: { value: DocumentTypeFilter | "all"; label: string }[] = [
  { value: "all", label: "All types" },
  { value: "pdf", label: "PDF" },
  { value: "image", label: "Images" },
  { value: "text", label: "Text" },
  { value: "spreadsheet", label: "Spreadsheets" },
  { value: "folder", label: "Folders" },
];

const STATUS_OPTIONS: { value: OcrStatus | "all"; label: string }[] = [
  { value: "all", label: "Any OCR status" },
  { value: "not_processed", label: OCR_STATUS_LABEL.not_processed },
  { value: "queued", label: OCR_STATUS_LABEL.queued },
  { value: "processing", label: OCR_STATUS_LABEL.processing },
  { value: "needs_review", label: OCR_STATUS_LABEL.needs_review },
  { value: "completed", label: OCR_STATUS_LABEL.completed },
  { value: "failed", label: OCR_STATUS_LABEL.failed },
];

export function DocumentsFilterMenu({
  filters,
  onFiltersChange,
  owners,
  activeFilterCount,
}: {
  filters: DocumentsFilterState;
  onFiltersChange: (next: DocumentsFilterState) => void;
  owners: { id: string; name: string }[];
  activeFilterCount: number;
}) {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="outline" size="sm" aria-label="Filters">
            <ListFilter className="size-4" />
            <span className="hidden sm:inline">Filters</span>
            {activeFilterCount > 0 ? (
              <span className="rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">
                {activeFilterCount}
              </span>
            ) : null}
          </Button>
        }
      />
      <PopoverContent align="start" className="w-72">
        <PopoverTitle className="text-sm font-medium">Filters</PopoverTitle>
        <div className="grid gap-3">
          <label className="grid gap-1.5 text-xs">
            <span className="text-muted-foreground">Type</span>
            <Select
              items={TYPE_OPTIONS}
              value={filters.type ?? "all"}
              onValueChange={(v) =>
                onFiltersChange({ ...filters, type: v && v !== "all" ? (v as DocumentTypeFilter) : undefined })
              }
            >
              <SelectTrigger className="w-full" aria-label="Filter by type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TYPE_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <label className="grid gap-1.5 text-xs">
            <span className="text-muted-foreground">Owner</span>
            <Select
              items={{ all: "Anyone", ...Object.fromEntries(owners.map((o) => [o.id, o.name])) }}
              value={filters.ownerId ?? "all"}
              onValueChange={(v) =>
                onFiltersChange({ ...filters, ownerId: v && v !== "all" ? v : undefined })
              }
            >
              <SelectTrigger className="w-full" aria-label="Filter by owner">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Anyone</SelectItem>
                {owners.map((owner) => (
                  <SelectItem key={owner.id} value={owner.id}>
                    {owner.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <label className="grid gap-1.5 text-xs">
            <span className="text-muted-foreground">Source</span>
            <Select
              items={{ all: "Any source", demo: "Library", upload: "Uploaded", api: "API" }}
              value={filters.source ?? "all"}
              onValueChange={(v) =>
                onFiltersChange({
                  ...filters,
                  source: v && v !== "all" ? (v as FileBrowserQuery["source"]) : undefined,
                })
              }
            >
              <SelectTrigger className="w-full" aria-label="Filter by source">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any source</SelectItem>
                <SelectItem value="demo">Library</SelectItem>
                <SelectItem value="upload">Uploaded</SelectItem>
                <SelectItem value="api">API</SelectItem>
              </SelectContent>
            </Select>
          </label>

          <label className="grid gap-1.5 text-xs">
            <span className="text-muted-foreground">OCR status</span>
            <Select
              items={STATUS_OPTIONS}
              value={filters.ocrStatus ?? "all"}
              onValueChange={(v) =>
                onFiltersChange({ ...filters, ocrStatus: v && v !== "all" ? (v as OcrStatus) : undefined })
              }
            >
              <SelectTrigger className="w-full" aria-label="Filter by OCR status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <label className="grid gap-1.5 text-xs">
            <span className="text-muted-foreground">Modified</span>
            <Select
              items={{ any: "Any time", today: "Today", week: "Last 7 days", month: "Last 30 days" }}
              value={filters.modified}
              onValueChange={(v) =>
                onFiltersChange({ ...filters, modified: (v ?? "any") as DocumentsFilterState["modified"] })
              }
            >
              <SelectTrigger className="w-full" aria-label="Filter by modified date">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Any time</SelectItem>
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="week">Last 7 days</SelectItem>
                <SelectItem value="month">Last 30 days</SelectItem>
              </SelectContent>
            </Select>
          </label>

          <Button variant="ghost" size="sm" onClick={() => onFiltersChange({ modified: "any" })}>
            <X className="size-4" />
            Clear filters
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

