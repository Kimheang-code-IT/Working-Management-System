import { Spinner } from "@/components/ui/spinner"

/** Shown by Next.js while any page in the app is loading. */
export default function Loading() {
  return (
    <div className="flex min-h-[60vh] flex-1 items-center justify-center text-muted-foreground">
      <Spinner className="size-6" />
    </div>
  )
}
