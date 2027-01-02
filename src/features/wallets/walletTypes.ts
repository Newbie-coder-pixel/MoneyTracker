import type { Wallet, WalletType } from '../../db/types'
import { isPerson } from '../../lib/people'

/** One of the user's own. A person has pages of their own (features/people). */
export type OwnWallet = Wallet & { type: Exclude<WalletType, 'person'> }
export const isOwnWallet = (wallet: Wallet | undefined): wallet is OwnWallet => !!wallet && !isPerson(wallet)

/** Display names are in the messages: `wallets.types[type]` and `wallets.groups[group]`. */
export type WalletGroup = 'cash' | 'bank' | 'credit'

export const WALLET_TYPES: { type: OwnWallet['type']; icon: string; color: string; group: WalletGroup }[] = [
  { type: 'cash', icon: 'banknote', color: '#059669', group: 'cash' },
  { type: 'ewallet', icon: 'smartphone', color: '#0891b2', group: 'cash' },
  { type: 'bank', icon: 'landmark', color: '#2563eb', group: 'bank' },
  { type: 'credit', icon: 'credit-card', color: '#dc2626', group: 'credit' },
]

/** Common Indonesian providers offered as a dropdown during onboarding; anything else is typed in. */
export const EWALLET_NAMES = ['GoPay', 'OVO', 'DANA', 'ShopeePay', 'LinkAja', 'AstraPay', 'i.saku', 'Sakuku', 'DOKU']
export const BANK_NAMES = [
  'BCA',
  'BRI',
  'BNI',
  'Mandiri',
  'BSI',
  'BTN',
  'CIMB Niaga',
  'Permata',
  'Danamon',
  'OCBC',
  'Maybank',
  'Panin',
  'Bank Mega',
  'BJB',
  'Bank DKI',
  'Bank Jago',
  'SeaBank',
  'Jenius',
  'blu by BCA Digital',
  'Allo Bank',
  'Superbank',
]

export const walletTypeInfo = (type: OwnWallet['type']) => WALLET_TYPES.find((t) => t.type === type)!
