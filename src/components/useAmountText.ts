import { useEffect, useId, useState, type ChangeEvent } from 'react'
import { useMoney } from '../hooks/useMoney'
import { useT } from '../i18n/useT'
import { amountText, editAmount, formatNumber, parseAmount, type Sign } from '../lib/money'

/**
 * The text of an amount field (FR-1.8). Digits are grouped while they are typed ("25.000"), anything
 * else stays as it is typed or pasted until it is an amount. `onChange` gets NaN for what is not one,
 * and `problem` says so: at once for something pasted, or else when the field is left, because
 * "25." can still become "25.000". A form has to refuse NaN (`amountProblem`).
 *
 * The amount comes without the sign it was typed or pasted with, which is passed on for the fields
 * where it matters. With `noMinus`, the message for one that can't be below 0, a minus stays in the
 * text and in the amount, and the form has to refuse that too.
 *
 * With the eye closed (FR-4.4) an amount that was there already is `concealed` until the field is
 * tapped, or until `reveal`. What is typed stays visible. A 0 looks like an empty field, so a form
 * has to say when that is what is `stored`. Spread `input` last: its placeholder takes the place of
 * the field's own then.
 */
export function useAmountText(amount: number, onChange: (amount: number, sign: Sign) => void, noMinus?: string, stored = amount !== 0) {
  const [typed, setTyped] = useState<string | null>(null)
  const [finished, setFinished] = useState(false)
  const [seen, setSeen] = useState(!stored)
  const concealed = useMoney().hidden && !seen
  const reveal = () => setSeen(true)
  const problemId = useId()
  const t = useT()
  const shown = amountText(amount, typed, noMinus !== undefined)
  const reason = Number.isNaN(parseAmount(shown)) ? t.validation.amountWhole(formatNumber(25_000)) : amount < 0 ? noMinus : undefined
  const refused = reason !== undefined
  const problem = refused && finished ? reason : null

  // The field was away for a moment (a wallet switched off and on again), and the text that was no
  // amount went with it. It is empty now, so it counts as 0 instead of holding up the form.
  const lost = typed === null && Number.isNaN(amount)
  useEffect(() => {
    if (lost) onChange(0, null)
  }, [lost, onChange])

  return {
    problem,
    problemId,
    concealed,
    reveal,
    input: {
      inputMode: 'numeric' as const,
      value: concealed ? '' : shown,
      ...(concealed && { placeholder: t.common.hiddenNumber }),
      onFocus: reveal,
      onChange: (e: ChangeEvent<HTMLInputElement>) => {
        reveal()
        const { inputType, data } = e.nativeEvent as InputEvent
        const edit = editAmount(shown, e.target.value, inputType, data)
        const minus = noMinus !== undefined && edit.sign === '-'
        setTyped(minus ? e.target.value : edit.typed)
        // Once it is said what is wrong, it stays there until it is right.
        setFinished(edit.finished || (finished && refused))
        onChange(minus ? 0 - edit.amount : edit.amount, edit.sign)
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
