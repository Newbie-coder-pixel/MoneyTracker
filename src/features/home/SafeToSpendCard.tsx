import { ChevronRight, X } from 'lucide-react'
import { Link } from 'react-router'
import { AsyncButton } from '../../components/AsyncButton'
import { showToast } from '../../components/toast'
import { dismissSalary, startPeriodEarly } from '../../db/payday'
import { useMoney } from '../../hooks/useMoney'
import { useT } from '../../i18n/useT'
import { formatDayShort } from '../../lib/dates'
import type { EarlySalary } from '../../lib/earlySalary'
import { monthPeriodName } from '../../lib/period'
import type { SafeToSpend } from '../../lib/safeToSpend'

type Props = {
  safe: SafeToSpend
  /** Something came in during this period. */
  hasIncome: boolean
  /** There is a schedule that still records an expense. Without one, the rent isn't in the sum. */
  hasBills: boolean
  /** It came before the next period, which can start on its date instead. */
  salary: EarlySalary | null
  onOpen: () => void
}

/** "Aman dibelanjakan" on Beranda (FR-4.5). The sheet behind it has the whole sum. */
export function SafeToSpendCard({ safe, hasIncome, hasBills, salary, onOpen }: Props) {
  const t = useT()
  const m = t.safe
  const money = useMoney()
  const until = formatDayShort(safe.until)
  // That there is too little is an amount as well: with the eye closed it looks as if there is enough.
  const state = money.hidden ? 'fine' : safe.state

  return (
    <section className="card overflow-hidden">
      <button type="button" aria-haspopup="dialog" onClick={onOpen} className="flex w-full items-center gap-3 p-4 text-left">
        <span className="min-w-0 flex-1">
          <span className="label-caps block">{m.today}</span>
          <span className="mt-1 block text-2xl leading-8 font-bold tracking-tight">{money.rupiah(Math.max(0, safe.left))}</span>
          {state === 'over' && <span className="block text-[13px] font-medium text-expense">{m.over(money.rupiah(-safe.left))}</span>}
          {state === 'short' && <span className="block text-[13px] font-medium text-expense">{m.short(money.rupiah(safe.missing), until)}</span>}
          {state === 'short' && safe.usedOfKept > 0 && <span className="block text-[13px] font-medium text-warning">{m.keptAllUsed}</span>}
          {state === 'short' && !hasIncome && <span className="block text-[13px] text-text-muted">{m.noIncome}</span>}
          {state === 'keeping' && <span className="block text-[13px] font-medium text-warning">{m.usesKept(money.rupiah(safe.usedOfKept))}</span>}
          {(state === 'fine' || state === 'over') && <span className="block text-[13px] text-text-muted">{m.until(money.rupiah(safe.safe), until)}</span>}
        </span>
        <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
      </button>
      {salary && <SalaryQuestion salary={salary} />}
      {!hasBills && (
        <Link to="/lainnya/rutin/baru" className="flex min-h-12 items-center gap-3 border-t border-border px-4 py-2.5 text-[13px]">
          <span className="min-w-0 flex-1 text-text-muted">{m.noSchedule}</span>
          <span className="shrink-0 font-semibold text-accent">{t.common.add}</span>
        </Link>
      )}
    </section>
  )
}

/** "Gaji sudah masuk?" With the eye closed as well: it says nothing about how much there is. */
function SalaryQuestion({ salary }: { salary: EarlySalary }) {
  const t = useT()
  const date = formatDayShort(salary.date)

  const start = async () => {
    const { period, undo } = await startPeriodEarly(salary)
    showToast(t.history.periodStarts(monthPeriodName(period), date), { duration: 5000, action: { label: t.transaction.undo, onClick: () => void undo() } })
  }

  return (
    <div className="border-t border-border px-4 py-3">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-[13px] font-medium text-balance">{t.safe.salaryIn(date)}</p>
        <button type="button" aria-label={t.common.close} onClick={() => void dismissSalary(salary)} className="-my-3 -mr-3 grid size-11 shrink-0 place-items-center rounded-full">
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
      <AsyncButton onClick={start} className="mt-2 flex min-h-11 items-center rounded-full bg-primary px-4 text-sm font-semibold text-on-primary">
        {t.safe.startPeriod}
      </AsyncButton>
    </div>
  )
}
