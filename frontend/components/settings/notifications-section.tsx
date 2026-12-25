"use client";

import { RUNTIME } from "@/lib/config/runtime";
import * as React from "react";
import { Lock } from "lucide-react";

import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PrefsGate, SectionHeader, UnsupportedNote, useSavePreference } from "@/components/settings/shared";
import { usePreferences, useT } from "@/lib/preferences";
import {
  NOTIFICATION_RULES,
  NOTIFICATION_TOPICS,
  type NotificationChannel,
  type NotificationTopic,
} from "@/lib/preferences-schema";

const CHANNELS: NotificationChannel[] = ["inApp", "email"];

const TOPIC_HINT: Record<NotificationTopic, string> = {
  ocr_completed: "When a document finishes processing.",
  ocr_failed: "When OCR fails and needs a retry.",
  document_shared: "When someone shares a document with you.",
  usage_limit: "When the workspace nears its plan limits.",
  subscription_renewal: "Before the subscription renews. Email is required for billing notices.",
  payment: "Receipts and failed payments. Email is required for billing notices.",
  api_usage: "API key activity and unusual request volumes.",
  security: "New sign-ins and account changes. Always on.",
  product: "New features and changes to SmartOCR.",
};

export function NotificationsSection() {
  return (
    <PrefsGate>
      <NotificationsForm />
    </PrefsGate>
  );
}

function NotificationsForm() {
  const t = useT();
  const { prefs } = usePreferences();
  const save = useSavePreference();

  return (
    <div className="flex flex-col gap-5">
      <SectionHeader title={t("settings.notifications")} description={t("settings.autosave")} />

      <div className="overflow-hidden rounded-lg border">
        <table className="w-full text-sm">
          <caption className="sr-only">{t("settings.notifications")}</caption>
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 text-left font-medium">
                {t("notifications.topic")}
              </th>
              {CHANNELS.map((channel) => (
                <th key={channel} scope="col" className="w-24 px-3 py-2 text-center font-medium">
                  {t(`notifications.${channel}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {NOTIFICATION_TOPICS.map((topic) => {
              const rule = NOTIFICATION_RULES[topic];
              const label = t(`notifications.${topic}`);
              return (
                <tr key={topic}>
                  <th scope="row" className="px-3 py-2.5 text-left font-normal">
                    <div className="font-medium">{label}</div>
                    <div className="text-xs text-muted-foreground">{TOPIC_HINT[topic]}</div>
                  </th>
                  {CHANNELS.map((channel) => {
                    const locked = rule.locked.includes(channel);
                    const id = `notify-${topic}-${channel}`;
                    const control = (
                      <Switch
                        id={id}
                        checked={prefs.notifications[topic][channel]}
                        disabled={locked}
                        aria-label={`${label}: ${t(`notifications.${channel}`)}${locked ? ` (${t("notifications.required")})` : ""}`}
                        onCheckedChange={(checked) => void save({ notifications: { [topic]: { [channel]: checked } } })}
                      />
                    );
                    return (
                      <td key={channel} className="px-3 py-2.5 text-center">
                        {locked ? (
                          <Tooltip>
                            <TooltipTrigger render={<span className="inline-flex items-center gap-1" />}>
                              {control}
                              <Lock className="size-3 text-muted-foreground" aria-hidden />
                            </TooltipTrigger>
                            <TooltipContent>{t("notifications.required")}</TooltipContent>
                          </Tooltip>
                        ) : (
                          control
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {RUNTIME.mode === "mock" ? (
        <UnsupportedNote>
          In-app choices apply right away. Email notifications aren&apos;t sent yet; your choices are saved for when they are.
        </UnsupportedNote>
      ) : null}
    </div>
  );
}
