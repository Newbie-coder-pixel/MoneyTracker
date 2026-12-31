import { useLiveQuery } from 'dexie-react-hooks'
import { ArchiveRestore, ArrowDown, ArrowUp, Eye, EyeOff, Plus } from 'lucide-react'
import { useState } from 'react'
import { AppHeader } from '../../components/AppHeader'
import { AsyncButton } from '../../components/AsyncButton'
import { PageLoading } from '../../components/PageLoading'
import { SaveBar } from '../../components/SaveBar'
import { IconBadge } from '../../components/IconBadge'
import { ColorPicker, ConfirmButton, Field, IconPicker, inputClass } from '../../components/Pickers'
import { Sheet } from '../../components/Sheet'
import { showToast } from '../../components/toast'
import { archiveCategory, canDeleteCategory, deleteCategory, isOtherCategory, saveCategory, setCategoryOrder } from '../../db/categories'
import { useCategories } from '../../db/hooks'
import { ADMIN_FEE_CATEGORY_ID, type Category, type CategoryKind } from '../../db/types'
import { PICKER_COLORS } from '../../lib/palette'
import { useT } from '../../i18n/useT'
import { applyOrder, moveId, sameOrder } from './order'

export function CategoriesPage() {
  const categories = useCategories()
  const [kind, setKind] = useState<CategoryKind>('expense')
  const [editing, setEditing] = useState<Category | 'new' | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  // Reordering waits for "Simpan perubahan"; one draft per kind (ids, first to last).
  const [orderDraft, setOrderDraft] = useState<Partial<Record<CategoryKind, string[]>>>({})
  const t = useT()
  const m = t.categories

  const activeOf = (k: CategoryKind) => categories?.filter((c) => c.kind === k && !c.archived) ?? []
  const ofKind = categories?.filter((c) => c.kind === kind) ?? []
  const active = applyOrder(activeOf(kind), orderDraft[kind])
  const archived = ofKind.filter((c) => c.archived)

  const changedKinds = (['expense', 'income'] as const).filter((k) => {
    const draft = orderDraft[k]
    const saved = activeOf(k).map((c) => c.id)
    return !!draft && !sameOrder(applyOrder(activeOf(k), draft).map((c) => c.id), saved)
  })
  const move = (id: string, direction: -1 | 1) => setOrderDraft({ ...orderDraft, [kind]: moveId(active.map((c) => c.id), id, direction) })
  const saveOrder = async () => {
    for (const k of changedKinds) await setCategoryOrder(k, applyOrder(activeOf(k), orderDraft[k]).map((c) => c.id))
    setOrderDraft({})
    showToast(t.common.changesSaved)
  }

  return (
    <>
      <AppHeader
        title={m.title}
        back
        actions={
          <button type="button" onClick={() => setEditing('new')} className="flex min-h-11 items-center gap-1 rounded-full bg-primary px-4 text-sm font-semibold text-on-primary">
            <Plus className="size-4" aria-hidden="true" /> {t.common.add}
          </button>
        }
      />
      <main className="space-y-4 p-4">
        <div role="group" aria-label={m.kindGroup} className="grid grid-cols-2 gap-1 rounded-full glass p-1">
          {(['expense', 'income'] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={`min-h-11 rounded-full font-semibold ${kind === k ? 'glass-ink' : 'text-text-muted'}`}
            >
              {t.types[k]}
            </button>
          ))}
        </div>

        {categories === undefined && <PageLoading />}
        <ul className="card divide-y divide-border overflow-hidden">
          {active.map((c, i) => (
            <li key={c.id} className="flex items-center">
              <button type="button" onClick={() => setEditing(c)} className="flex min-h-16 min-w-0 flex-1 items-center gap-3 px-4 text-left active:bg-surface-muted">
                <IconBadge icon={c.icon} color={c.color} />
                <span className="truncate font-semibold">{c.name}</span>
              </button>
              <button
                type="button"
                disabled={i === 0}
                onClick={() => move(c.id, -1)}
                aria-label={m.moveUp(c.name)}
                className="grid size-11 place-items-center disabled:opacity-25"
              >
                <ArrowUp className="size-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={i === active.length - 1}
                onClick={() => move(c.id, 1)}
                aria-label={m.moveDown(c.name)}
                className="mr-1 grid size-11 place-items-center disabled:opacity-25"
              >
                <ArrowDown className="size-5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>

        {archived.length > 0 && (
          <section>
            <button type="button" onClick={() => setShowArchived(!showArchived)} className="flex min-h-11 items-center gap-2 px-1 text-sm font-semibold text-text-muted">
              {showArchived ? <EyeOff className="size-4" /> : <Eye className="size-4" />} {t.common.archivedCount(archived.length)}
            </button>
            {showArchived && (
              <ul className="card divide-y divide-border overflow-hidden">
                {archived.map((c) => (
                  <li key={c.id} className="flex min-h-16 items-center gap-3 px-4 opacity-80">
                    <IconBadge icon={c.icon} color={c.color} />
                    <span className="min-w-0 flex-1 truncate font-semibold">{c.name}</span>
                    <AsyncButton
                      icon={<ArchiveRestore className="size-4" aria-hidden="true" />}
                      spinnerClassName="size-4"
                      onClick={() => archiveCategory(c.id, false).then(() => showToast(m.restored))}
                      className="flex min-h-11 items-center gap-1 rounded-full border border-border px-3 text-sm font-semibold"
                    >
                      {t.common.restore}
                    </AsyncButton>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        <p className="px-1 text-xs text-text-muted">{m.archiveNote}</p>
      </main>
      <SaveBar dirty={changedKinds.length > 0} onSave={saveOrder} onDiscard={() => setOrderDraft({})} />

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? m.newTitle : m.editTitle}>
        {editing !== null && (
          <CategoryForm key={editing === 'new' ? 'new' : editing.id} kind={kind} existing={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />
        )}
      </Sheet>
    </>
  )
}

function CategoryForm({ kind, existing, onDone }: { kind: CategoryKind; existing?: Category; onDone: () => void }) {
  const [name, setName] = useState(existing?.name ?? '')
  const [icon, setIcon] = useState(existing?.icon ?? 'shopping-bag')
  const [color, setColor] = useState(existing?.color ?? PICKER_COLORS[7])
  const [error, setError] = useState<string | null>(null)
  const t = useT()
  const m = t.categories
  const deletable = useLiveQuery(async () => (existing ? canDeleteCategory(existing.id) : false), [existing?.id])
  const locked = existing ? isOtherCategory(existing) : false

  const act = async (action: () => Promise<unknown>, message: string) => {
    try {
      await action()
      showToast(message)
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <IconBadge icon={icon} color={color} size="lg" />
        <span className="text-sm text-text-muted">{(existing?.kind ?? kind) === 'expense' ? m.expenseCategory : m.incomeCategory}</span>
      </div>
      <Field label={t.common.name}>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder={m.placeholder} className={inputClass} />
      </Field>
      <div>
        <p className="label-caps">{t.common.color}</p>
        <ColorPicker value={color} onChange={setColor} />
      </div>
      <div>
        <p className="label-caps">{t.common.icon}</p>
        <IconPicker value={icon} color={color} onChange={setIcon} />
      </div>
      {error && (
        <p role="alert" className="rounded-xl border border-expense/30 bg-expense-soft px-4 py-3 text-sm text-expense">
          {error}
        </p>
      )}
      <AsyncButton
        onClick={() => act(() => saveCategory({ name, icon, color, kind: existing?.kind ?? kind }, existing?.id), existing ? m.updated : m.added)}
        className="flex min-h-13 w-full items-center justify-center rounded-full bg-primary text-base font-semibold text-on-primary"
      >
        {t.common.save}
      </AsyncButton>
      {existing && !locked && (
        <div className="grid grid-cols-2 gap-2">
          <AsyncButton onClick={() => act(() => archiveCategory(existing.id, true), m.archived)} className="flex min-h-12 items-center justify-center rounded-full border border-border font-semibold">
            {t.common.archive}
          </AsyncButton>
          {deletable ? (
            <ConfirmButton
              label={t.common.delete}
              confirmLabel={m.confirmDelete}
              onConfirm={() => act(() => deleteCategory(existing.id), m.deleted)}
              className="flex min-h-12 items-center justify-center gap-2 rounded-full border border-expense/30 font-semibold text-expense"
            />
          ) : (
            <p className="self-center text-xs text-text-muted">{existing.id === ADMIN_FEE_CATEGORY_ID ? m.feeOnlyArchive : m.usedOnlyArchive}</p>
          )}
        </div>
      )}
      {locked && <p className="text-xs text-text-muted">{m.otherLocked}</p>}
    </div>
  )
}
