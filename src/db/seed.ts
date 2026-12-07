import { allMessages, t, type Messages } from '../i18n'
import { todayKey } from '../lib/dates'
import type { Category, Wallet } from './types'
import { db } from './schema'

type SeedCategoryId = keyof Messages['seed']['categories']
type SeedCategory = Pick<Category, 'kind' | 'icon' | 'color' | 'systemKey'> & { id: SeedCategoryId }

// Deterministic ids make seeding idempotent (StrictMode double effects, two open tabs).
// Order follows FR-2.2 / FR-2.3.
const EXPENSE: SeedCategory[] = [
  { id: 'cat-food', kind: 'expense', icon: 'utensils', color: '#dc2626' },
  { id: 'cat-transport', kind: 'expense', icon: 'bike', color: '#0d9488' },
  { id: 'cat-groceries', kind: 'expense', icon: 'shopping-bag', color: '#d97706' },
  { id: 'cat-housing', kind: 'expense', icon: 'house', color: '#475569' },
  { id: 'cat-bills', kind: 'expense', icon: 'receipt', color: '#2563eb' },
  { id: 'cat-phone', kind: 'expense', icon: 'wifi', color: '#0891b2' },
  { id: 'cat-fun', kind: 'expense', icon: 'gamepad', color: '#7c3aed' },
  { id: 'cat-health', kind: 'expense', icon: 'heart-pulse', color: '#db2777' },
  { id: 'cat-education', kind: 'expense', icon: 'graduation-cap', color: '#4f46e5' },
  { id: 'cat-care', kind: 'expense', icon: 'shirt', color: '#c026d3' },
  { id: 'cat-social', kind: 'expense', icon: 'gift', color: '#ea580c' },
  { id: 'cat-debt', kind: 'expense', icon: 'credit-card', color: '#65a30d' },
  { id: 'cat-admin-fee', kind: 'expense', icon: 'landmark', color: '#78716c', systemKey: 'admin-fee' },
  { id: 'cat-other-expense', kind: 'expense', icon: 'ellipsis', color: '#78716c', systemKey: 'other-expense' },
]

const INCOME: SeedCategory[] = [
  { id: 'cat-salary', kind: 'income', icon: 'briefcase', color: '#059669' },
  { id: 'cat-bonus', kind: 'income', icon: 'sparkles', color: '#d97706' },
  { id: 'cat-freelance', kind: 'income', icon: 'laptop', color: '#2563eb' },
  { id: 'cat-gift-income', kind: 'income', icon: 'gift', color: '#db2777' },
  { id: 'cat-other-income', kind: 'income', icon: 'ellipsis', color: '#78716c', systemKey: 'other-income' },
]

export const CASH_WALLET_ID = 'wallet-cash' satisfies keyof Messages['seed']['wallets']

export function defaultCategories(now = Date.now()): Category[] {
  const names = t().seed.categories
  return [...EXPENSE, ...INCOME].map((c, i) => ({ ...c, name: names[c.id], isDefault: true, archived: false, order: i, createdAt: now }))
}

export function defaultCashWallet(now = Date.now()): Wallet {
  return {
    id: CASH_WALLET_ID,
    name: t().seed.wallets[CASH_WALLET_ID],
    type: 'cash',
    color: '#059669',
    icon: 'banknote',
    initialBalance: 0,
    initialDate: todayKey(),
    includeInTotal: true,
    archived: false,
    order: 0,
    createdAt: now,
  }
}

/** Seeds default categories and the Cash wallet on first run (FR-2.2, FR-2.3, FR-3.6). */
export async function ensureSeeded(): Promise<void> {
  await db.transaction('rw', db.categories, db.wallets, async () => {
    if ((await db.categories.count()) === 0) await db.categories.bulkPut(defaultCategories())
    if ((await db.wallets.count()) === 0) await db.wallets.put(defaultCashWallet())
  })
}

/**
 * Renames the seeded categories and the Cash wallet to the current language, but only
 * rows whose name is still exactly a default name (in any language): anything the
 * user renamed is left alone. Runs at startup, after a language switch and after a
 * restore, so a backup made in another language follows this device's language.
 */
export async function syncSeedNames(): Promise<void> {
  const target = t().seed
  const known = allMessages().map((m) => m.seed)
  await db.transaction('rw', db.categories, db.wallets, async () => {
    for (const id of Object.keys(target.categories) as SeedCategoryId[]) {
      const row = await db.categories.get(id)
      const name = target.categories[id]
      if (row && row.name !== name && known.some((k) => k.categories[id] === row.name)) await db.categories.update(id, { name })
    }
    const cash = await db.wallets.get(CASH_WALLET_ID)
    const cashName = target.wallets[CASH_WALLET_ID]
    if (cash && cash.name !== cashName && known.some((k) => k.wallets[CASH_WALLET_ID] === cash.name)) await db.wallets.update(CASH_WALLET_ID, { name: cashName })
  })
}
