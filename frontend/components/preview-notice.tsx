import { FieldDescription } from "@/components/ui/field";
import { RUNTIME } from "@/lib/config/runtime";

/**
 * Shown on login and sign-up while there is no server (demo mode): passwords
 * aren't checked and everything stays in the visitor's browser. Disappears by
 * itself once the app runs against the real API.
 */
export function PreviewNotice() {
  if (!RUNTIME.demoAuth) return null;
  return (
    <FieldDescription className="px-4 text-center text-xs text-foreground/70">
      Preview release: your work is saved in this browser only. Please don&apos;t use a real password or upload
      confidential documents.
    </FieldDescription>
  );
}
