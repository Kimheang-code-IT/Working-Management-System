"use client";

import * as React from "react";
import { Camera, Trash2 } from "lucide-react";

import { SettingGroup } from "@/components/settings/shared";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useAction } from "@/lib/api/api-client";
import { resizeAvatar } from "@/lib/avatar";
import { useT } from "@/lib/preferences";

/** Square picture with upload and remove: the profile photo and the workspace logo. */
export function ImageRow({ image, fallback, title, onChange }: { image: string | null; fallback: string; title: string; onChange: (image: string | null) => Promise<void> }) {
  const t = useT();
  const input = React.useRef<HTMLInputElement>(null);
  const { pending, run } = useAction();
  return (
    <SettingGroup>
      <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
        <Avatar className="size-16">
          {image ? <AvatarImage src={image} alt="" /> : null}
          <AvatarFallback className="text-lg">{fallback}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{title}</p>
          <p className="text-xs text-muted-foreground">{t("profile.photoHint")}</p>
        </div>
        <div className="flex gap-2">
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void run(async () => onChange(await resizeAvatar(file)));
            }}
          />
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => input.current?.click()}>
            {pending ? <Spinner className="size-4" /> : <Camera className="size-4" aria-hidden />}
            {image ? t("profile.change") : t("profile.upload")}
          </Button>
          {image ? (
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => void run(() => onChange(null))}>
              <Trash2 className="size-4" aria-hidden />
              {t("profile.removePhoto")}
            </Button>
          ) : null}
        </div>
      </div>
    </SettingGroup>
  );
}
