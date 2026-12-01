import { CalendarCheck, Shuffle } from 'lucide-react'
import type { ReactNode } from 'react'
import { inputClass } from '../../components/Pickers'
import type { WeekendRule } from '../../db/types'
import { todayKey } from '../../lib/dates'
import { monthPeriodLabel, monthPeriodOf } from '../../lib/period'
import { choiceToSetting, DAY_OPTIONS, WEEKEND_OPTIONS, type PaydayChoice } from './payday'

/**
 * Payday picker shared by onboarding and Pengaturan. Every month period (Beranda,
 * Riwayat, Statistik, Budget) is cut from this choice. `value` null = not chosen yet.
 */
export function PaydayPicker({ value, onChange }: { value: PaydayChoice | null; onChange: (choice: PaydayChoice) => void }) {
  const fixed = value && !value.irregular ? value : null
  const base: PaydayChoice = value ?? { irregular: false, day: 25, weekend: 'before' }
  const preview = value && monthPeriodLabel(monthPeriodOf(todayKey(), choiceToSetting(value)))

  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label="Jenis gajian" className="space-y-2">
        <Option
          checked={!!fixed}
          onSelect={() => onChange({ ...base, irregular: false, day: base.irregular ? 25 : base.day, weekend: base.irregular ? 'before' : base.weekend })}
          icon={<CalendarCheck className="size-5" aria-hidden="true" />}
          title="Tanggal tetap tiap bulan"
          hint="Karyawan dengan tanggal gajian tetap."
        />
        <Option
          checked={!!value?.irregular}
          onSelect={() => onChange({ ...base, irregular: true })}
          icon={<Shuffle className="size-5" aria-hidden="true" />}
          title="Tidak tentu"
          hint="Freelance, usaha, atau gaji tidak di tanggal tetap. Dihitung per bulan kalender (tgl 1 – akhir bulan)."
        />
      </div>

      {fixed && (
        <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <label className="block">
            <span className="label-caps">Tanggal gajian</span>
            <select value={fixed.day} onChange={(e) => onChange({ ...fixed, day: Number(e.target.value) })} className={inputClass}>
              {DAY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label-caps">Kalau jatuh di Sabtu/Minggu, gaji masuk</span>
            <select value={fixed.weekend} onChange={(e) => onChange({ ...fixed, weekend: e.target.value as WeekendRule })} className={inputClass}>
              {WEEKEND_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {preview && (
        <p className="rounded-xl border border-border bg-surface-muted px-4 py-3 text-sm" aria-live="polite">
          Periode sekarang: <b>{preview}</b>
        </p>
      )}
    </div>
  )
}

function Option({ checked, onSelect, icon, title, hint }: { checked: boolean; onSelect: () => void; icon: ReactNode; title: string; hint: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={`flex w-full items-start gap-3 rounded-xl border p-4 text-left ${checked ? 'border-primary bg-surface' : 'border-border bg-surface'}`}
    >
      <span className={`grid size-9 shrink-0 place-items-center rounded-lg border ${checked ? 'border-primary bg-primary text-on-primary' : 'border-border bg-surface-muted'}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block text-[13px] text-text-muted">{hint}</span>
      </span>
      <span aria-hidden="true" className={`mt-1 grid size-5 shrink-0 place-items-center rounded-full border-2 ${checked ? 'border-primary' : 'border-border'}`}>
        {checked && <span className="size-2.5 rounded-full bg-primary" />}
      </span>
    </button>
  )
}
