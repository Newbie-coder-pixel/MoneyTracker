import { Delete } from 'lucide-react'
import type { ReactNode } from 'react'
import { Spinner } from '../../components/Spinner'
import { useT } from '../../i18n/useT'
import { PIN_MAX, PIN_MIN } from '../../lib/pin'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'] as const

/** Dots + number pad. Calls onSubmit when "OK" is pressed or PIN_MAX digits are entered. */
export function PinPad({
  value,
  onChange,
  onSubmit,
  error,
  countdown,
  spinning = false,
}: {
  value: string
  onChange: (v: string) => void
  onSubmit: (v: string) => void
  error?: string | null
  /** Next to the error: how long it takes until the keys work again. */
  countdown?: ReactNode
  /** The PIN is being checked, and that takes a while. */
  spinning?: boolean
}) {
  const t = useT()
  const press = (key: (typeof KEYS)[number]) => {
    if (key === 'back') return onChange(value.slice(0, -1))
    if (!key || value.length >= PIN_MAX) return
    const next = value + key
    onChange(next)
    if (next.length === PIN_MAX) onSubmit(next)
  }

  return (
    <div className="mx-auto w-full max-w-xs space-y-6">
      <div className="flex justify-center gap-3">
        <span className="sr-only" aria-live="polite">
          {t.controls.digitsEntered(value.length)}
        </span>
        {Array.from({ length: PIN_MAX }, (_, i) => (
          <span key={i} aria-hidden="true" className={`size-3 rounded-full border ${i < value.length ? 'border-primary bg-primary' : 'border-text-muted/50'}`} />
        ))}
      </div>
      <div className="flex min-h-5 flex-wrap justify-center gap-x-2 text-center text-sm">
        <p role="alert" className="text-expense">
          {error}
        </p>
        {countdown}
      </div>
      <div className="grid grid-cols-3 gap-3">
        {KEYS.map((key, i) =>
          key === '' ? (
            <button
              key={i}
              type="button"
              disabled={!!countdown || value.length < PIN_MIN}
              onClick={() => onSubmit(value)}
              className="grid h-14 place-items-center rounded-xl bg-primary text-base font-semibold text-on-primary disabled:opacity-30"
            >
              {spinning ? <Spinner className="size-5" /> : t.controls.ok}
            </button>
          ) : (
            <button
              key={i}
              type="button"
              disabled={!!countdown}
              onClick={() => press(key)}
              aria-label={key === 'back' ? t.common.delete : key}
              className="grid h-14 place-items-center rounded-xl border border-border bg-surface text-xl font-semibold active:bg-surface-muted disabled:opacity-30"
            >
              {key === 'back' ? <Delete className="size-6" aria-hidden="true" /> : key}
            </button>
          ),
        )}
      </div>
    </div>
  )
}
