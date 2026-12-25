"use client";

import { PrefsGate, SectionHeader, SettingGroup, SettingRow, useSavePreference } from "@/components/settings/shared";
import { TelegramAccountRow } from "@/components/settings/telegram-account";
import { Switch } from "@/components/ui/switch";
import { NOTIFICATION_LABEL } from "@/lib/labels";
import { usePreferences, useT, useText } from "@/lib/preferences";
import { NOTIFICATION_TYPES } from "@/lib/preferences-schema";

export function NotificationsSection() {
  return (
    <PrefsGate>
      <NotificationsForm />
    </PrefsGate>
  );
}

function NotificationsForm() {
  const t = useT();
  const tx = useText();
  const { prefs } = usePreferences();
  const save = useSavePreference();
  return (
    <div className="flex flex-col gap-5">
      <SectionHeader title={t("settings.notifications")} description={t("settings.autosave")} />
      <SettingGroup>
        {NOTIFICATION_TYPES.map((type) => (
          <SettingRow key={type} label={tx(NOTIFICATION_LABEL[type].label)} description={tx(NOTIFICATION_LABEL[type].hint)} htmlFor={`notify-${type}`}>
            <Switch id={`notify-${type}`} checked={prefs.notifications[type]} onCheckedChange={(checked) => void save({ notifications: { [type]: checked } })} />
          </SettingRow>
        ))}
      </SettingGroup>
      <TelegramAccountRow />
    </div>
  );
}
