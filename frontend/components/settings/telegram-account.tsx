"use client";

import * as React from "react";

import { SettingGroup, SettingRow } from "@/components/settings/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { api, lookForNews, useAction, useQuery } from "@/lib/api/api-client";
import type { TelegramAccount } from "@/lib/api/types";
import { formatTime } from "@/lib/formatters";
import { useText } from "@/lib/preferences";

/** Links a person's own Telegram account, so their notifications also arrive there. Hidden while Telegram isn't set up. */
export function TelegramAccountRow() {
  const tx = useText();
  const { run, pending } = useAction();
  const { data } = useQuery<TelegramAccount>("/telegram/account");
  const [link, setLink] = React.useState<{ url: string; expires_at: string } | null>(null);
  const waiting = !!link && !data?.linked;
  React.useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(lookForNews, 4000);
    return () => clearInterval(timer);
  }, [waiting]);
  if (!data || (!data.available && !data.linked)) return null;
  const create = () => void run(async () => setLink(await api.post<{ url: string; expires_at: string }>("/telegram/account/link")));
  const description = data.blocked
    ? "You blocked the bot. Unblock it in Telegram and link your account again."
    : data.linked
      ? "Your notifications also arrive in Telegram, without private details."
      : "Get your notifications in Telegram too. Open the link and press Start.";
  return (
    <SettingGroup title="Telegram">
      <SettingRow label={data.linked ? `${tx("Linked")}${data.username ? `: @${data.username}` : ""}` : tx("Your Telegram account")} description={<>{tx(description)}{waiting ? ` ${tx("The link works once, until")} ${formatTime(link.expires_at)}.` : null}</>}>
        {waiting ? <a className={buttonVariants({ size: "sm" })} href={link.url} target="_blank" rel="noopener noreferrer">{tx("Open Telegram")}</a> : null}
        {!waiting && (!data.linked || data.blocked) ? <Button size="sm" variant="outline" disabled={pending || !data.available} onClick={create}>{tx("Link account")}</Button> : null}
        {data.linked ? <Button size="sm" variant="ghost" disabled={pending} onClick={() => void run(async () => { await api.delete("/telegram/account"); setLink(null); })}>{tx("Unlink")}</Button> : null}
      </SettingRow>
    </SettingGroup>
  );
}
