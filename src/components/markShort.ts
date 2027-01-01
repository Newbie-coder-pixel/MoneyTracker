/**
 * Keeps `data-short` on a dialog for as long as everything in it fits. There is nothing in it to
 * scroll then, so a finger that goes up or down on it would move the page behind it instead
 * ("Sheets" in index.css). Returns what ends this.
 */
export function markShort(dialog: HTMLDialogElement): () => void {
  // Both are rounded, so they may differ by 1 without anything to scroll.
  const look = () => dialog.toggleAttribute('data-short', dialog.scrollHeight <= dialog.clientHeight + 1)
  const watching = new ResizeObserver(look)
  watching.observe(dialog)
  watching.observe(dialog.firstElementChild!)
  return () => watching.disconnect()
}
