import { Check, ChevronDown } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../i18n/useT'
import { inputClass } from './Pickers'
import { Sheet } from './Sheet'

export type Option<T extends string | number> = {
  value: T
  label: string
  /** Shorter text for the grid layout ("5" instead of "Tgl 5"). */
  short?: string
  /** Muted text on the right (a wallet balance, "(jadwal)"). */
  detail?: string
  /** Muted text below the label, for what is too long to be beside it (who owes whom, and how much). */
  below?: string
  /** A colour dot in front (wallets, categories). */
  color?: string
  icon?: ReactNode
  /** Rows with the same group get a small heading above them. */
  group?: string
}

type SheetProps<T extends string | number> = {
  open: boolean
  onClose: () => void
  title: string
  options: Option<T>[]
  value: T | undefined
  onSelect: (value: T) => void
  /** Lay the options out as a grid with this many columns (dates 1–31). */
  columns?: number
}

/**
 * The list of choices as a bottom sheet: the chosen one is tinted with a check,
 * a tap picks and closes, "Batal" closes without changing anything. Portalled to
 * <body> so it also works when opened from inside another sheet.
 */
export function OptionSheet<T extends string | number>({ open, onClose, title, options, value, onSelect, columns }: SheetProps<T>) {
  const t = useT()
  const selectedRef = useRef<HTMLButtonElement>(null)
  // It opens at its top, and only goes down to a choice that is out of sight there.
  useEffect(() => {
    const row = selectedRef.current
    if (!open || !row) return
    if (row.getBoundingClientRect().bottom > row.closest('dialog')!.getBoundingClientRect().bottom) row.scrollIntoView({ block: 'center' })
  }, [open])

  const pick = (v: T) => {
    onSelect(v)
    onClose()
  }

  return createPortal(
    <Sheet open={open} onClose={onClose} title={title} bareHeader>
      {open && (
        <>
          <p className="mb-3 text-lg font-bold tracking-tight" aria-hidden="true">
            {title}
          </p>
          {columns ? (
            <div role="listbox" aria-label={title} className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
              {options.map((o) => {
                const selected = o.value === value
                return (
                  <button
                    key={String(o.value)}
                    ref={selected ? selectedRef : undefined}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    aria-label={o.label}
                    onClick={() => pick(o.value)}
                    className={`grid min-h-11 place-items-center rounded-xl text-[15px] tabular-nums ${selected ? 'glass-ink font-bold' : 'bg-surface-muted/60'}`}
                  >
                    {o.short ?? o.label}
                  </button>
                )
              })}
            </div>
          ) : (
            <div role="listbox" aria-label={title} className="-mx-2 space-y-0.5">
              {options.map((o, i) => {
                const selected = o.value === value
                const heading = o.group && o.group !== options[i - 1]?.group ? o.group : null
                return (
                  <div key={String(o.value)}>
                    {heading && <p className="label-caps px-4 pt-3 pb-1">{heading}</p>}
                    <button
                      ref={selected ? selectedRef : undefined}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => pick(o.value)}
                      className={`flex min-h-13 w-full items-center gap-3 rounded-xl px-4 text-left text-[15px] ${selected ? 'bg-accent-soft font-semibold' : ''}`}
                    >
                      {o.icon ?? (o.color && <span className="size-2.5 shrink-0 rounded-full" style={{ background: o.color }} aria-hidden="true" />)}
                      <span className="min-w-0 flex-1 py-1.5">
                        <span className="block truncate">{o.label}</span>
                        {o.below && <span className="block text-[13px] font-normal text-text-muted">{o.below}</span>}
                      </span>
                      {o.detail && <span className="shrink-0 text-[13px] font-normal text-text-muted">{o.detail}</span>}
                      {selected && <Check className="size-5 shrink-0 text-accent" strokeWidth={2.5} aria-hidden="true" />}
                    </button>
                  </div>
                )
              })}
            </div>
          )}
          <button type="button" onClick={onClose} className="mt-4 min-h-12 w-full rounded-full glass font-semibold">
            {t.common.cancel}
          </button>
        </>
      )}
    </Sheet>,
    document.body,
  )
}

type FieldProps<T extends string | number> = {
  /** Visible caption above the field; also the sheet's title unless `title` is given. */
  label?: string
  /** Accessible name when there is no visible label. */
  ariaLabel?: string
  title?: string
  hint?: string
  value: T | undefined
  options: Option<T>[]
  onChange: (value: T) => void
  placeholder?: string
  columns?: number
  /** `field` looks like a form input; `text` is a quiet "Semua dompet ⌄" trigger. */
  variant?: 'field' | 'text'
  className?: string
}

/** Replaces <select>: a trigger that opens an {@link OptionSheet}. */
export function SelectField<T extends string | number>({
  label,
  ariaLabel,
  title,
  hint,
  value,
  options,
  onChange,
  placeholder,
  columns,
  variant = 'field',
  className = '',
}: FieldProps<T>) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const labelId = useId()
  const selected = options.find((o) => o.value === value)
  const name = label ?? ariaLabel ?? ''
  const shown = selected?.label ?? placeholder ?? t.common.choose

  const trigger =
    variant === 'text' ? (
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`${name}: ${shown}`}
        onClick={() => setOpen(true)}
        className={`flex min-h-11 items-center gap-1.5 text-[15px] font-semibold ${className}`}
      >
        {selected?.color && <span className="size-2 shrink-0 rounded-full" style={{ background: selected.color }} aria-hidden="true" />}
        <span className="truncate">{shown}</span>
        <ChevronDown className="size-4 shrink-0 text-text-muted" strokeWidth={2.25} aria-hidden="true" />
      </button>
    ) : (
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`${name}: ${shown}`}
        onClick={() => setOpen(true)}
        className={`${inputClass} flex items-center gap-2.5 text-left text-[15px] ${className}`}
      >
        {selected?.icon ?? (selected?.color && <span className="size-2.5 shrink-0 rounded-full" style={{ background: selected.color }} aria-hidden="true" />)}
        <span className={`min-w-0 flex-1 truncate ${selected ? '' : 'text-text-muted'}`}>{shown}</span>
        <ChevronDown className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
      </button>
    )

  return (
    <div className={variant === 'field' ? 'block text-sm' : ''}>
      {label && variant === 'field' && (
        <span id={labelId} className="label-caps block">
          {label}
        </span>
      )}
      {trigger}
      {hint && <span className="mt-1 block text-xs text-text-muted">{hint}</span>}
      <OptionSheet open={open} onClose={() => setOpen(false)} title={title ?? (name || t.common.choose)} options={options} value={value} onSelect={onChange} columns={columns} />
    </div>
  )
}
