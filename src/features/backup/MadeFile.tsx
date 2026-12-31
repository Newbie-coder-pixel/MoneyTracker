import { Download, Share2, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { AsyncButton } from '../../components/AsyncButton'
import { canShareFile } from '../../components/share'
import { useT } from '../../i18n/useT'

/** What comes before it may be longer, so the page may be scrolled down past the start of this. */
const bringIntoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' })

/** A file that is ready to leave the phone: its name, what is in it, and under that what to do with it. */
export function MadeFile({ file, icon: Icon, detail, children }: { file: File; icon: LucideIcon; detail: string; children: ReactNode }) {
  return (
    <div ref={bringIntoView} className="scroll-mt-[calc(5rem+env(safe-area-inset-top))] space-y-3 text-sm">
      <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-muted p-3">
        <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <p className="min-w-0">
          <span className="block font-semibold break-words">{file.name}</span>
          <span className="block text-xs text-text-muted">{detail}</span>
        </p>
      </div>
      {children}
    </div>
  )
}

/** "Bagikan", or "Unduh" in a browser without a share menu for this file. */
export function SendButton({ file, onShare, onDownload }: { file: File; onShare: () => Promise<void>; onDownload: () => Promise<void> | void }) {
  const m = useT().backup
  const [Icon, label, send] = canShareFile(file) ? [Share2, m.share, onShare] : [Download, m.download, onDownload]
  return (
    <AsyncButton icon={<Icon className="size-5" aria-hidden="true" />} onClick={send} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-base font-semibold text-on-primary">
      {label}
    </AsyncButton>
  )
}
