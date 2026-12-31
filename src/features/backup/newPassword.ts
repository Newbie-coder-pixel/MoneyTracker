import { strongPassword } from '../../lib/protectedBackup'

// Saving a new password means going to another app, and this screen may have been left before its
// file is made. On the way back the same password has to be there: with another one, the password
// that was just saved would not open the file. It is in memory only, never stored, and gone as soon
// as a file has left the phone, all data is deleted or the app is started again.

export interface NewPassword {
  generated: string
  /** What the user typed instead, or null as long as the file gets the generated one. */
  typed: string | null
}

let waiting: NewPassword | null = null

/** The password that waits for its file, or else a new one. A field that was left empty isn't worth coming back to. */
export const newPassword = (): NewPassword => (waiting = { generated: waiting?.generated ?? strongPassword(), typed: waiting?.typed || null })

export const changePassword = (change: Partial<NewPassword>): NewPassword => (waiting = { ...(waiting ?? newPassword()), ...change })

/** A file has left the phone: the next one gets a password of its own. */
export const forgetPassword = (): void => {
  waiting = null
}
