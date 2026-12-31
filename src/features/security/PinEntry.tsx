import { FingerprintPattern } from 'lucide-react'
import { useEffect, useEffectEvent, useState } from 'react'
import { useAsyncAction } from '../../components/useAsyncAction'
import { delayLeft, forgetWrongPins, storeDelay, tryPin, wrongPins } from '../../db/pin'
import type { Settings } from '../../db/types'
import { useT } from '../../i18n/useT'
import { formatDelay } from '../../lib/pin'
import { verifyBiometric } from './biometric'
import { PinPad } from './PinPad'

/** How often the time that is left is looked at, and how often it is stored. */
const LOOK_EVERY_MS = 250
const STORE_EVERY_MS = 5000
/** From this many wrong PINs on, it says what can be done about a forgotten one. */
const FORGOTTEN_AFTER = 3

/**
 * The PIN that is set now, with the delay after wrong ones (FR-10.2). The count comes from the
 * answers and not from the live settings: an attempt is stored as a wrong one before it is checked.
 */
export function PinEntry({ settings, onRight, onWrong }: { settings: Settings; onRight: () => unknown; onWrong?: (wrong: number) => void }) {
  const t = useT()
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [left, setLeft] = useState(() => wrongPins(settings.pinTries).wait)
  const { busy, showSpinner, run } = useAsyncAction()

  const waiting = left > 0
  useEffect(() => {
    if (!waiting) return
    const store = () => void storeDelay().catch((e) => console.error('Storing the delay failed', e))
    store()
    const looking = setInterval(() => setLeft(delayLeft()), LOOK_EVERY_MS)
    const storing = setInterval(store, STORE_EVERY_MS)
    return () => {
      clearInterval(looking)
      clearInterval(storing)
    }
  }, [waiting])

  const submit = async (value: string) => {
    setError(null)
    try {
      const answer = await tryPin(value)
      if (answer.right) return await onRight()
      setError(t.lock.wrongPin)
      setLeft(answer.wait)
      onWrong?.(answer.wrong)
    } catch (e) {
      console.error('Checking the PIN failed', e)
      setError(t.lock.checkFailed)
    }
    setPin('')
  }

  return (
    <PinPad
      value={pin}
      onChange={(value) => !busy && setPin(value)}
      onSubmit={(value) => void run(() => submit(value))}
      error={error}
      spinning={showSpinner}
      countdown={
        waiting && (
          <p role="timer" className="tabular-nums">
            {t.lock.tryAgainIn(formatDelay(left))}
          </p>
        )
      }
    />
  )
}

/** The PIN, or Face ID, which knows no delay: for whoever wants to get in. */
export function PinOrFaceId({ settings, onRight }: { settings: Settings; onRight: () => void }) {
  const t = useT()
  const [wrong, setWrong] = useState(() => wrongPins(settings.pinTries).wrong)
  const credentialId = settings.biometricCredentialId

  const askFaceId = async (id: string) => {
    if (!(await verifyBiometric(id))) return
    await forgetWrongPins()
    onRight()
  }
  const askOnce = useEffectEvent(askFaceId)

  // Offer biometrics as soon as this is on the screen. Browsers that insist on a tap first reject
  // it silently, and the button below still works.
  useEffect(() => {
    if (!credentialId) return
    const ask = () => {
      if (document.visibilityState !== 'visible') return
      document.removeEventListener('visibilitychange', ask)
      void askOnce(credentialId)
    }
    document.addEventListener('visibilitychange', ask)
    ask()
    return () => document.removeEventListener('visibilitychange', ask)
  }, [credentialId])

  return (
    <>
      <PinEntry settings={settings} onRight={onRight} onWrong={setWrong} />
      {credentialId && (
        <button type="button" onClick={() => void askFaceId(credentialId)} className="flex min-h-12 items-center gap-2 rounded-full glass px-5 font-semibold active:bg-surface-muted">
          <FingerprintPattern className="size-5" strokeWidth={1.75} aria-hidden="true" /> {t.lock.biometric}
        </button>
      )}
      {wrong >= FORGOTTEN_AFTER && <p className="max-w-xs text-center text-xs text-text-muted">{t.lock.forgot}</p>}
    </>
  )
}
