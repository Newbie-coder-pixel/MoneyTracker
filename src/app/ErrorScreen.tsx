import { TriangleAlert } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { AppHeader } from '../components/AppHeader'
import { AppLogo } from '../components/AppLogo'
import { AsyncButton } from '../components/AsyncButton'
import { ErrorNote } from '../components/ErrorNote'
import { followPin, unlock, useLockState } from '../components/lockState'
import { useDelayed } from '../components/useDelayed'
import { getSettings } from '../db/settings'
import type { Settings } from '../db/types'
import { makeEmergencyBackup, type PreparedBackup } from '../features/backup/backupFile'
import { EmergencyFile } from '../features/backup/EmergencyFile'
import { PinOrFaceId } from '../features/security/PinEntry'
import { PinLockScreen } from '../features/security/PinLockScreen'
import { useT } from '../i18n/useT'
import { reloadApp } from '../pwa/register'

// What there is instead of a screen, or of the whole app, when something in it fails (PRD §5.3). All
// of it is in the main bundle, because the code of a screen may be the very thing that can't be loaded.

/** After this long without the settings, it says that the data can't be read. */
const READ_LIMIT_MS = 3000

/** The settings, read here once and not live, because a live query that fails would take this screen down as well. */
function useSettingsOnce() {
  const [settings, setSettings] = useState<Settings | 'unreadable'>()
  useEffect(() => {
    let gone = false
    const found = (read: Settings | 'unreadable') => !gone && setSettings(read)
    getSettings().then(found, () => found('unreadable'))
    return () => {
      gone = true
    }
  }, [])
  const late = useDelayed(!settings, READ_LIMIT_MS)
  return settings ?? (late ? 'unreadable' : undefined)
}

interface Props {
  /** Takes the place of the app, so nothing else locks what is on it. */
  wholeApp?: boolean
  onReload: () => unknown
  /** There is an app to open after all. */
  onOpen?: () => void
}

/** "Muat ulang", and once it is known whether there is a PIN "Simpan backup" and "Buka aplikasi". Those ask for it every time. */
function WhatNow({ wholeApp = false, onReload, onOpen }: Props) {
  const settings = useSettingsOnce()
  /** What to do after the PIN. */
  const [asked, setAsked] = useState<'backup' | 'open' | null>(null)
  const [hadPin, setHadPin] = useState(false)
  const [made, setMade] = useState<PreparedBackup | null>(null)
  const [failed, setFailed] = useState(false)
  const lock = useLockState()
  const t = useT()
  const m = t.error

  const readable = settings !== undefined && settings !== 'unreadable'
  const hasPin = readable && !!settings.pinHash
  useEffect(() => {
    if (readable && wholeApp) followPin(hasPin)
  }, [readable, wholeApp, hasPin])

  const run = async (action: 'backup' | 'open') => {
    if (action === 'open') return onOpen?.()
    setFailed(false)
    try {
      setMade(await makeEmergencyBackup())
    } catch (e) {
      console.error('Making a backup on the error screen failed', e)
      setFailed(true)
    }
    setAsked(null)
  }
  const ask = (action: 'backup' | 'open') => (hasPin ? setAsked(action) : run(action))

  if (readable && asked) {
    const enter = () => {
      unlock()
      setHadPin(true)
      void run(asked)
    }
    return (
      <div className="flex flex-col items-center gap-6">
        <h2 className="text-lg font-bold">{t.lock.enterPin}</h2>
        <PinOrFaceId settings={settings} onRight={enter} />
        <button type="button" onClick={() => setAsked(null)} className={SECONDARY}>
          {t.common.cancel}
        </button>
      </div>
    )
  }
  return (
    <>
      {made ? (
        <EmergencyFile prepared={made} onClose={() => setMade(null)} />
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-text-muted">
            {settings === 'unreadable' ? m.unreadable : m.advice} {readable && onOpen && m.openHint}
          </p>
          {failed && <ErrorNote>{t.backup.notPrepared}</ErrorNote>}
          <AsyncButton onClick={onReload} className={PRIMARY}>
            {t.update.reload}
          </AsyncButton>
          {readable && (
            <>
              <AsyncButton onClick={() => ask('backup')} className={SECONDARY}>
                {m.saveBackup}
              </AsyncButton>
              {onOpen && (
                <AsyncButton onClick={() => ask('open')} className={SECONDARY}>
                  {m.open}
                </AsyncButton>
              )}
            </>
          )}
        </div>
      )}
      {/* The file has everything in it, so what was opened with the PIN locks like the app does. */}
      {readable && wholeApp && hadPin && lock === 'locked' && <PinLockScreen settings={settings} />}
    </>
  )
}

const PRIMARY = 'flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-5 font-semibold text-on-primary'
const SECONDARY = 'flex min-h-12 w-full items-center justify-center rounded-full border border-border px-5 font-semibold active:bg-surface-muted'

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card space-y-4 p-5">
      <h2 className="flex items-start gap-3 text-lg font-bold">
        <TriangleAlert className="mt-0.5 size-6 shrink-0 text-warning" aria-hidden="true" /> {title}
      </h2>
      {children}
    </section>
  )
}

/** In the place of one screen. What is around it stays: the bar at the bottom, or a way back. */
export function ScreenError({ back }: { back?: boolean }) {
  const m = useT().error
  return (
    <>
      <AppHeader title={m.title} back={back} />
      <main className="p-4">
        <Message title={m.screen}>
          <WhatNow onReload={() => reloadApp()} />
        </Message>
      </main>
    </>
  )
}

/** In the place of the whole app, also when its start failed or takes too long. "Muat ulang" goes to Beranda: what is in the address, such as a sheet, may be what fails. */
export function AppError({ onOpen }: { onOpen?: () => void }) {
  const m = useT().error
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-4">
      <div className="flex flex-col items-center gap-3">
        <AppLogo className="size-14" />
        <h1 className="label-caps">Money Tracker</h1>
      </div>
      <Message title={m.app}>
        <WhatNow wholeApp onReload={() => reloadApp('/')} onOpen={onOpen} />
      </Message>
    </main>
  )
}
