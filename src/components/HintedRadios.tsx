import { useId } from 'react'

interface Props<T extends string | boolean> {
  legend: string
  options: readonly (readonly [value: T, label: string, hint: string])[]
  /** Null: nothing is chosen beforehand. */
  value: T | null
  onChange: (value: T) => void
}

/** A question whose answers each have a line of explanation. */
export function HintedRadios<T extends string | boolean>({ legend, options, value, onChange }: Props<T>) {
  const name = useId()
  return (
    <fieldset className="space-y-2 text-sm">
      <legend className="mb-2 font-medium">{legend}</legend>
      {options.map(([option, label, hint]) => (
        <label key={label} className="flex items-start gap-2">
          <input type="radio" name={name} checked={value === option} onChange={() => onChange(option)} className="mt-1 size-5 shrink-0 accent-primary" />
          <span>
            <span className="block font-semibold">{label}</span>
            <span className="block text-xs text-text-muted">{hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}
