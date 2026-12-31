/** What the built-in fonts of a PDF can write: ASCII, Latin-1 and these (Windows-1252). */
const WRITABLE = /[\x20-\x7e\xa1-\xac\xae-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/
/** Signs that would change what a text says by falling out of it. */
const PLAIN: Record<string, string> = { '−': '-', '‐': '-', '‑': '-', '⁄': '/', '→': '->', '←': '<-', '≤': '<=', '≥': '>=', '≠': '!=' }

/**
 * A text the way a PDF can show it (FR-9.8), only for the file: what is stored stays as it is.
 * An emoji, or any other character that isn't in the font, would garble the whole text. It is
 * written the plain way when there is one (ạ → a, ① → 1), and left out otherwise.
 */
export function pdfText(text: string): string {
  const write = (char: string): string => (WRITABLE.test(char) ? char : (PLAIN[char] ?? ''))
  return [...text.normalize('NFC')]
    .map((char) => write(char) || [...char.normalize('NFKD')].map((part) => (/\s/.test(part) ? ' ' : write(part))).join(''))
    .join('')
    .replace(/ +/g, ' ')
    .trim()
}
