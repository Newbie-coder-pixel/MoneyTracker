import { useEffect, useId, useState, type ChangeEvent } from 'react'
import { useT } from '../i18n/useT'
import { amountText, editAmount, formatNumber, parseAmount } from '../lib/money'

/**
 * The text of an amount field (FR-1.8). Digits are grouped while they are typed ("25.000"), anything
 * else stays as it is typed or pasted until it is an amount. `onChange` gets NaN for what is not one,
 * and `problem` says so: at once for something pasted, or else when the field is left, because
 * "25." can still become "25.000". A form has to refuse NaN (`amountProblem`).
 */
export function useAmountText(amount: number, onChange: (amount: number) => void) {
  const [typed, setTyped] = useState<string | null>(null)
  const [finished, setFinished] = useState(false)
  const problemId = useId()
  const t = useT()
  const shown = amountText(amount, typed)
  const refused = Number.isNaN(parseAmount(shown))
  const problem = refused && finished ? t.validation.amountWhole(formatNumber(25_000)) : null

  // The field was away for a moment (a wallet switched off and on again), and the text that was no
  // amount went with it. It is empty now, so it counts as 0 instead of holding up the form.
  const lost = typed === null && Number.isNaN(amount)
  useEffect(() => {
    if (lost) onChange(0)
  }, [lost, onChange])

  return {
    problem,
    problemId,
    input: {
      inputMode: 'numeric' as const,
      value: shown,
      onChange: (e: ChangeEvent<HTMLInputElement>) => {
        const { inputType, data } = e.nativeEvent as InputEvent
        const edit = editAmount(shown, e.target.value, inputType, data)
        setTyped(edit.typed)
        // Once it is said what is wrong, it stays there until it is right.
        setFinished(edit.finished || (finished && refused))
        onChange(edit.amount)
      },
      onBlur: () => {
        setFinished(true)
        if (!refused) setTyped(null)
      },
      'aria-invalid': problem ? true : undefined,
      'aria-describedby': problem ? problemId : undefined,
    },
  }
}
