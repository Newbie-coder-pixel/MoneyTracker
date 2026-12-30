import { TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'

/** The yellow box for something worth knowing before going on; it never blocks saving by itself. */
export function WarningNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-[13px] text-warning">
      <TriangleAlert className="size-4 shrink-0" aria-hidden="true" /> <span className="min-w-0">{children}</span>
    </p>
  )
}
