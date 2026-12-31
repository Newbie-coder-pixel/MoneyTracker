import { strongPassword } from '../../lib/protectedBackup'

// Saving a generated password means going to another app, and the PIN lock may close this screen
// in the meantime. On the way back the same password has to be there: with a new one, the password
// that was just saved would not open the file. It is in memory only, never stored, and gone as
// soon as a file has left the phone or the app is started again.

let waiting: string | null = null

/** The password that waits for its file, or else a new one. */
export const generatedPassword = (): string => (waiting ??= strongPassword())

export const anotherPassword = (): string => (waiting = strongPassword())

/** A file has left the phone: the next one gets a password of its own. */
export const forgetPassword = (): void => {
  waiting = null
}
