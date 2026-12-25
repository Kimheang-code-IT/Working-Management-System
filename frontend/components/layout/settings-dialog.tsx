"use client";

import * as React from "react";
import { Bell, Globe, Palette, Settings, Shield, UserRound, X } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from "@/components/ui/sidebar";
import { AccountSection } from "@/components/settings/account-section";
import { AppearanceSection } from "@/components/settings/appearance-section";
import { NotificationsSection } from "@/components/settings/notifications-section";
import { ProfileSection } from "@/components/settings/profile-section";
import { RegionSection } from "@/components/settings/region-section";
import { SectionHeader } from "@/components/settings/shared";
import { useSettings } from "@/components/layout/settings";
import { WORKSPACE_SECTIONS } from "@/features/settings/workspace-sections";
import { useT, useText } from "@/lib/preferences";
import { useAccess } from "@/lib/session";
import { cn } from "@/lib/utils";

/**
 * All settings in one dialog, laid out like the shadcn block "sidebar-13": a menu on the left and a panel that scrolls on
 * its own. Everyone gets the personal group; the workspace group depends on the role.
 */

const PERSONAL = [
  { id: "profile", icon: UserRound },
  { id: "account", icon: Shield },
  { id: "appearance", icon: Palette },
  { id: "language", icon: Globe },
  { id: "notifications", icon: Bell },
] as const;

export function SettingsDialog() {
  const { setOpen, initialSection } = useSettings();
  const t = useT();
  const tx = useText();
  const { can } = useAccess();
  const workspace = WORKSPACE_SECTIONS.filter((s) => [s.permission].flat().some(can));
  const groups = [
    { label: tx("Personal"), items: PERSONAL.map(({ id, icon }) => ({ id: id as string, icon, label: t(`settings.${id}`) })) },
    { label: tx("Workspace"), items: workspace.map(({ id, icon, label }) => ({ id, icon, label: tx(label) })) },
  ].filter((group) => group.items.length);
  const sections = groups.flatMap((group) => group.items);
  const [chosen, setSection] = React.useState(initialSection);
  // An unknown section, or one this role can't see, falls back to the profile.
  const section = sections.some((s) => s.id === chosen) ? chosen : "profile";
  const shared = workspace.find((s) => s.id === section);
  // Unsaved profile edits (the only form with an explicit Save).
  const profileDirty = React.useRef(false);
  const [pending, setPending] = React.useState<{ kind: "close" } | { kind: "section"; to: string } | null>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);

  const label = (id: string) => sections.find((s) => s.id === id)?.label ?? id;

  const goTo = (to: string) => {
    if (to === section) return;
    if (profileDirty.current) {
      setPending({ kind: "section", to });
      return;
    }
    setSection(to);
    if (contentRef.current) contentRef.current.scrollTop = 0;
  };

  const requestClose = () => {
    if (profileDirty.current) {
      setPending({ kind: "close" });
      return;
    }
    setOpen(false);
  };

  const discard = () => {
    profileDirty.current = false;
    const next = pending;
    setPending(null);
    if (next?.kind === "section") setSection(next.to);
    else setOpen(false);
  };

  const content = shared ? (
    <>
      <SectionHeader
        title={tx(shared.label)}
        description={shared.fill ? undefined : tx(can("settings.manage") ? "These settings apply to everyone." : "You can see these settings but not change them.")}
      />
      {shared.content}
    </>
  ) :
    section === "profile" ? (
      <ProfileSection dirtyRef={profileDirty} />
    ) : section === "account" ? (
      <AccountSection />
    ) : section === "appearance" ? (
      <AppearanceSection />
    ) : section === "language" ? (
      <RegionSection />
    ) : (
      <NotificationsSection />
    );

  return (
    <>
      <Dialog open onOpenChange={(next) => (!next ? requestClose() : undefined)}>
        <DialogContent
          showCloseButton={false}
          className="flex h-[min(40rem,calc(100dvh-2rem))] flex-col overflow-hidden p-0 sm:max-w-[calc(100%-2rem)] md:max-w-205 lg:max-w-230"
        >
          <DialogTitle className="sr-only">{t("settings.title")}</DialogTitle>
          <DialogDescription className="sr-only">{t("settings.description")}</DialogDescription>
          <SidebarProvider className="min-h-0 flex-1 items-stretch">
            <Sidebar collapsible="none" className="hidden border-r md:flex">
              <SidebarHeader className="p-2">
                <div className="flex items-center gap-2 px-2 py-1 text-sm font-medium">
                  <Settings className="size-4" aria-hidden />
                  {t("settings.title")}
                </div>
              </SidebarHeader>
              <SidebarContent>
                {groups.map((group) => (
                  <SidebarGroup key={group.label}>
                    <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
                    <SidebarGroupContent>
                      <SidebarMenu aria-label={group.label}>
                        {group.items.map(({ id, icon: Icon, label }) => (
                          <SidebarMenuItem key={id}>
                            <SidebarMenuButton
                              isActive={section === id}
                              aria-current={section === id ? "page" : undefined}
                              onClick={() => goTo(id)}
                            >
                              <Icon aria-hidden />
                              <span>{label}</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        ))}
                      </SidebarMenu>
                    </SidebarGroupContent>
                  </SidebarGroup>
                ))}
              </SidebarContent>
            </Sidebar>
            <main className="flex min-h-0 min-w-0 flex-1 flex-col">
              <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
                {/* Small screens: the category menu becomes a select. */}
                <Select value={section} onValueChange={(v) => v && goTo(v)}>
                  <SelectTrigger className="md:hidden" size="sm" aria-label={t("settings.section")}>
                    <SelectValue>{(v: string) => label(v)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {groups.map((group) => (
                      <SelectGroup key={group.label}>
                        <SelectLabel>{group.label}</SelectLabel>
                        {group.items.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
                <Breadcrumb className="hidden md:flex">
                  <BreadcrumbList>
                    <BreadcrumbItem>{t("settings.title")}</BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                      <BreadcrumbPage>{label(section)}</BreadcrumbPage>
                    </BreadcrumbItem>
                  </BreadcrumbList>
                </Breadcrumb>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="ml-auto"
                  onClick={requestClose}
                  aria-label={t("common.close")}
                >
                  <X className="size-4" aria-hidden />
                </Button>
              </header>
              <div ref={contentRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-4 md:p-6">
                <div className={cn("w-full", shared && "flex flex-col gap-6", shared?.fill ? "min-h-0 flex-1 gap-4" : "mx-auto max-w-2xl")}>{content}</div>
              </div>
            </main>
          </SidebarProvider>
        </DialogContent>
      </Dialog>

      <AlertDialog open={pending !== null} onOpenChange={(open) => (!open ? setPending(null) : undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("settings.discardTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("settings.discardBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("settings.keepEditing")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={discard}>
              {t("settings.discard")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
