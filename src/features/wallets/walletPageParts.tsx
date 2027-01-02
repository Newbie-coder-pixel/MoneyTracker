import { Archive, ArchiveRestore, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { AsyncButton } from '../../components/AsyncButton'
import { ConfirmButton } from '../../components/Pickers'
import { showToast } from '../../components/toast'
import { useCategoryMap, useWalletMap } from '../../db/hooks'
import { archiveWallet, deleteWallet, unarchiveWallet } from '../../db/wallets'
import { useT } from '../../i18n/useT'
import { TransactionRow } from '../transactions/TransactionRow'
import { useTransactionSheet } from '../transactions/useTransactionSheet'
import type { WalletPage } from './useWalletPage'

/** What can be done with a wallet or a person, in a row of them. */
export function ActionButton({ icon, label, onClick, primary }: { icon: ReactNode; label: string; onClick: () => void; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border ${primary ? 'border-primary bg-primary text-on-primary' : 'border-border bg-surface active:bg-surface-muted'}`}
    >
      {icon}
      {label}
    </button>
  )
}

interface HistoryProps {
  page: WalletPage
  /** Where all of them are, when there are more. */
  all: string
  /** What it says when there are none. */
  none: string
  showDate?: boolean
  /** Below the last one. */
  children?: ReactNode
}

/** The last transactions on the page of a wallet or a person. */
export function WalletHistory({ page, all, none, showDate, children }: HistoryProps) {
  const sheet = useTransactionSheet()
  const categories = useCategoryMap()
  const wallets = useWalletMap()
  const m = useT().wallets
  return (
    <section className="card overflow-hidden">
      <div className="flex min-h-12 items-center justify-between border-b border-border px-4">
        <h2 className="label-caps">{m.transactions}</h2>
        {page.count > page.recent.length && (
          <Link to={all} className="text-sm font-semibold text-accent">
            {m.allCount(page.count)}
          </Link>
        )}
      </div>
      {page.recent.length ? (
        <ul className="divide-y divide-border">
          {page.recent.map((tx) => (
            <TransactionRow key={tx.id} tx={tx} categories={categories} wallets={wallets} onOpen={sheet.openEdit} showDate={showDate} />
          ))}
        </ul>
      ) : (
        <p className="p-4 text-sm text-text-muted">{none}</p>
      )}
      {children}
    </section>
  )
}

interface EndProps {
  page: WalletPage
  /** What the toasts say, and the button that deletes it. */
  texts: { archived: string; restored: string; deleted: string; delete: string }
  onDeleted: () => unknown
}

/** At the end of such a page: to the archive and back (FR-3.8), or gone when nothing was ever recorded with it. */
export function WalletEnd({ page: { wallet, blocker, deletable }, texts, onDeleted }: EndProps) {
  const t = useT()
  const run = async (action: (id: string) => Promise<void>, message: string, after?: () => void) => {
    try {
      await action(wallet.id)
      showToast(message)
      after?.()
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), { tone: 'danger', duration: 5000 })
    }
  }

  return (
    <section className="space-y-2">
      {wallet.archived ? (
        <AsyncButton
          icon={<ArchiveRestore className="size-5" aria-hidden="true" />}
          onClick={() => run(unarchiveWallet, texts.restored)}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full glass font-semibold"
        >
          {t.wallets.unarchive}
        </AsyncButton>
      ) : (
        <>
          <AsyncButton
            icon={<Archive className="size-5" aria-hidden="true" />}
            disabled={!!blocker}
            onClick={() => run(archiveWallet, texts.archived)}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full glass font-semibold disabled:opacity-50"
          >
            {t.common.archive}
          </AsyncButton>
          {blocker && <p className="px-2 text-xs text-text-muted">{blocker}</p>}
        </>
      )}
      {deletable && (
        <ConfirmButton
          label={
            <>
              <Trash2 className="size-5" aria-hidden="true" /> {texts.delete}
            </>
          }
          confirmLabel={t.common.tapAgainToDelete}
          onConfirm={() => run(deleteWallet, texts.deleted, onDeleted)}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-expense/30 font-semibold text-expense"
        />
      )}
    </section>
  )
}
