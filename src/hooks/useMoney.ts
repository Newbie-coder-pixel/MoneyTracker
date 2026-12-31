import { createContext, useContext } from 'react'
import { moneyFor, type Money } from '../lib/money'

/**
 * Whether the amounts below this are hidden (FR-4.4). `RootLayout` passes on what the eye on Beranda
 * says, and the preview of a restore has an eye of its own. Without either they are hidden.
 */
export const AmountsHidden = createContext(true)

/** Every amount on a screen is written with this, never with `formatRupiah` itself (.oxlintrc.json). */
export const useMoney = (): Money => moneyFor(useContext(AmountsHidden))
