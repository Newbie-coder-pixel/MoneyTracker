import { useLiveQuery } from 'dexie-react-hooks'
import { ShieldCheck } from 'lucide-react'
import { useNavigate } from 'react-router'
import { AppHeader } from '../../components/AppHeader'
import { useT } from '../../i18n/useT'
import { EarlierVersions } from './EarlierVersions'
import { RestorePanel } from './RestorePanel'
import { SaveDataCard } from './SaveDataCard'

export function BackupPage() {
  const navigate = useNavigate()
  const m = useT().backup
  const persisted = useLiveQuery(async () => (await navigator.storage?.persisted?.()) ?? false)
  const goHome = () => navigate('/', { replace: true })

  return (
    <>
      <AppHeader title={m.title} back />
      <main className="space-y-4 p-4">
        <p className="flex items-start gap-3 rounded-xl border border-border bg-surface-muted p-4 text-sm">
          <ShieldCheck className="size-5 shrink-0 text-accent" aria-hidden="true" />
          <span>
            {m.intro}
            {persisted === false && m.notPersisted}
          </span>
        </p>

        <SaveDataCard />

        <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <h2 className="text-base font-semibold">{m.restoreTitle}</h2>
          <RestorePanel onRestored={goHome} />
        </section>

        <EarlierVersions onRestored={goHome} />
      </main>
    </>
  )
}
