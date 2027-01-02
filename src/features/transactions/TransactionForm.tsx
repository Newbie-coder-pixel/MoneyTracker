import { ArrowDownUp, ArrowRight, Check, ChevronDown, ChevronLeft, CopyPlus, Repeat, Trash2, Undo2, X } from 'lucide-react'
import { createElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AmountKeypad } from '../../components/AmountKeypad'
import { AsyncButton } from '../../components/AsyncButton'
import { bringIntoView } from '../../components/bringIntoView'
import { iconFor } from '../../components/icons'
import { IconBadge } from '../../components/IconBadge'
import { ColorPicker, DateInput, FieldProblem, IconPicker, inputClass } from '../../components/Pickers'
import { OptionSheet } from '../../components/SelectField'
import { showToast } from '../../components/toast'
import { useAmountText } from '../../components/useAmountText'
import { WarningNote } from '../../components/WarningNote'
import { deleteCategory, findCategoryByName, findOrCreateCategory, isOtherCategory } from '../../db/categories'
import { useBalances, useCategoriesByUsage } from '../../db/hooks'
import { duplicateTransaction, overpaidByCopy, saveTransaction, type TransactionDraft } from '../../db/transactions'
import type { Transaction, Wallet } from '../../db/types'
import { useMoney } from '../../hooks/useMoney'
import { useDefaulted, useStartedAt, useToday } from '../../hooks/useToday'
import { balanceWarnings, overpaid, type Overpaid } from '../../lib/balance'
import { formatDayShort, formatDayShortYear, formatRelativeDay, toDateKey, toTimeKey } from '../../lib/dates'
import { addCapped, formatNumber, moneyFor } from '../../lib/money'
import { noteSuggestions, sameNote, shownSuggestions } from '../../lib/noteSuggestions'
import { PICKER_COLORS } from '../../lib/palette'
import { archivedText, debtDetail, isPerson, pastDebtText } from '../../lib/people'
import { isScheduled } from '../../lib/scheduled'
import { storedNote } from '../../lib/systemNotes'
import { needsNote, NOTE_MAX, NoteMissingError, noteProblem, ValidationError } from '../../lib/validation'
import { t } from '../../i18n'
import { useT } from '../../i18n/useT'
import { announceBudgetAlerts } from '../budgets/announce'
import { balanceShown, walletOptions } from '../people/walletOptions'
import type { AddKind } from './addSheetParam'
import { deleteWithUndo } from './deleteWithUndo'
import { firstStep, needsNewCategory as needsNewCategoryFor, nextStep, stepAfterCategory, stepsFor, type Step } from './formSteps'
import { transferTitle } from './transactionDisplay'
import { ScheduledTag } from './TransactionRow'
import { defaultWallets, offeredWallets, walletsFor, type AskedWallets, type ChosenWallets } from './walletDefaults'

type Props = {
  initialKind: AddKind
  existing?: Transaction
  /** Fee expense linked to an existing transfer. */
  existingFee?: Transaction
  wallets: Wallet[]
  /** The wallet used last, and what the screen that opened the form asks for, e.g. paying a credit card. */
  asked: AskedWallets
  /**
   * "Ikhlaskan" (FR-11.3b): what is owed with this person becomes an expense, or income when it is the user
   * who owes it (a balance below 0). All of it or a part, but never more.
   */
  letOff?: LetOff
  onDone: () => void
}

export interface LetOff {
  person: Wallet
  /** As of today. */
  balance: number
}

/** What is in the note field, and how it came there. */
interface NoteEntry {
  text: string
  /** The category it was suggested for, when it was tapped instead of typed. */
  tappedFor?: string
}

/** Starting icon for a category named after picking "Lainnya"; the user can change it. */
const NEW_CATEGORY_ICON = 'sparkles'

const QUICK_ADD = [10_000, 50_000, 100_000]
const QUICK_ADD_TRANSFER = [100_000, 250_000, 500_000, 1_000_000]

/** The amount is inked by direction: red out, forest in, plain ink for a transfer. */
const AMOUNT_INK: Record<AddKind, string> = { expense: 'text-expense', income: 'text-income', transfer: 'text-text' }

const KINDS: AddKind[] = ['expense', 'income', 'transfer']

/** "+10rb" / "+1jt" in Indonesian, "+10K" / "+1M" in English. */
function quickLabel(delta: number): string {
  const m = t().money
  return delta >= 1_000_000 ? `+${delta / 1_000_000}${m.million}` : `+${delta / 1000}${m.thousand}`
}

export function TransactionForm({ initialKind, existing, existingFee, wallets, asked, letOff, onDone }: Props) {
  const today = useToday()
  const msg = useT()
  const m = msg.transaction
  const money = useMoney()
  const [kind, setKind] = useState<AddKind>(existing ? (existing.type === 'refund' ? 'income' : (existing.type as AddKind)) : initialKind)
  const [isRefund, setIsRefund] = useState(existing?.type === 'refund')
  const owed = letOff && Math.max(0, kind === 'income' ? -letOff.balance : letOff.balance)
  const [amount, setAmount] = useState(existing?.amount ?? owed ?? 0)
  const [categoryId, setCategoryId] = useState<string | undefined>(existing?.categoryId)
  const [chosen, setChosen] = useState<ChosenWallets>(() => {
    const defaults = defaultWallets(wallets, asked)
    return { kind, from: existing?.walletId ?? letOff?.person.id ?? defaults.from ?? '', to: existing?.toWalletId ?? defaults.to }
  })
  const { from: walletId, to: toWalletId } = useMemo(
    () => walletsFor(kind, chosen, wallets, { isStored: !!existing, lastUsed: asked.lastUsed }),
    [kind, chosen, wallets, existing, asked.lastUsed],
  )
  const choose = (change: Partial<Omit<ChosenWallets, 'kind'>>) => {
    setChosen({ kind, from: walletId, to: toWalletId, ...change })
    setOpenList(null)
  }
  const startedAt = useStartedAt(!existing && !categoryId && amount === (owed ?? 0))
  const [date, setDate] = useDefaulted(toDateKey(startedAt), existing?.date)
  const [time, setTime] = useDefaulted(toTimeKey(startedAt), existing?.time)
  const [noteEntry, setNoteEntry] = useState<NoteEntry>({ text: existing ? storedNote(existing) : '' })
  /** How often saving or copying was refused because there is no note; 0 again once there is one. */
  const [noteRefusals, setNoteRefusals] = useState(0)
  const [adminFee, setAdminFee] = useState(existingFee?.amount ?? 0)
  const fee = useAmountText(adminFee, setAdminFee)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [step, setStep] = useState<Step>(firstStep(initialKind, !!existing))
  const form = useRef<HTMLDivElement>(null)
  // Each step is a screen of its own, so it starts at its top, however far the one before was scrolled.
  useLayoutEffect(() => {
    form.current!.closest('dialog')!.scrollTop = 0
  }, [step])
  // With the eye closed (FR-4.4) a typed amount stays visible, and a stored one shows once it is opened to be changed.
  // What is still owed is one too, so its step is passed over then.
  const [reviewed, setReviewed] = useState(!!existing || (!!letOff && money.hidden))
  const [amountSeen, setAmountSeen] = useState(!existing && !letOff)
  if (step === 'amount' && !amountSeen) setAmountSeen(true)
  const [kindOpen, setKindOpen] = useState(false)
  const [openList, setOpenList] = useState<'wallet' | 'toWallet' | null>(null)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [newCategoryIcon, setNewCategoryIcon] = useState(NEW_CATEGORY_ICON)
  const [newCategoryColor, setNewCategoryColor] = useState<string | null>(null)

  // Refunds pick the original expense category (FR-1.9).
  const categoryKind = kind === 'expense' || isRefund ? 'expense' : 'income'
  const categories = useCategoriesByUsage(categoryKind)
  const balances = useBalances()

  const type: TransactionDraft['type'] = kind === 'income' && isRefund ? 'refund' : kind
  const isTransfer = kind === 'transfer'
  const fromWallet = wallets.find((w) => w.id === walletId)
  const toWallet = isTransfer ? wallets.find((w) => w.id === toWalletId) : undefined
  const withPerson = isTransfer && (isPerson(fromWallet) || isPerson(toWallet))
  const selectable = offeredWallets(wallets, type, [walletId, existing?.walletId, ...(isTransfer ? [toWalletId, existing?.toWalletId] : [])])
  const selectedCategory = categories?.find((c) => c.id === categoryId)
  const needsNewCategory =
    !!selectedCategory &&
    needsNewCategoryFor({ isOther: isOtherCategory(selectedCategory), isRefund, existingCategoryId: existing?.categoryId, categoryId: selectedCategory.id })
  // Until the user picks a colour, rotate through the palette so new categories differ.
  const newColor = newCategoryColor ?? PICKER_COLORS[(categories?.length ?? 0) % PICKER_COLORS.length]
  // A typed name that already exists reuses that category, look included.
  const existingNamed = needsNewCategory ? findCategoryByName(categories ?? [], newCategoryName) : undefined
  const newLook = existingNamed && !isOtherCategory(existingNamed) ? existingNamed : { icon: newCategoryIcon, color: newColor }

  // Another category, kind or refund option takes a note away that was only tapped for the old one (FR-1.11).
  const noteCategoryId = isTransfer ? undefined : needsNewCategory ? existingNamed?.id : categoryId
  if (noteEntry.tappedFor !== undefined && noteEntry.tappedFor !== noteCategoryId) setNoteEntry({ text: '' })
  const note = noteEntry.text
  const changeNote = (entry: NoteEntry) => {
    setNoteEntry(entry)
    if (entry.text.trim()) setNoteRefusals(0)
  }

  const switchKind = (next: AddKind) => {
    setKind(next)
    setIsRefund(false)
    setCategoryId(undefined)
    setNewCategoryName('')
    setNewCategoryIcon(NEW_CATEGORY_ICON)
    setNewCategoryColor(null)
    setError(null)
    setNoteRefusals(0)
    setKindOpen(false)
    setOpenList(null)
    // A new entry restarts at the first step of that kind; an edit stays on its summary.
    if (!existing) {
      setReviewed(false)
      setStep(firstStep(next, false))
    }
  }

  const toggleRefund = () => {
    setIsRefund((r) => !r)
    setCategoryId(undefined)
  }

  // Yellow warnings before a wallet goes negative (FR-3.9), an archived one isn't left empty (FR-3.8), or more is
  // paid than is owed (FR-11.5). Who pays for something new isn't paying anything back, so that is not for a new
  // expense. What a stored one does to a debt is up to `overpaid`, because it may be an "Ikhlaskan".
  const paysDebt = isTransfer || !!letOff || !!existing
  const { warnings, past } = useMemo(() => {
    if (!balances || amount <= 0) return { warnings: [], past: [] }
    const original = [existing, existingFee].filter((tx) => tx !== undefined)
    const next = [{ type, amount, walletId, toWalletId: isTransfer ? toWalletId : undefined, date }]
    if (isTransfer && adminFee > 0) next.push({ type: 'expense', amount: adminFee, walletId, toWalletId: undefined, date })
    return {
      warnings: balanceWarnings(wallets, balances.balances, original, next, today),
      past: paysDebt ? overpaid(wallets, balances.transactions, next, today, existing).filter(({ person }) => !person.archived) : [],
    }
  }, [balances, wallets, existing, existingFee, type, amount, walletId, isTransfer, toWalletId, date, adminFee, paysDebt, today])

  /** What a copy would pay too much, once "Duplikat" was tapped. It saves at once and whatever the fields say, so it asks first. */
  const [copyPast, setCopyPast] = useState<Overpaid<Wallet>[]>([])

  /** Says what the user can correct: a missing note at its field, the rest above the button. */
  const refuse = (e: unknown) => {
    if (e instanceof NoteMissingError) setNoteRefusals((n) => n + 1)
    else if (e instanceof ValidationError) setError(e.message)
    else throw e
  }

  const save = async () => {
    if (saving) return
    // The amount step doesn't let more through, so something else was recorded with this person in the meantime.
    if (owed !== undefined && amount > owed) return setError(msg.people.letOffMax(money.rupiah(owed)))
    setSaving(true)
    setError(null)
    let finalCategoryId = categoryId
    let createdCategoryId: string | undefined
    try {
      // Only with a note: without one `saveTransaction` refuses below, and an empty category must not be there even for a moment.
      if (needsNewCategory && !noteProblem({ type, note })) {
        try {
          const result = await findOrCreateCategory(newCategoryName, categoryKind, { icon: newCategoryIcon, color: newColor })
          finalCategoryId = result.id
          if (result.created) createdCategoryId = result.id
        } catch (e) {
          setError(e instanceof Error ? e.message : m.newCategoryFailed)
          return
        }
      }
      const { alerts } = await saveTransaction(
        { type, amount, categoryId: finalCategoryId, walletId, toWalletId, date, time, note, adminFee: isTransfer ? adminFee : undefined },
        existing?.id,
      )
      onDone()
      showToast(existing ? m.changesSaved : m.saved)
      announceBudgetAlerts(alerts)
    } catch (e) {
      // Don't leave an unused category behind when the transaction itself was rejected.
      if (createdCategoryId) await deleteCategory(createdCategoryId).catch(() => {})
      refuse(e)
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!existing) return
    await deleteWithUndo(existing.id)
    onDone()
  }

  const duplicate = async () => {
    if (!existing) return
    setError(null)
    try {
      if (!copyPast.length) {
        const past = await overpaidByCopy(existing.id)
        if (past.length) return setCopyPast(past)
      }
      const result = await duplicateTransaction(existing.id, note)
      onDone()
      showToast(m.duplicated)
      if (result) announceBudgetAlerts(result.alerts)
    } catch (e) {
      // Its wallet is archived, or it is an old one without a note: say so and stay here.
      refuse(e)
    }
  }

  // Wallets whose opening balance is from a later date: this transaction won't change them (FR-3.10).
  const openedLater = [...new Set([fromWallet, toWallet])].filter((w): w is Wallet => !!w && date < w.initialDate)
  const steps = stepsFor(kind)
  const stepIndex = steps.indexOf(step)
  const advance = () => setStep(nextStep(kind, step, reviewed))
  const openDetails = () => {
    setReviewed(true)
    setStep('details')
  }
  const pickCategory = (id: string) => {
    setCategoryId(id)
    const picked = categories?.find((c) => c.id === id)
    setStep(stepAfterCategory({ isOther: !!picked && isOtherCategory(picked), isRefund, existingCategoryId: existing?.categoryId, categoryId: id }, reviewed))
  }
  const kindLabel = msg.types[kind]
  const tooMuch = owed !== undefined && amount > owed

  return (
    <div ref={form} className="space-y-4">
      {/* One step per screen: category, then amount, then the rest. Nothing else is shown
          while a step is open, so the sheet never looks crowded. */}
      <FormHeader onBack={stepIndex > 0 ? () => setStep(steps[stepIndex - 1]) : undefined} onClose={onDone}>
        {letOff ? (
          <p className="truncate">{msg.people.letOffTitle(letOff.person.name)}</p>
        ) : (
          <button
            type="button"
            aria-expanded={kindOpen}
            aria-label={m.kindLabel(kindLabel)}
            onClick={() => setKindOpen(!kindOpen)}
            className="flex min-h-11 max-w-full items-center gap-1.5"
          >
            <span className="truncate">{kindLabel}</span>
            <ChevronDown className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
          </button>
        )}
      </FormHeader>

      <OptionSheet
        open={kindOpen}
        onClose={() => setKindOpen(false)}
        title={m.kindTitle}
        value={kind}
        onSelect={switchKind}
        options={KINDS.map((k) => ({ value: k, label: msg.types[k] }))}
      />
      <>
          <div>
            <p className="label-caps">{m.step(stepIndex + 1, steps.length)}</p>
            <div className="mt-1.5 flex gap-1.5" aria-hidden="true">
              {steps.map((st, n) => (
                <span key={st} className={`h-1 flex-1 rounded-full ${n <= stepIndex ? 'bg-primary' : 'bg-border'}`} />
              ))}
            </div>
          </div>

          {step === 'category' && (
            <>
              <h3 className="text-xl font-bold tracking-tight">{isRefund ? m.refundFrom : m.pickCategory}</h3>
              {letOff && <p className="text-sm text-text-muted">{(kind === 'income' ? msg.people.letOffMeHint : msg.people.letOffHint)(letOff.person.name)}</p>}
              {kind === 'income' && !letOff && (
                <label className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-border px-4 py-2 text-sm">
                  <span>
                    <span className="font-semibold">{m.refundToggle}</span>
                    <span className="block text-xs text-text-muted">{m.refundHint}</span>
                  </span>
                  <input type="checkbox" checked={isRefund} onChange={toggleRefund} className="size-5 accent-primary" />
                </label>
              )}
              <div className="grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-border bg-border">
                {categories?.map((c) => {
                  const selected = c.id === categoryId
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => pickCategory(c.id)}
                      className={`flex min-h-[4.5rem] flex-col items-center justify-center gap-1.5 px-1 py-2 text-center text-xs leading-tight ${
                        selected ? 'bg-primary font-semibold text-on-primary' : 'bg-surface active:bg-surface-muted'
                      }`}
                    >
                      <span style={selected ? undefined : { color: c.color }} aria-hidden="true">
                        {createElement(iconFor(c.icon), { className: 'size-5', strokeWidth: 1.75 })}
                      </span>
                      <span className="line-clamp-2">{c.name}</span>
                    </button>
                  )
                })}
                {/* Blank cells keep the last row's hairlines complete. */}
                {Array.from({ length: (3 - ((categories?.length ?? 0) % 3)) % 3 }, (_, n) => (
                  <span key={n} className="bg-surface" aria-hidden="true" />
                ))}
              </div>
              {needsNewCategory && (
                <>
                  <label className="block">
                    <span className="label-caps">{m.newCategoryName}</span>
                    <span className="mt-1.5 flex items-center gap-3">
                      <IconBadge icon={newLook.icon} color={newLook.color} size="lg" />
                      <input
                        autoFocus
                        value={newCategoryName}
                        onChange={(e) => setNewCategoryName(e.target.value)}
                        maxLength={30}
                        placeholder={m.newCategoryPlaceholder}
                        className={inputClass.replace('mt-1.5 ', '')}
                      />
                    </span>
                    {existingNamed ? (
                      <span className="mt-1 block text-xs text-text-muted" role="status">
                        {isOtherCategory(existingNamed)
                          ? m.notOther
                          : m.existingCategory(existingNamed.name)}
                      </span>
                    ) : (
                      <span className="mt-1 block text-xs text-text-muted">{m.newCategoryRequired}</span>
                    )}
                  </label>
                  {!existingNamed && (
                    <>
                      <div>
                        <span className="label-caps">{msg.common.icon}</span>
                        {/* The ellipsis is the "Lainnya" placeholder, so a named category can't take it. */}
                        <IconPicker value={newCategoryIcon} color={newColor} onChange={setNewCategoryIcon} hide={['ellipsis']} />
                      </div>
                      <div>
                        <span className="label-caps">{msg.common.color}</span>
                        <ColorPicker value={newColor} onChange={setNewCategoryColor} />
                      </div>
                    </>
                  )}
                  <button type="button" onClick={advance} disabled={!newCategoryName.trim() || (!!existingNamed && isOtherCategory(existingNamed))} className={PRIMARY}>
                    {msg.common.next} <ArrowRight className="size-5" aria-hidden="true" />
                  </button>
                </>
              )}
            </>
          )}

          {step === 'amount' && (
            <>
              <div className="py-2 text-center">
                <h3 className="label-caps">
                  {selectedCategory && !isTransfer ? selectedCategory.name : withPerson ? transferTitle(fromWallet, toWallet) : m.amountOf[kind]}
                </h3>
                <p className={`mt-1 text-4xl leading-tight font-bold tracking-tight ${AMOUNT_INK[isRefund ? 'income' : kind]}`} aria-live="polite">
                  <span className="text-[1.75rem]">Rp</span> {formatNumber(amount)}
                </p>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  {(letOff ? [] : isTransfer ? QUICK_ADD_TRANSFER : QUICK_ADD).map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      onClick={() => setAmount((a) => addCapped(a, delta))}
                      className="min-h-9 rounded-full border border-border px-3 text-[13px] font-medium active:bg-surface-muted"
                    >
                      {quickLabel(delta)}
                    </button>
                  ))}
                  {amount > 0 && (
                    <button type="button" onClick={() => setAmount(0)} aria-label={m.resetAmount} className="grid size-9 place-items-center rounded-full border border-border text-text-muted">
                      <Undo2 className="size-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
                {owed !== undefined && (
                  <p key={String(tooMuch)} role={tooMuch ? 'alert' : undefined} className={`mt-3 text-[13px] ${tooMuch ? 'font-medium text-expense' : 'text-text-muted'}`}>
                    {msg.people.letOffMax(moneyFor(false).rupiah(owed))}
                  </p>
                )}
              </div>
              <AmountKeypad value={amount} onChange={setAmount} />
              <button type="button" onClick={openDetails} disabled={amount <= 0 || tooMuch} className={PRIMARY}>
                {msg.common.next} <ArrowRight className="size-5" aria-hidden="true" />
              </button>
            </>
          )}

          {step === 'details' && (
            <>
              {existing?.recurringId && (
                <p className="flex items-center gap-2 rounded-xl border border-border bg-surface-muted px-3 py-2 text-xs text-text-muted">
                  <Repeat className="size-4" aria-hidden="true" /> {m.fromRecurring}
                </p>
              )}
              <div className="border-t border-border">
                <SummaryRow label={m.amount} onClick={() => setStep('amount')}>
                  <span className={`text-xl font-bold tracking-tight ${AMOUNT_INK[isRefund ? 'income' : kind]}`}>{(amountSeen ? moneyFor(false) : money).rupiah(amount)}</span>
                </SummaryRow>
                {isTransfer ? (
                  <>
                    <WalletDropdown
                      label={m.from}
                      title={m.fromWallet}
                      peopleHeading={msg.people.group}
                      wallet={fromWallet}
                      wallets={selectable}
                      balances={balances?.balances}
                      open={openList === 'wallet'}
                      onToggle={() => setOpenList(openList === 'wallet' ? null : 'wallet')}
                      onPick={(from) => choose({ from })}
                    />
                    <WalletDropdown
                      label={m.to}
                      title={m.toWallet}
                      peopleHeading={msg.people.group}
                      wallet={toWallet}
                      wallets={selectable}
                      balances={balances?.balances}
                      open={openList === 'toWallet'}
                      onToggle={() => setOpenList(openList === 'toWallet' ? null : 'toWallet')}
                      onPick={(to) => choose({ to })}
                    />
                    <div className={ROW}>
                      <span className={ROW_LABEL}>{m.adminFee}</span>
                      <input aria-label={m.adminFee} placeholder={msg.common.optional} {...fee.input} className="min-w-0 flex-1 bg-transparent py-3 font-semibold placeholder:font-normal" />
                      <button
                        type="button"
                        onClick={() => toWalletId && choose({ from: toWalletId, to: walletId })}
                        className="flex min-h-11 shrink-0 items-center gap-1.5 text-[13px] font-semibold text-accent"
                      >
                        <ArrowDownUp className="size-4" aria-hidden="true" /> {m.swapWallets}
                      </button>
                    </div>
                    <FieldProblem id={fee.problemId}>{fee.problem}</FieldProblem>
                  </>
                ) : (
                  <>
                    <SummaryRow label={msg.common.category} onClick={() => setStep('category')}>
                      {selectedCategory ? (
                        <span className="flex items-center gap-2 text-[15px] font-semibold">
                          <span style={{ color: needsNewCategory ? newLook.color : selectedCategory.color }} aria-hidden="true">
                            {createElement(iconFor(needsNewCategory ? newLook.icon : selectedCategory.icon), { className: 'size-4', strokeWidth: 1.75 })}
                          </span>
                          <span className="truncate">{needsNewCategory && newCategoryName.trim() ? (existingNamed?.name ?? newCategoryName.trim()) : selectedCategory.name}</span>
                        </span>
                      ) : (
                        <span className="text-[15px] text-text-muted">{m.pickCategory}</span>
                      )}
                    </SummaryRow>
                    {letOff ? (
                      <div className={`${ROW} py-1.5`}>
                        <span className={ROW_LABEL}>{msg.people.group}</span>
                        <ChosenWallet wallet={letOff.person} balance={letOff.balance} />
                      </div>
                    ) : (
                      <WalletDropdown
                        label={isPerson(fromWallet) ? msg.people.group : msg.common.wallet}
                        title={m.chooseWallet}
                        peopleHeading={type === 'expense' ? msg.people.paidByGroup : msg.people.group}
                        wallet={fromWallet}
                        wallets={selectable}
                        balances={balances?.balances}
                        open={openList === 'wallet'}
                        onToggle={() => setOpenList(openList === 'wallet' ? null : 'wallet')}
                        onPick={(from) => choose({ from })}
                      />
                    )}
                  </>
                )}

                <div className={ROW}>
                  <span className={ROW_LABEL}>{m.time}</span>
                  {/* The native inputs cover their text so a tap opens the OS picker directly. */}
                  <span className="relative flex min-h-12 flex-1 flex-wrap items-center gap-x-2 gap-y-1 py-1.5 text-[15px] font-semibold">
                    {date === today ? msg.dates.todayWith(formatDayShort(date)) : formatRelativeDay(date, today)}
                    {isScheduled({ date }, today) && <ScheduledTag />}
                    <DateInput value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label={m.date} className="absolute inset-0 opacity-0" />
                  </span>
                  <span className="relative flex min-h-12 w-16 items-center justify-end text-[15px] font-semibold">
                    {time}
                    <input type="time" value={time} onChange={(e) => e.target.value && setTime(e.target.value)} aria-label={m.hour} className="absolute inset-0 opacity-0" />
                  </span>
                </div>

                <NoteField required={needsNote(type)} note={note} categoryId={noteCategoryId} transactions={balances?.transactions} refusals={noteRefusals} onChange={changeNote} />
              </div>

              {openedLater.map((w) => (
                <WarningNote key={w.id}>{(isPerson(w) ? msg.people : m).beforeOpening(w.name, formatDayShortYear(w.initialDate))}</WarningNote>
              ))}
              {warnings.map(({ wallet, balance, kind }) => (
                <WarningNote key={wallet.id}>
                  {/* Below 0 is what the last one is about, so it says so with the eye closed too. */}
                  {kind === 'archived'
                    ? isPerson(wallet)
                      ? archivedText(wallet.name, balance, money)
                      : m.archivedWarning(wallet.name, money.rupiah(balance))
                    : m.negativeWarning(wallet.name, `-${money.rupiah(-balance)}`)}
                </WarningNote>
              ))}
              {past.map(({ person, before, after, planned }) => (
                <WarningNote key={person.id}>{pastDebtText(person.name, before, after, money, planned)}</WarningNote>
              ))}

              {error && (
                <p role="alert" className="rounded-xl border border-expense/30 bg-expense-soft px-4 py-3 text-sm font-medium text-expense">
                  {error}
                </p>
              )}

              <AsyncButton icon={<Check className="size-5" aria-hidden="true" />} onClick={save} className={PRIMARY}>
                {existing ? m.saveChanges : isTransfer && !withPerson ? msg.types.transfer : msg.common.save}
              </AsyncButton>

              {existing && (
                <div ref={copyPast.length ? bringIntoView : undefined} className="scroll-mb-4 space-y-3">
                  {copyPast.map(({ person, before, after, planned }) => (
                    <WarningNote key={person.id}>{pastDebtText(person.name, before, after, money, planned)}</WarningNote>
                  ))}
                  <div className="grid grid-cols-2 gap-2">
                    <AsyncButton
                      icon={<CopyPlus className="size-4 shrink-0" aria-hidden="true" />}
                      spinnerClassName="size-4"
                      onClick={duplicate}
                      className="flex min-h-12 items-center justify-center gap-2 rounded-full border border-border px-3 text-sm leading-tight font-semibold active:bg-surface-muted"
                    >
                      {copyPast.length ? m.duplicateAnyway : m.duplicate}
                    </AsyncButton>
                    <AsyncButton
                      icon={<Trash2 className="size-4" aria-hidden="true" />}
                      spinnerClassName="size-4"
                      onClick={remove}
                      className="flex min-h-12 items-center justify-center gap-2 rounded-full border border-expense/30 text-sm font-semibold text-expense active:bg-expense-soft"
                    >
                      {msg.common.delete}
                    </AsyncButton>
                  </div>
                </div>
              )}
            </>
          )}
        </>
    </div>
  )
}

/** What is being recorded, between the way back to the step before and the button that closes the form. */
export function FormHeader({ onBack, onClose, children }: { onBack?: () => void; onClose: () => void; children: ReactNode }) {
  const msg = useT()
  return (
    <div className="flex items-center gap-1">
      {onBack && (
        <button type="button" onClick={onBack} aria-label={msg.transaction.prevStep} className="-ml-3 grid size-11 shrink-0 place-items-center rounded-full">
          <ChevronLeft className="size-5" aria-hidden="true" />
        </button>
      )}
      <div className="min-w-0 flex-1 text-lg font-bold tracking-tight">{children}</div>
      <button type="button" onClick={onClose} aria-label={msg.common.close} className="grid size-11 shrink-0 place-items-center rounded-full border border-border active:bg-surface-muted">
        <X className="size-5" aria-hidden="true" />
      </button>
    </div>
  )
}

const PRIMARY =
  'flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 font-semibold text-on-primary active:opacity-90 disabled:opacity-40'
const ROW = 'flex min-h-12 items-center gap-3 border-b border-border'
const ROW_LABEL = 'w-20 shrink-0 text-[13px] text-text-muted'

/** A filled-in line on the last step; tapping it goes back to that step to change it. */
function SummaryRow({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  const msg = useT()
  return (
    <button type="button" onClick={onClick} className={`${ROW} w-full py-1.5 text-left`}>
      <span className={ROW_LABEL}>{label}</span>
      <span className="min-w-0 flex-1">{children}</span>
      <span className="text-[13px] font-semibold text-accent">{msg.common.change}</span>
    </button>
  )
}

/**
 * The note, with suggestions to tap right below it (FR-1.11). Typing may need more room for them, but
 * only a tap on one of them gives it back. If leaving the field did, the tap that ends the typing would
 * land on something else.
 */
function NoteField({
  required,
  note,
  categoryId,
  transactions,
  refusals,
  onChange,
}: {
  required: boolean
  note: string
  /** Where the suggestions come from; a transfer and a category that is still to be made have none. */
  categoryId?: string
  /** All of them, once they are read. */
  transactions?: Transaction[]
  /** How often saving or copying was refused because the note is missing. */
  refusals: number
  onChange: (entry: NoteEntry) => void
}) {
  const msg = useT()
  const m = msg.transaction
  const today = useToday()
  const suggestions = useMemo(() => (transactions && categoryId ? noteSuggestions(transactions, categoryId, today) : []), [transactions, categoryId, today])
  // Not only where it is required here: Duplikat copies what is stored, and the form may have become a transfer.
  const problem = refusals > 0 && !note.trim() ? msg.validation.noteRequired : null
  const block = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  /** The note as it was stored or tapped last, whatever was typed since. */
  const [kept, setKept] = useState(note)
  const [typing, setTyping] = useState(false)
  /** The height the suggestions have had since the typing began, however few are left. */
  const [room, setRoom] = useState<number>()
  const keepRoom = () => setRoom(list.current?.offsetHeight)
  const problemId = useId()

  useEffect(() => {
    if (refusals > 0) bringIntoView(block.current)
  }, [refusals])

  // The phone itself only makes room for the field when its keyboard opens, and not for the suggestions.
  useEffect(() => {
    const look = () => document.activeElement === input.current && bringIntoView(block.current)
    window.visualViewport?.addEventListener('resize', look)
    return () => window.visualViewport?.removeEventListener('resize', look)
  }, [])

  return (
    <div
      ref={block}
      onBlur={(e) => {
        // The Tab key goes from the field to the suggestions as they are filtered, so the typing isn't over then.
        if (e.currentTarget.contains(e.relatedTarget)) return
        keepRoom()
        setTyping(false)
      }}
    >
      <label className={ROW}>
        <span className={ROW_LABEL}>{m.note}</span>
        <input
          ref={input}
          value={note}
          onChange={(e) => {
            keepRoom()
            setTyping(true)
            onChange({ text: e.target.value })
          }}
          maxLength={NOTE_MAX}
          placeholder={required ? m.notePlaceholder : msg.common.optional}
          aria-required={required}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? problemId : undefined}
          className="min-w-0 flex-1 bg-transparent py-3"
        />
      </label>
      {/* A new one every time, so that a screen reader says it again. */}
      <FieldProblem key={refusals} id={problemId}>
        {problem}
      </FieldProblem>
      {suggestions.length > 0 && (
        <div ref={list} role="group" aria-label={m.noteSuggestions} style={{ minHeight: room }} className="mt-2 flex flex-wrap content-start gap-2">
          {shownSuggestions(suggestions, kept, typing ? note : undefined).map((suggestion) => {
            const chosen = !typing && sameNote(suggestion, note)
            return (
              <button
                key={suggestion}
                type="button"
                aria-pressed={chosen}
                // The field keeps the focus until the tap is over, because without it the other suggestions come back.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  input.current?.blur()
                  setTyping(false)
                  setRoom(undefined)
                  setKept(suggestion)
                  onChange(chosen ? { text: '' } : { text: suggestion, tappedFor: categoryId })
                }}
                className={`min-h-11 max-w-[calc(50%-0.25rem)] rounded-full px-4 text-[13px] leading-tight font-medium ${chosen ? 'glass-ink' : 'glass text-text-muted'}`}
              >
                <span className="line-clamp-2 wrap-anywhere">{suggestion}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** The wallet in a summary line: its balance beside it, or below a person what is owed. */
function ChosenWallet({ wallet, balance }: { wallet: Wallet; balance: number }) {
  const money = useMoney()
  const person = isPerson(wallet)
  return (
    <span className="min-w-0 flex-1 text-[15px] font-semibold">
      <span className="flex items-center gap-2">
        <span className="size-2 shrink-0 rounded-full" style={{ background: wallet.color }} aria-hidden="true" />
        <span className="truncate">{wallet.name}</span>
        {!person && <span className="shrink-0 text-[13px] font-normal text-text-muted">{money.rupiah(balance)}</span>}
      </span>
      {person && <span className="block pl-4 text-[13px] font-normal text-text-muted">{debtDetail(balance, money)}</span>}
    </span>
  )
}

/** A summary line; tapping it opens the wallets as a bottom sheet. */
function WalletDropdown({
  label,
  title,
  peopleHeading,
  wallet,
  wallets,
  balances,
  open,
  onToggle,
  onPick,
}: {
  label: string
  /** Heading of the wallet list. */
  title: string
  /** And of the people at its end. */
  peopleHeading: string
  wallet?: Wallet
  wallets: Wallet[]
  balances?: Map<string, number>
  open: boolean
  onToggle: () => void
  onPick: (id: string) => void
}) {
  const msg = useT()
  const money = useMoney()
  return (
    <div className="border-b border-border">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-12 w-full items-center gap-3 py-1.5 text-left">
        <span className={ROW_LABEL}>{label}</span>
        {wallet ? (
          <ChosenWallet wallet={wallet} balance={balances?.get(wallet.id) ?? 0} />
        ) : (
          <span className="min-w-0 flex-1 text-[15px] text-text-muted">{msg.transaction.chooseWallet}</span>
        )}
        <ChevronDown className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
      </button>
      <OptionSheet
        open={open}
        onClose={() => open && onToggle()}
        title={title}
        value={wallet?.id}
        onSelect={onPick}
        options={walletOptions(wallets, peopleHeading, balanceShown(balances, money))}
      />
    </div>
  )
}
