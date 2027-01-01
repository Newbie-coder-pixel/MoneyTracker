/**
 * Push texts in the user's chosen language (the app sends `lang` with its
 * registration). Always generic: never amounts or names (FR-8.5). Kept separate from
 * src/i18n because the functions are built on their own.
 */

export type Lang = 'id' | 'en'

export const DEFAULT_LANG: Lang = 'id'

export const isLang = (value: unknown): value is Lang => value === 'id' || value === 'en'

/** The stored language, or the default for registrations made before languages existed. */
export const langOf = (value: unknown): Lang => (isLang(value) ? value : DEFAULT_LANG)

interface PushTexts {
  dailyBody: string
  /** The "record now" action button on the daily reminder (Android). */
  dailyAction: string
  billTitle: string
  creditTitle: string
  /** offset 0 = today, 1 = tomorrow, n = in n days. */
  dueBody: (offset: number) => string
  testBody: string
  errors: {
    badBody: string
    badSubscription: string
    badTime: string
    badTimezone: string
    badLang: string
    tooManyDevices: string
    notConfigured: string
    notRegistered: string
    expired: string
    sendFailed: string
    tooManyRequests: string
    /** Everything unexpected. The reason is only in the log of the server. */
    serverProblem: string
  }
}

export const PUSH_TEXTS: Record<Lang, PushTexts> = {
  id: {
    dailyBody: 'Sudah catat pengeluaran hari ini?',
    dailyAction: 'Catat sekarang',
    billTitle: 'Tagihan rutin',
    creditTitle: 'Kartu kredit',
    dueBody: (offset) => `Jatuh tempo ${offset === 0 ? 'hari ini' : offset === 1 ? 'besok' : `${offset} hari lagi`}. Buka aplikasi untuk detailnya.`,
    testBody: 'Notifikasi uji berhasil. Pengingat harian akan muncul seperti ini.',
    errors: {
      badBody: 'Body tidak valid',
      badSubscription: 'Subscription tidak valid',
      badTime: 'Jam tidak valid',
      badTimezone: 'Zona waktu tidak valid',
      badLang: 'Bahasa tidak valid',
      tooManyDevices: 'Batas perangkat tercapai',
      notConfigured: 'Server push belum dikonfigurasi',
      notRegistered: 'Tidak terdaftar',
      expired: 'Subscription kedaluwarsa',
      sendFailed: 'Gagal mengirim',
      tooManyRequests: 'Terlalu banyak permintaan. Coba lagi beberapa menit lagi.',
      serverProblem: 'Server sedang bermasalah. Coba lagi nanti.',
    },
  },
  en: {
    dailyBody: "Have you recorded today's expenses?",
    dailyAction: 'Record now',
    billTitle: 'Recurring bill',
    creditTitle: 'Credit card',
    dueBody: (offset) => `Due ${offset === 0 ? 'today' : offset === 1 ? 'tomorrow' : `in ${offset} days`}. Open the app for details.`,
    testBody: 'Test notification worked. Daily reminders will look like this.',
    errors: {
      badBody: 'Invalid body',
      badSubscription: 'Invalid subscription',
      badTime: 'Invalid time',
      badTimezone: 'Invalid time zone',
      badLang: 'Invalid language',
      tooManyDevices: 'Device limit reached',
      notConfigured: 'Push server is not configured',
      notRegistered: 'Not registered',
      expired: 'Subscription expired',
      sendFailed: 'Sending failed',
      tooManyRequests: 'Too many requests. Try again in a few minutes.',
      serverProblem: 'The server has a problem. Try again later.',
    },
  },
}
