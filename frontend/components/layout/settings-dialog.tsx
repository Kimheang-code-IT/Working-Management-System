"use client";

import * as React from "react";
import { Bell, CodeXml, Database, File, Globe, Palette, Settings, Shield, UserRound, X } from "lucide-react";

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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from "@/components/ui/sidebar";
import { AccountSection } from "@/components/settings/account-section";
import { AppearanceSection } from "@/components/settings/appearance-section";
import { DeveloperSection } from "@/components/settings/developer-section";
import { DocumentsSection } from "@/components/settings/documents-section";
import { NotificationsSection } from "@/components/settings/notifications-section";
import { PrivacySection } from "@/components/settings/privacy-section";
import { ProfileSection } from "@/components/settings/profile-section";
import { RegionSection } from "@/components/settings/region-section";
import { useSettings } from "@/components/layout/settings";
import { useT } from "@/lib/preferences";

/**
 * Personal Settings dialog (sidebar-13 pattern): a left menu with the eight
 * categories and a right panel that scrolls on its own. Opened from the
 * sidebar and the profile menu; there is no settings route. Platform
 * settings live under /admin/settings, workspace settings on their pages.
 *
 * Each section loads its own data and shows a skeleton, then content or an
 * error with Try again — the dialog never waits on a single global load,
 * and the close button always works.
 */

const SECTIONS = [
  { id: "profile", icon: UserRound },
  { id: "account", icon: Shield },
  { id: "appearance", icon: Palette },
  { id: "language", icon: Globe },
  { id: "notifications", icon: Bell },
  { id: "documents", icon: File },
  { id: "developer", icon: CodeXml },
  { id: "privacy", icon: Database },
] as const;

export type SettingsSectionId = (typeof SECTIONS)[number]["id"];

const isSection = (value: string): value is SettingsSectionId => SECTIONS.some((s) => s.id === value);

export function SettingsDialog() {
  const { setOpen, initialSection } = useSettings();
  const t = useT();
  const [section, setSection] = React.useState<SettingsSectionId>(isSection(initialSection) ? initialSection : "profile");
  // Unsaved profile edits (the only form with an explicit Save).
  const profileDirty = React.useRef(false);
  const [pending, setPending] = React.useState<{ kind: "close" } | { kind: "section"; to: SettingsSectionId } | null>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);

  const label = (id: SettingsSectionId) => t(`settings.${id}`);

  const goTo = (to: SettingsSectionId) => {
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

  const content =
    section === "profile" ? (
      <ProfileSection dirtyRef={profileDirty} />
    ) : section === "account" ? (
      <AccountSection onOpenSection={goTo} />
    ) : section === "appearance" ? (
      <AppearanceSection />
    ) : section === "language" ? (
      <RegionSection />
    ) : section === "notifications" ? (
      <NotificationsSection />
    ) : section === "documents" ? (
      <DocumentsSection />
    ) : section === "developer" ? (
      <DeveloperSection onNavigate={() => setOpen(false)} />
    ) : (
      <PrivacySection />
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
                <SidebarGroup>
                  <SidebarGroupContent>
                    <SidebarMenu aria-label={t("settings.section")}>
                      {SECTIONS.map(({ id, icon: Icon }) => (
                        <SidebarMenuItem key={id}>
                          <SidebarMenuButton
                            isActive={section === id}
                            aria-current={section === id ? "page" : undefined}
                            onClick={() => goTo(id)}
                          >
                            <Icon aria-hidden />
                            <span>{label(id)}</span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      ))}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              </SidebarContent>
            </Sidebar>
            <main className="flex min-h-0 min-w-0 flex-1 flex-col">
              <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
                {/* Small screens: the category menu becomes a select. */}
                <Select value={section} onValueChange={(v) => v && goTo(v as SettingsSectionId)}>
                  <SelectTrigger className="md:hidden" size="sm" aria-label={t("settings.section")}>
                    <SelectValue>{(v: SettingsSectionId) => label(v)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {SECTIONS.map(({ id }) => (
                      <SelectItem key={id} value={id}>
                        {label(id)}
                      </SelectItem>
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
              <div ref={contentRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 md:p-6">
                <div className="mx-auto max-w-2xl">{content}</div>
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
