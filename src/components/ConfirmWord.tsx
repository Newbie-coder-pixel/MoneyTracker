import { rich } from '../i18n/rich'
import { inputClass } from './Pickers'

/** The word to type before something that takes data away. `text` asks for it and has `{word}` in it. */
export function ConfirmWord({ text, word, value, onChange }: { text: string; word: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block text-sm">
      {rich(text, { word: <b>{word}</b> })}
      <input value={value} onChange={(e) => onChange(e.target.value)} autoCapitalize="characters" autoComplete="off" className={inputClass} />
    </label>
  )
}
