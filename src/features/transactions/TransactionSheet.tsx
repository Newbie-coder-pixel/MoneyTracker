import { useLiveQuery } from 'dexie-react-hooks'
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { AsyncButton } from '../../components/AsyncButton'
import { Sheet } from '../../components/Sheet'
import { Spinner } from '../../components/Spinner'
import { useDelayed } from '../../components/useDelayed'
import { useWallets } from '../../db/hooks'
import { db } from '../../db/schema'
import { useSettings } from '../../db/settings'
import type { Transaction, Wallet } from '../../db/types'
import { useMoney } from '../../hooks/useMoney'
import { useToday } from '../../hooks/useToday'
import { computeBalances } from '../../lib/balance'
import { formatDayLong } from '../../lib/dates'
import { isPerson } from '../../lib/people'
import { useT } from '../../i18n/useT'
import { deleteWithUndo } from './deleteWithUndo'
import { FormHeader, TransactionForm, type LetOff } from './TransactionForm'
import { useTransactionSheet } from './useTransactionSheet'

export function TransactionSheet() {
  const sheet = useTransactionSheet()
  const wallets = useWallets()
  const settings = useSettings()
  const today = useToday()
  const t = useT()
  const edit = useLiveQuery(async () => {
    if (!sheet.editId) return null
    const tx = await db.transactions.get(sheet.editId)
    if (!tx) return { tx: undefined, fee: undefined }
    const fee = tx.type === 'transfer' ? await db.transactions.where('linkedId').equals(tx.id).first() : undefined
    return { tx, fee }
  }, [sheet.editId])

  const letOff = useLiveQuery(async (): Promise<Partial<LetOff> | null> => {
    if (!sheet.letOffId) return null
    const person = await db.wallets.get(sheet.letOffId)
    if (!person || !isPerson(person) || person.archived) return {}
    return { person, balance: computeBalances([person], await db.transactions.toArray(), today).get(person.id) }
  }, [sheet.letOffId, today])
  const ready = wallets && settings && (!sheet.editId || edit) && (!sheet.letOffId || letOff)

  // The form has its own header (type dropdown, back, close).
  const showsForm = !!ready && !(sheet.editId && (!edit?.tx || edit.tx.type === 'adjustment')) && !(sheet.letOffId && !letOff?.person)

  const title = sheet.editId ? t.transaction.editTitle : letOff?.person ? t.people.letOffTitle(letOff.person.name) : t.transaction.addTitle
  // The sheet is open but its data isn't in yet (e.g. a deep link to ?edit=).
  const waiting = useDelayed(sheet.isOpen && !ready)

  return (
    <Sheet open={sheet.isOpen} onClose={sheet.close} title={title} bareHeader={showsForm}>
      {waiting && (
        <p role="status" className="flex flex-col items-center gap-3 py-10 text-sm text-text-muted">
          <Spinner className="size-7 text-text" />
          {t.common.loading}
        </p>
      )}
      {/* Mounted only while open, so every opening starts with a fresh form. */}
      {sheet.isOpen && ready && (
        <>
          {sheet.editId && !edit?.tx ? (
            <p className="py-10 text-center text-sm text-text-muted">{t.transaction.notFound}</p>
          ) : edit?.tx?.type === 'adjustment' ? (
            <AdjustmentDetail tx={edit.tx} walletName={wallets.find((w) => w.id === edit.tx?.walletId)?.name} onDone={sheet.close} />
          ) : sheet.letOffId ? (
            letOff?.person ? (
              <LetOffForm key={sheet.letOffId} person={letOff.person} balance={letOff.balance ?? 0} wallets={wallets} onDone={sheet.close} />
            ) : (
              <p className="py-10 text-center text-sm text-text-muted">{t.people.notFound}</p>
            )
          ) : (
            <TransactionForm
              key={sheet.editId ?? 'new'}
              initialKind={sheet.addKind ?? 'expense'}
              existing={edit?.tx}
              existingFee={edit?.fee}
              wallets={wallets}
              asked={{ lastUsed: settings.lastWalletId, from: sheet.editId ? edit?.tx?.walletId : sheet.prefillFrom, to: sheet.prefillTo }}
              onDone={sheet.close}
            />
          )}
        </>
      )}
    </Sheet>
  )
}

/**
 * "Ikhlaskan" on a person's page (FR-11.3b). What is owed when it opens says which of the two it is, and it stays
 * that one: once it is saved nothing is owed any more, while the form is still closing.
 */
function LetOffForm({ person, balance, wallets, onDone }: LetOff & { wallets: Wallet[]; onDone: () => void }) {
  const [atFirst] = useState(balance)
  const m = useT().people
  if (atFirst === 0) {
    return (
      <>
        <FormHeader onClose={onDone}>
          <p className="truncate">{m.letOffTitle(person.name)}</p>
        </FormHeader>
        <p className="py-10 text-center text-sm text-text-muted">{m.nothingToLetOff(person.name)}</p>
      </>
    )
  }
  return <TransactionForm initialKind={atFirst > 0 ? 'expense' : 'income'} wallets={wallets} asked={{}} letOff={{ person, balance }} onDone={onDone} />
}

/** Balance adjustments aren't editable like normal transactions; they can only be removed. */
function AdjustmentDetail({ tx, walletName, onDone }: { tx: Transaction; walletName?: string; onDone: () => void }) {
  const t = useT()
  const money = useMoney()
  const remove = async () => {
    await deleteWithUndo(tx.id)
    onDone()
  }
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-surface-muted p-4">
        <p className="label-caps">{t.transaction.adjustmentOf(walletName)}</p>
        <p className="mt-1 text-3xl font-bold tracking-tight">{money.signed(tx.amount)}</p>
        <p className="mt-1 text-sm text-text-muted">{formatDayLong(tx.date)}</p>
        <p className="mt-3 text-xs text-text-muted">{t.transaction.adjustmentNotCounted}</p>
      </div>
      <AsyncButton
        icon={<Trash2 className="size-5" aria-hidden="true" />}
        onClick={remove}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-expense/30 font-semibold text-expense"
      >
        {t.transaction.deleteAdjustment}
      </AsyncButton>
    </div>
  )
}
