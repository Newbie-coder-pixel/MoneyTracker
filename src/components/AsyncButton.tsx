import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Spinner } from './Spinner'
import { useAsyncAction } from './useAsyncAction'

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'type'> & {
  /** May return a promise; while it runs the button ignores taps and, if it takes a while, spins. */
  onClick: () => unknown
  /** Leading icon; the spinner takes its place while busy. */
  icon?: ReactNode
  /** Size of the spinner, to match the icon it replaces. */
  spinnerClassName?: string
}

/**
 * A button for anything that writes or loads. It is not `disabled` while busy, so it
 * keeps its look instead of fading out; taps during the action are simply ignored.
 */
export function AsyncButton({ onClick, icon, spinnerClassName = 'size-5', children, ...rest }: Props) {
  const { busy, showSpinner, run } = useAsyncAction()
  return (
    <button type="button" {...rest} aria-busy={busy || undefined} onClick={() => void run(onClick)}>
      {showSpinner ? <Spinner className={icon ? spinnerClassName : `mr-2 inline-block align-middle ${spinnerClassName}`} /> : icon}
      {children}
    </button>
  )
}
