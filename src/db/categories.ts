import { PICKER_COLORS } from '../lib/palette'
import { t } from '../i18n'
import { newId } from './ids'
import { db } from './schema'
import { ADMIN_FEE_CATEGORY_ID, type Category, type CategoryKind } from './types'

export type CategoryDraft = Pick<Category, 'name' | 'kind' | 'icon' | 'color'>

export const isOtherCategory = (c: Pick<Category, 'systemKey'>) => c.systemKey === 'other-expense' || c.systemKey === 'other-income'

export async function saveCategory(draft: CategoryDraft, existingId?: string): Promise<string> {
  const name = draft.name.trim()
  if (!name) throw new Error(t().errors.categoryNameRequired)
  if (existingId) {
    // Kind never changes: existing transactions depend on it.
    await db.categories.update(existingId, { name, icon: draft.icon, color: draft.color })
    return existingId
  }
  const id = newId()
  const last = (await db.categories.where('kind').equals(draft.kind).toArray()).reduce((m, c) => Math.max(m, c.order), 0)
  await db.categories.add({ ...draft, name, id, isDefault: false, archived: false, order: last + 1, createdAt: Date.now() })
  return id
}

/** Active category with this name (case- and space-insensitive), as `findOrCreateCategory` reuses it. */
export function findCategoryByName<C extends Pick<Category, 'name' | 'archived'>>(categories: C[], name: string): C | undefined {
  const wanted = name.trim().toLowerCase()
  if (!wanted) return undefined
  return categories.find((c) => !c.archived && c.name.trim().toLowerCase() === wanted)
}

/**
 * Category typed in the transaction form after picking "Lainnya": reuses an active
 * category of the same kind with that name (case-insensitive, keeping its own icon and
 * colour), otherwise creates one with the picked `look`.
 */
export async function findOrCreateCategory(
  name: string,
  kind: CategoryKind,
  look?: Pick<Category, 'icon' | 'color'>,
): Promise<{ id: string; created: boolean }> {
  if (!name.trim()) throw new Error(t().errors.newCategoryNameRequired)
  const ofKind = await db.categories.where('kind').equals(kind).toArray()
  const match = findCategoryByName(ofKind, name)
  if (match && isOtherCategory(match)) throw new Error(t().errors.notOtherName)
  if (match) return { id: match.id, created: false }
  const icon = look?.icon ?? 'sparkles'
  const color = look?.color ?? PICKER_COLORS[ofKind.length % PICKER_COLORS.length]
  return { id: await saveCategory({ name, kind, icon, color }), created: true }
}

async function isUsed(id: string): Promise<boolean> {
  if ((await db.transactions.where('categoryId').equals(id).count()) > 0) return true
  return (await db.recurring.filter((r) => r.template.categoryId === id).count()) > 0
}

/** "Lainnya" can't be archived or deleted (FR-2.6). */
export async function archiveCategory(id: string, archived: boolean): Promise<void> {
  const category = await db.categories.get(id)
  if (!category) return
  if (archived && isOtherCategory(category)) throw new Error(t().errors.otherNotArchivable)
  await db.categories.update(id, { archived })
}

/**
 * Only unused categories can be deleted; used ones are archived instead (FR-2.5). "Biaya Admin"
 * counts as used from the start: every transfer fee is filed there (FR-2.6).
 */
export async function canDeleteCategory(id: string): Promise<boolean> {
  const category = await db.categories.get(id)
  return !!category && !isOtherCategory(category) && id !== ADMIN_FEE_CATEGORY_ID && !(await isUsed(id))
}

export async function deleteCategory(id: string): Promise<void> {
  if (!(await canDeleteCategory(id))) throw new Error(id === ADMIN_FEE_CATEGORY_ID ? t().categories.feeOnlyArchive : t().errors.categoryInUse)
  await db.transaction('rw', db.categories, db.budgets, async () => {
    await db.budgets.filter((b) => b.categoryId === id).delete()
    await db.categories.delete(id)
  })
}

/**
 * Stores the order of one kind's active categories as shown (ids first to last).
 * Ids of another kind or archived ones are ignored; active ones missing from the
 * list keep their place after the listed ones.
 */
export async function setCategoryOrder(kind: CategoryKind, ids: string[]): Promise<void> {
  await db.transaction('rw', db.categories, async () => {
    const active = (await db.categories.where('kind').equals(kind).toArray())
      .filter((c) => !c.archived)
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
    const byId = new Map(active.map((c) => [c.id, c]))
    const listed = ids.filter((id) => byId.has(id))
    const rest = active.filter((c) => !listed.includes(c.id)).map((c) => c.id)
    await Promise.all([...listed, ...rest].map((id, i) => db.categories.update(id, { order: i })))
  })
}
