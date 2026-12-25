import { Classic } from "@/components/classic"

/**
 * App-wide loading indicator — the Loading UI "classic" spinner
 * (`npx shadcn add @loading-ui/classic`). Kept under the shadcn `Spinner`
 * name so every existing import keeps working.
 */
function Spinner({ className, ...props }: React.ComponentProps<typeof Classic>) {
  return <Classic data-slot="spinner" className={className ?? "size-4"} {...props} />
}

export { Spinner }
