import { WarningNote } from '../../components/WarningNote'
import { useT } from '../../i18n/useT'
import { formatDayShortYear } from '../../lib/dates'
import { formatNumber } from '../../lib/money'
import type { TooManyMissed } from '../../lib/recurring'

/** Says that the schedules missed more dates than can be real, so that none of them is recorded until that is put right (FR-7.4). */
export function TooManyMissedNote({ missed }: { missed: TooManyMissed }) {
  const m = useT().recurring
  return <WarningNote>{m.tooManyMissed(formatNumber(missed.dates), missed.name, formatDayShortYear(missed.startDate))}</WarningNote>
}
