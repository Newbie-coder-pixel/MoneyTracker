import { expect, it } from 'vitest'
import type { RestorePreview } from '../../db/restore'
import { review } from './reviewed'

const preview = (over: Partial<RestorePreview> = {}): RestorePreview => ({
  mode: 'merge',
  choices: {},
  today: '2026-12-30',
  now: { balance: 1, transactions: 1, wallets: 1, people: 1, categories: 1, budgets: 1, recurring: 1 },
  questions: [],
  ...over,
})

it('asks to check again when the date or the numbers change by themselves, not after an answer', () => {
  const first = review(undefined, preview())
  expect(first.outdated).toBe(false)
  // The same numbers, calculated again: nothing to do.
  expect(review(first, preview())).toBe(first)

  const answered = review(first, preview({ choices: { bca: 'backup' } }))
  expect(answered).toMatchObject({ outdated: false, preview: { choices: { bca: 'backup' } } })

  const nextDay = review(answered, preview({ choices: { bca: 'backup' }, today: '2026-12-31' }))
  expect(nextDay).toMatchObject({ outdated: true, preview: { today: '2026-12-31', choices: { bca: 'backup' } } })
  expect(review(answered, preview({ choices: { bca: 'backup' }, now: { ...first.preview.now, transactions: 2 } })).outdated).toBe(true)

  // Answering a question in the meantime doesn't count as having checked the rest.
  expect(review(nextDay, preview({ choices: { bca: 'phone' }, today: '2026-12-31' })).outdated).toBe(true)
})
