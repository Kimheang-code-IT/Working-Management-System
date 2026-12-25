import { FieldDescription } from "@/components/ui/field";
import { RUNTIME } from "@/lib/config/runtime";

/**
 * Shown on the login page while the app runs on sample data: passwords aren't checked and everything stays in this
 * browser. Disappears by itself once the app runs against the real API.
 */
export function PreviewNotice() {
  if (!RUNTIME.demoAuth) return null;
  return (
    <FieldDescription className="px-4 text-center text-xs text-foreground/70">
      Sample data, saved in this browser only. Sign in as sokha@example.com (admin), sreymom@example.com (manager) or
      bopha@example.com (employee) with any password of 8 or more characters.
    </FieldDescription>
  );
}
