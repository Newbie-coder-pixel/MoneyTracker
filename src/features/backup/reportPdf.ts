import { jsPDF } from 'jspdf'
import { autoTable, type CellDef, type RowInput, type Styles, type UserOptions } from 'jspdf-autotable'
import type { Category, DateKey, Transaction, Wallet } from '../../db/types'
import { getLang, t } from '../../i18n'
import { typeLabel } from '../../lib/csv'
import { formatDateTime, formatDayShortYear } from '../../lib/dates'
import { formatRupiah, formatSignedRupiah } from '../../lib/money'
import { pdfText } from '../../lib/pdfText'
import { buildReport, type LineKey, type ReportRow, type Selection } from '../../lib/report'
import { displayNote } from '../../lib/systemNotes'

// The light colours of index.css: paper is always light, and a PDF can't read CSS.
const INK = '#1a1a17'
const MUTED = '#6b6a63'
const HAIRLINE = '#e3dfd3'
const MONEY_OUT = '#b42318'
const MONEY_IN = '#1f5c45'

// In millimetres.
const PAGE = { width: 210, height: 297 }
const MARGIN = { top: 18, right: 16, bottom: 20, left: 16 }
const PADDING = { top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 }
/** A heading with less room than this under it moves to the next page, together with its table. */
const ROOM_FOR_A_SECTION = 32

const TOTAL: Partial<Styles> = { fontStyle: 'bold', lineColor: INK, lineWidth: { top: 0.3 } }

export interface ReportInput {
  wallets: Wallet[]
  categories: Category[]
  transactions: Transaction[]
  selection: Selection
  /** The selected period in words. */
  period: string
  today: DateKey
  madeAt: Date
}

/**
 * The PDF report (FR-9.8): A4 portrait, in the language of the app. This is the only file that uses
 * jsPDF, which is large, so it is loaded when a report is made and not together with the screen.
 */
export function reportPdf({ wallets, categories, transactions, selection, period, today, madeAt }: ReportInput): ArrayBuffer {
  const report = buildReport(wallets, transactions, selection, today)
  const { common, home, history, report: m, stats, transaction, types } = t()
  /** Names as the PDF can show them. One that is nothing but emoji still needs a name. */
  const namesOf = (rows: { id: string; name: string }[], fallback: string) => {
    const names = new Map(rows.map((row) => [row.id, pdfText(row.name) || fallback]))
    return (id = '') => names.get(id) ?? fallback
  }
  const category = namesOf(categories, common.category)
  const wallet = namesOf(wallets, common.wallet)

  const doc = new jsPDF({ format: 'a4', compress: true })
  doc.setLanguage(getLang()).setProperties({ title: pdfText(`${m.title} ${period}`), creator: 'Money Tracker' })
  /** Where the next thing goes on the page. */
  let y = MARGIN.top

  const write = (text: string, size: number, color: string, style = 'normal') => {
    doc.setFont('helvetica', style).setFontSize(size).setTextColor(color).text(text, MARGIN.left, y)
  }

  /** A table as wide as the page, with a line under every row and the amounts in the last column. */
  const table = (options: UserOptions) =>
    autoTable(doc, {
      startY: y,
      margin: MARGIN,
      theme: 'plain',
      rowPageBreak: 'avoid',
      styles: { fontSize: 9, textColor: INK, lineColor: HAIRLINE, lineWidth: { bottom: 0.2 } },
      headStyles: { fontSize: 8, textColor: MUTED, lineColor: INK, lineWidth: { bottom: 0.3 } },
      didParseCell: ({ cell, column, table: { columns } }) => {
        const [isFirst, isLast] = [column.index === 0, column.index === columns.length - 1]
        // The text starts and ends where the lines do.
        cell.styles.cellPadding = { ...PADDING, ...(isFirst && { left: 0 }), ...(isLast && { right: 0 }) }
        // An amount is never broken off or cut short: the other columns make room for it.
        if (isLast) Object.assign(cell.styles, { halign: 'right', cellWidth: 'wrap' })
      },
      didDrawPage: ({ cursor }) => {
        if (cursor) y = cursor.y
      },
      ...options,
    })

  const section = (title: string, options: UserOptions, hint?: string) => {
    y += 12
    if (y + ROOM_FOR_A_SECTION > PAGE.height - MARGIN.bottom) {
      doc.addPage()
      y = MARGIN.top
    }
    write(title, 12, INK, 'bold')
    if (hint) {
      y += 5
      write(hint, 8.5, MUTED)
    }
    y += 2
    table(options)
  }

  write(m.title, 20, INK, 'bold')
  y += 3
  table({
    body: [
      [m.period, pdfText(period)],
      [common.wallet, selection.walletId ? wallet(selection.walletId) : common.allWallets],
      [m.madeAt, pdfText(formatDateTime(madeAt.getTime()))],
    ],
    styles: { fontSize: 10, textColor: INK, cellPadding: { vertical: 0.8 } },
    columnStyles: { 0: { cellWidth: 20, textColor: MUTED } },
    didParseCell: () => {},
  })

  const names: Record<LineKey, string> = {
    opening: history.openingBalance,
    income: types.income,
    expense: types.expense,
    transferIn: m.transferIn,
    transferOut: m.transferOut,
    walletsOpened: m.walletsOpened,
    adjustments: types.adjustment,
    refundsAbove: m.refundsAbove,
    outsideTotal: m.outsideTotal,
    beforeOpening: m.beforeOpening,
    closing: history.closingBalance,
  }
  const hints: Partial<Record<LineKey, string>> = {
    walletsOpened: report.opened.map((w) => wallet(w.id)).join(', '),
    refundsAbove: m.refundsAboveHint,
    outsideTotal: m.outsideTotalHint,
    beforeOpening: m.beforeOpeningHint,
    closing: today < selection.end ? m.untilToday(formatDayShortYear(today)) : undefined,
  }
  section(m.summary, {
    body: report.lines.map(({ key, amount }): RowInput => {
      const isBalance = key === 'opening' || key === 'closing'
      const styles: Partial<Styles> = key === 'closing' ? TOTAL : { fontStyle: isBalance ? 'bold' : 'normal' }
      return [
        { content: names[key], styles },
        { content: hints[key] ?? '', styles: { ...styles, fontStyle: 'normal', fontSize: 8, textColor: MUTED } },
        { content: isBalance ? formatRupiah(amount) : formatSignedRupiah(amount), styles },
      ]
    }),
    columnStyles: { 0: { cellWidth: 50 } },
  })

  const total = (...cells: string[]): CellDef[] => cells.map((content) => ({ content, styles: TOTAL }))
  const spent = report.spending.reduce((sum, row) => sum + row.amount, 0)
  section(
    stats.byCategory,
    spent
      ? {
          head: [[common.category, { content: m.share, styles: { halign: 'right' } }, transaction.amount]],
          body: [...report.spending.map((row) => [category(row.categoryId), `${row.percent}%`, formatRupiah(row.amount)]), total(stats.total, '100%', formatRupiah(spent))],
          columnStyles: { 1: { halign: 'right', cellWidth: 24 } },
        }
      : { body: [[stats.noExpense, '']] },
  )

  const tag = (w: Wallet) => (w.archived ? ` (${common.archivedTag})` : w.includeInTotal ? '' : ` (${m.outsideTag})`)
  section(m.balancesOn(formatDayShortYear(today)), {
    body: [
      ...report.balances.map(({ wallet: w, balance }) => [wallet(w.id) + tag(w), formatRupiah(balance)]),
      ...(report.total === undefined ? [] : [total(home.totalBalance, formatRupiah(report.total))]),
    ],
  })

  const kindOf = (tx: Transaction) => (tx.type === 'refund' ? types.refundOf(category(tx.categoryId)) : tx.type === 'expense' || tx.type === 'income' ? category(tx.categoryId) : typeLabel(tx))
  const transactionRow = ({ tx, direction, scheduled }: ReportRow): CellDef[] => {
    const [sign, color] = direction < 0 ? ['-', MONEY_OUT] : direction > 0 ? ['+', MONEY_IN] : ['', INK]
    const styles: Partial<Styles> = scheduled ? { textColor: MUTED } : {}
    return [
      { content: `${formatDayShortYear(tx.date)} ${tx.time}${scheduled ? `\n${transaction.scheduled}` : ''}`, styles },
      { content: kindOf(tx), styles },
      { content: tx.type === 'transfer' ? m.route(wallet(tx.walletId), wallet(tx.toWalletId)) : wallet(tx.walletId), styles },
      { content: pdfText(displayNote(tx)), styles },
      { content: sign + formatRupiah(Math.abs(tx.amount)), styles: { textColor: color, ...styles } },
    ]
  }
  section(
    m.transactions(report.rows.length),
    {
      head: [[transaction.date, common.category, common.wallet, transaction.note, transaction.amount]],
      showHead: 'everyPage',
      body: report.rows.map(transactionRow),
      columnStyles: { 0: { cellWidth: 'wrap' }, 1: { cellWidth: 31 }, 2: { cellWidth: 30 } },
    },
    report.rows.some((row) => row.scheduled) ? m.scheduledHint : undefined,
  )

  const pages = doc.getNumberOfPages()
  y = PAGE.height - 10
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page)
    write('Money Tracker', 8, MUTED)
    doc.text(m.page(page, pages), PAGE.width - MARGIN.right, y, { align: 'right' })
  }
  return doc.output('arraybuffer')
}
