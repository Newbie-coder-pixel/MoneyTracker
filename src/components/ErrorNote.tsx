import type { ReactNode } from 'react'

/** The red box for something that went wrong or can't be done. */
export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-xl border border-expense/30 bg-expense-soft px-4 py-3 text-sm text-expense">
      {children}
    </p>
  )
}
