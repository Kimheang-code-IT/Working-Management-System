/** The product mark: a checked task list. Same drawing as app/icon.svg. */
export function BrandIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="currentColor" />
      <g fill="none" className="stroke-white dark:stroke-black" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
        <path d="m15 22 4 4 8-9M15 42l4 4 8-9" />
        <path d="M36 22h14M36 42h14" />
      </g>
    </svg>
  )
}
