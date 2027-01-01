import { Check } from 'lucide-react'
import { createElement, useState, type ComponentProps, type ReactNode } from 'react'
import { useT } from '../i18n/useT'
import { PICKER_COLORS } from '../lib/palette'
import { MAX_DATE, MIN_DATE } from '../lib/validation'
import { ICONS } from './icons'
import { Spinner } from './Spinner'
import { useAmountText } from './useAmountText'
import { useAsyncAction } from './useAsyncAction'

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="label-caps block">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-text-muted">{hint}</span>}
    </label>
  )
}

export const inputClass = 'mt-1.5 min-h-12 w-full rounded-xl border border-border bg-surface px-4 outline-none focus-visible:border-text'

/**
 * A day, from the phone's own picker. Not every picker keeps to the limits and a year can be
 * typed, so whatever uses the date checks it again (`dateProblem`).
 */
export function DateInput(props: ComponentProps<'input'>) {
  return <input type="date" min={MIN_DATE} max={MAX_DATE} {...props} />
}

/** Below an amount field: why what is in it is not an amount. */
export function AmountProblem({ id, children }: { id: string; children: string | null }) {
  return (
    children && (
      <span id={id} role="alert" className="mt-1.5 block text-[13px] font-normal tracking-normal text-expense normal-case">
        {children}
      </span>
    )
  )
}

type AmountInputProps = { value: number; onChange: (n: number) => void; signed?: boolean; noMinus?: string; stored?: boolean; id?: string }

/**
 * Rupiah input that shows grouping while typing ("25.000"). NaN while it is not an amount (`useAmountText`).
 * What a typed or pasted minus does (FR-1.8): with `signed` the amount may be below 0, and the minus
 * is on the button in front; with `noMinus` it is refused with that message; otherwise it is left out,
 * because the amount is about how much, and an expense copied from a bank has a minus.
 * With the eye closed the button doesn't say either whether a stored amount is below 0.
 */
export function AmountInput({ value, onChange, signed = false, noMinus, stored, id }: AmountInputProps) {
  const t = useT()
  const [minus, setMinus] = useState(value < 0)
  // 0 and what is no amount (NaN) have no sign of their own.
  const negative = value ? value < 0 : minus
  const change = (amount: number, below: boolean) => {
    setMinus(below)
    onChange(below ? 0 - amount : amount)
  }
  const { input, problem, problemId, concealed, reveal } = useAmountText(
    value,
    signed ? (amount, sign) => change(amount, sign ? sign === '-' : negative) : onChange,
    signed ? undefined : noMinus,
    stored,
  )
  return (
    <>
      <div className="mt-1.5 flex gap-2">
        {signed && (
          <button
            type="button"
            onClick={() => (concealed ? reveal() : change(Math.abs(value), !negative))}
            aria-label={concealed ? t.common.showAmounts : negative ? t.controls.makePositive : t.controls.makeNegative}
            className="min-h-12 w-12 shrink-0 rounded-xl border border-border bg-surface-muted text-lg font-bold"
          >
            {concealed ? '±' : negative ? '−' : '+'}
          </button>
        )}
        <div className="flex min-h-12 min-w-0 flex-1 items-center rounded-xl border border-border bg-surface px-4 focus-within:border-text">
          <span className="mr-2 text-text-muted">Rp</span>
          <input id={id} placeholder="0" {...input} className="min-w-0 flex-1 bg-transparent py-3 text-lg font-semibold tabular-nums outline-none" />
        </div>
      </div>
      <AmountProblem id={problemId}>{problem}</AmountProblem>
    </>
  )
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const t = useT()
  return (
    <div role="radiogroup" aria-label={t.common.color} className="mt-2 grid grid-cols-7 gap-2">
      {PICKER_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={color}
          onClick={() => onChange(color)}
          className={`grid aspect-square place-items-center rounded-full ${value === color ? 'ring-2 ring-text ring-offset-2 ring-offset-surface' : ''}`}
          style={{ background: color }}
        >
          {value === color && <Check className="size-5 text-white" aria-hidden="true" />}
        </button>
      ))}
    </div>
  )
}

export function IconPicker({ value, color, onChange, hide }: { value: string; color: string; onChange: (icon: string) => void; hide?: string[] }) {
  const t = useT()
  return (
    <div role="radiogroup" aria-label={t.common.icon} className="mt-2 grid grid-cols-7 gap-2">
      {Object.entries(ICONS)
        .filter(([name]) => !hide?.includes(name))
        .map(([name, Icon]) => (
        <button
          key={name}
          type="button"
          role="radio"
          aria-checked={value === name}
          aria-label={name}
          onClick={() => onChange(name)}
          className={`grid aspect-square place-items-center rounded-[10px] border ${value === name ? 'border-transparent' : 'border-border bg-surface-muted'}`}
          style={value === name ? { background: color, color: '#fff' } : undefined}
        >
          {createElement(Icon, { className: 'size-5', strokeWidth: 1.75, 'aria-hidden': true })}
        </button>
      ))}
    </div>
  )
}

/**
 * A destructive button that asks "yakin?" inline on the first tap — no modal needed.
 * `onConfirm` may be async: it then ignores further taps and spins while it runs.
 */
export function ConfirmButton({ label, confirmLabel, onConfirm, className }: { label: ReactNode; confirmLabel: string; onConfirm: () => unknown; className: string }) {
  const [armed, setArmed] = useState(false)
  const { busy, showSpinner, run } = useAsyncAction()
  return (
    <button
      type="button"
      aria-busy={busy || undefined}
      onClick={() => (armed ? void run(onConfirm) : setArmed(true))}
      onBlur={() => !busy && setArmed(false)}
      className={className}
    >
      {showSpinner && <Spinner />}
      {armed ? confirmLabel : label}
    </button>
  )
}
