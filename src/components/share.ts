export type ShareResult = 'shared' | 'cancelled' | 'refused'

/**
 * Whether there is a share menu that may take this very file. A "yes" is not the last word:
 * Chrome says it about any file, and refuses a .json one only when it is really shared.
 */
export const canShareFile = (file: File): boolean => navigator.canShare?.({ files: [file] }) ?? false

/**
 * Opens the phone's share menu. Browsers only allow that right after a tap, so nothing may be
 * waited for between the tap and this. Without a title or text: an iPhone would save those as
 * a file of their own. Closing the menu is "cancelled"; anything else that fails is "refused".
 */
export async function shareFile(file: File): Promise<ShareResult> {
  try {
    await navigator.share({ files: [file] })
    return 'shared'
  } catch (e) {
    return (e as Error).name === 'AbortError' ? 'cancelled' : 'refused'
  }
}
