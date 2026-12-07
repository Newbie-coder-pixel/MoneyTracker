import { createElement, Fragment, type ReactNode } from 'react'

/**
 * Fills `{name}` placeholders in a translated sentence with React nodes (bold text,
 * icons), so each language keeps its own word order: rich('Ketik {word} untuk konfirmasi', { word: <b>HAPUS</b> }).
 * Unknown placeholders are left as written.
 */
export function rich(template: string, values: Record<string, ReactNode>): ReactNode[] {
  return template.split(/(\{\w+\})/).map((part, i) => {
    const match = /^\{(\w+)\}$/.exec(part)
    const node = match && match[1] in values ? values[match[1]] : part
    return createElement(Fragment, { key: i }, node)
  })
}
