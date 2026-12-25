"use client";

import * as React from "react";
import { createPortal } from "react-dom";

import { useText } from "@/lib/preferences";

type Slots = { tools: HTMLElement | null; tabs: HTMLElement | null };
type Slot = { slots: Slots; setTools: (el: HTMLElement | null) => void; setTabs: (el: HTMLElement | null) => void };

/** undefined: not on a page (a dialog); null slots: the header isn't on screen yet. */
const HeaderSlots = React.createContext<Slot | undefined>(undefined);

/** Provided by AppPageLayout. */
export function PageHeaderProvider({ children }: { children: React.ReactNode }) {
  const [tools, setTools] = React.useState<HTMLElement | null>(null);
  const [tabs, setTabs] = React.useState<HTMLElement | null>(null);
  const value = React.useMemo(() => ({ slots: { tools, tabs }, setTools, setTabs }), [tools, tabs]);
  return <HeaderSlots.Provider value={value}>{children}</HeaderSlots.Provider>;
}

/**
 * Shows a list's search, filters and buttons in the page header, whichever tab or component they belong to. In a dialog
 * they stay above the list.
 */
export function PageTools({ children }: { children: React.ReactNode }) {
  const header = React.useContext(HeaderSlots);
  if (!header) return <div className="flex flex-wrap items-center gap-2 pb-3">{children}</div>;
  return header.slots.tools ? createPortal(children, header.slots.tools) : null;
}

/** Shows a page's tab list beside its title. Goes inside <Tabs>, around <TabsList>. */
export function PageTabs({ children }: { children: React.ReactNode }) {
  const slot = React.useContext(HeaderSlots)?.slots.tabs;
  if (!slot) return null;
  // The tab styles look for their <Tabs> element, which isn't around them here.
  return createPortal(
    <div data-orientation="horizontal" data-horizontal="" className="group/tabs contents *:no-scrollbar *:max-w-full *:justify-start *:overflow-x-auto *:overflow-y-hidden **:data-[slot=tabs-trigger]:after:hidden">{children}</div>,
    slot,
  );
}

/**
 * Page title row used inside AppPageLayout: title and tabs on the left; search, filters and buttons on the right. The
 * right side wraps when there are many. Below `lg` it goes under the title.
 */
export type PageHeaderProps = {
  title: React.ReactNode;
  /** Short state of the open record, beside its title. */
  status?: React.ReactNode;
  /** Buttons after the search and filters. */
  actions?: React.ReactNode;
};

export function PageHeader({ title, status, actions }: PageHeaderProps) {
  const tx = useText();
  const header = React.useContext(HeaderSlots);
  return (
    <div className="flex flex-col gap-x-6 gap-y-3 pb-4 lg:flex-row lg:items-start">
      <div className="flex min-h-9 min-w-0 flex-wrap items-center gap-x-4 gap-y-2 lg:max-w-3/5 lg:shrink-0">
        <h1 className="min-w-0 text-lg font-semibold tracking-tight">{tx(title)}</h1>
        {status}
        <div ref={header?.setTabs} className="contents" />
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 not-has-[>:not(:empty)]:hidden lg:flex-1 lg:justify-end lg:**:data-list-search:w-44">
        <div ref={header?.setTools} className="contents" />
        {actions}
      </div>
    </div>
  );
}
