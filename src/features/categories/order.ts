/**
 * The category list as reordered on screen but not saved yet: ids in `draft` first,
 * in that order, then anything not in it (e.g. added or restored meanwhile).
 */
export function applyOrder<T extends { id: string }>(items: T[], draft: string[] | undefined): T[] {
  if (!draft) return items
  const byId = new Map(items.map((item) => [item.id, item]))
  const first = draft.flatMap((id) => byId.get(id) ?? [])
  return [...first, ...items.filter((item) => !draft.includes(item.id))]
}

/** `ids` with `id` moved one place up (-1) or down (1); unchanged at the ends. */
export function moveId(ids: string[], id: string, direction: -1 | 1): string[] {
  const index = ids.indexOf(id)
  const target = index + direction
  if (index < 0 || target < 0 || target >= ids.length) return ids
  const next = [...ids]
  next.splice(index, 1)
  next.splice(target, 0, id)
  return next
}

export function sameOrder(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i])
}
