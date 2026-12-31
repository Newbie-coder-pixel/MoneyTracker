/**
 * The texts on every page of a PDF, in the order they were drawn: cell by cell, and row by row.
 * Only for what the app makes itself (standard fonts, one string per line of text).
 */
export async function readPdf(file: Uint8Array<ArrayBuffer>): Promise<string[][]> {
  // Every byte becomes one character, so a position in the text is a position in the file.
  const decode = (bytes: Uint8Array) => new TextDecoder('windows-1252').decode(bytes)
  const pages: string[][] = []
  for (const stream of decode(file).matchAll(/\/Length (\d+)[^>]*\/FlateDecode[^>]*>>\s*stream\r?\n/g)) {
    const start = stream.index + stream[0].length
    const packed = new Blob([file.slice(start, start + Number(stream[1]))])
    const content = decode(new Uint8Array(await new Response(packed.stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()))
    const texts = [...content.matchAll(/\(((?:\\.|[^\\()])*)\) Tj/g)].map((shown) => shown[1].replace(/\\(.)/g, '$1'))
    if (texts.length) pages.push(texts.filter(Boolean))
  }
  return pages
}
