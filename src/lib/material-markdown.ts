export interface TextFragment {
  text: string
  start: number
  end: number
}

export interface MarkdownLine extends TextFragment {
  hardBreak: boolean
}

type LayoutBlock =
  | { type: 'heading'; level: number; content: TextFragment }
  | { type: 'paragraph'; lines: MarkdownLine[] }
  | { type: 'list'; start?: number; items: MarkdownLine[][] }
  | { type: 'table'; headers: TextFragment[]; rows: TextFragment[][] }

const heading = /^(#{1,6})[ \t]+(.+)$/u
const listItem = /^(?:-|(\d{1,9})\.)[ \t]+(.+)$/u
const tableRule = /^:?-{3,}:?$/u
const literalEscape = /\\([!-/:-@\[-`{-~])/gu
const readableCharacter = /[^\s•◦▪▫●‣⁃\uF0B7]/gu

function readingText(text: string) {
  return Array.from(text.matchAll(readableCharacter), match => match[0]).join('')
}

function tableCells(line?: string) {
  const row = line?.trim()
  if (!row?.startsWith('|')) return []
  const cells: string[] = []
  let cell = ''
  for (let index = 1; index < row.length; index++) {
    const character = row[index]
    if (character === '\\' && index + 1 < row.length) {
      cell += row.slice(index, index + 2)
      index++
    } else if (character === '|') {
      cells.push(cell.trim())
      cell = ''
    } else {
      cell += character
    }
  }
  if (cell) cells.push(cell.trim())
  return cells
}

/** Parse the block Markdown emitted by the layout Agent. Inline source characters stay literal. */
export function parseMaterialMarkdown(markdown: string) {
  const lines = markdown.replace(/\r\n?/gu, '\n').split('\n')
  const blocks: LayoutBlock[] = []
  let paragraph: Extract<LayoutBlock, { type: 'paragraph' }> | undefined
  let comparableText = ''

  function fragment(source: string): TextFragment {
    const text = source.replace(literalEscape, '$1')
    const start = comparableText.length
    comparableText += readingText(text)
    return { text, start, end: comparableText.length }
  }

  function layoutLine(source: string, hardBreak = source.endsWith('  ')): MarkdownLine {
    return { ...fragment(source.trim()), hardBreak }
  }

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const trimmed = line.trim()
    const title = trimmed.match(heading)
    const list = trimmed.match(listItem)
    const headers = tableCells(line)
    const rule = headers.length > 1 ? tableCells(lines[index + 1]) : []
    const isTable = headers.length > 1 && rule.length === headers.length && rule.every(cell => tableRule.test(cell))
    if (!trimmed || title || list || isTable) paragraph = undefined

    if (!trimmed) continue

    if (title) {
      blocks.push({ type: 'heading', level: title[1].length, content: fragment(title[2]) })
      continue
    }

    if (list) {
      const start = list[1] ? Number(list[1]) : undefined
      const items: MarkdownLine[][] = []
      let item = list
      while (true) {
        if (item[1]) comparableText += `${item[1]}.`
        const itemLines = [layoutLine(item[2], lines[index].endsWith('  '))]
        while (itemLines.at(-1)?.hardBreak && /^ {2,}\S/u.test(lines[index + 1] ?? '')) {
          index++
          itemLines.push(layoutLine(lines[index]))
        }
        items.push(itemLines)
        const next = lines[index + 1]?.trim().match(listItem)
        const expected = start === undefined ? undefined : start + items.length
        const nextNumber = next?.[1] ? Number(next[1]) : undefined
        if (!next || nextNumber !== expected) break
        item = next
        index++
      }
      blocks.push({ type: 'list', start, items })
      continue
    }

    if (isTable) {
      const table: Extract<LayoutBlock, { type: 'table' }> = { type: 'table', headers: headers.map(fragment), rows: [] }
      index++
      let cells = tableCells(lines[index + 1])
      while (cells.length === headers.length) {
        table.rows.push(cells.map(fragment))
        index++
        cells = tableCells(lines[index + 1])
      }
      blocks.push(table)
      continue
    }

    if (!paragraph) {
      paragraph = { type: 'paragraph', lines: [] }
      blocks.push(paragraph)
    }
    paragraph.lines.push(layoutLine(line))
  }

  return { blocks, comparableText }
}

interface HighlightRange { start: number; end: number }

/** Match the original speech sentences across layout changes and repeated wording. */
export function findMarkdownHighlight(comparableText: string, sentences: string[], selected: number) {
  let cursor = 0
  for (let index = 0; index <= selected && index < sentences.length; index++) {
    const sentence = sentences[index]
    let target = readingText(sentence)
    let start = comparableText.indexOf(target, cursor)
    if (start === -1) {
      target = readingText(sentence.replace(/(^|\s)(?:[+*-]|#{1,6})(?=\s)/gu, '$1')
        .replace(/(^|\s)(\d{1,9})\)(?=\s)/gu, '$1$2.'))
      start = comparableText.indexOf(target, cursor)
    }
    if (!target || start === -1) continue
    cursor = start + target.length
    if (index === selected) return { start, end: cursor }
  }
}

export function splitMarkdownHighlight({ text, start, end }: TextFragment, highlight?: HighlightRange) {
  if (!highlight || highlight.start >= end || highlight.end <= start) return [text, '', '']
  let offset = start
  let first: number | undefined
  let last = 0
  for (const match of text.matchAll(readableCharacter)) {
    const length = match[0].length
    if (offset < highlight.end && offset + length > highlight.start) {
      first ??= match.index
      last = match.index + length
    }
    offset += length
  }
  return first === undefined ? [text, '', ''] : [text.slice(0, first), text.slice(first, last), text.slice(last)]
}
