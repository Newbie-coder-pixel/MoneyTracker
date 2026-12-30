import { samePreview, type RestorePreview } from '../../db/restore'

/** The preview in front of the user. */
export interface Reviewed {
  preview: RestorePreview
  /** Its numbers changed by themselves, so the user has to check them again before anything is saved. */
  outdated: boolean
}

/**
 * Follows a preview that is made again whenever the data or the date changes (FR-9.2). Another
 * answer to a question is the user's own doing; any other difference makes it outdated, and it
 * stays that way until the user says the new numbers are checked.
 */
export function review(last: Reviewed | undefined, preview: RestorePreview): Reviewed {
  if (!last) return { preview, outdated: false }
  if (samePreview(last.preview, preview)) return last
  const answered = JSON.stringify(last.preview.choices) !== JSON.stringify(preview.choices)
  return { preview, outdated: last.outdated || !answered }
}
