import { t } from '../i18n'

/**
 * Whether the browser may evict this device's data (FR-9.5). Everything lives in
 * IndexedDB only, so the Pengaturan screen says plainly how safe it is.
 */
export interface StorageFacts {
  /** `navigator.storage.persisted` exists. */
  supported: boolean
  /** The browser granted persistent storage. */
  persisted: boolean
  /** Running as an installed app (home screen). */
  standalone: boolean
  ios: boolean
}

export interface StorageStatus {
  safe: boolean
  label: string
  hint: string
  /** Offer a button that asks the browser for persistent storage. */
  canRequest: boolean
}

export function storageStatus({ supported, persisted, standalone, ios }: StorageFacts): StorageStatus {
  const m = t().storage
  if (persisted) return { safe: true, label: m.protectedLabel, hint: m.protectedHint, canRequest: false }
  // Safari deletes script-written data of sites not opened for 7 days, unless installed.
  if (ios && !standalone) return { safe: false, label: m.iosLabel, hint: m.iosHint, canRequest: supported }
  return { safe: false, label: m.unprotectedLabel, hint: supported ? m.unprotectedHint : m.unsupportedHint, canRequest: supported }
}
