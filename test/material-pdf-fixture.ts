import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const paper = { width: 612, height: 792, markX: 512, markY: 710 }
export const printedPages = [
  [
    'A school garden',
    'The students checked the seedlings after lunch. They did not water the soil twice.',
    'Two plants grew beside the window. The class wrote down what changed.',
  ],
  [
    'A garden follow-up',
    'Maya counted three new leaves on Monday. She compared them with the notes.',
    'Do not move the small pot. The soil still needs time to dry.',
  ],
]

function printable(text: string) {
  return text.replace(/[()\\]/g, '\\$&')
}

function drawPrintedPage(paragraphs: string[], pageIndex: number) {
  const [title, first, second] = paragraphs
  const textAt = (value: string, y: number, fontSize: number) => `BT /F1 ${fontSize} Tf 72 ${y} Td (${printable(value)}) Tj ET`
  const renderParagraph = (text: string, y: number) => {
    const lineBreak = text.indexOf('. ') + 1
    return [textAt(text.slice(0, lineBreak), y, 12), textAt(text.slice(lineBreak + 1), y - 14, 12)]
  }
  // Distinct colored marks verify both original pages via their rendered pixels.
  const color = pageIndex % 2 === 0 ? '0.2 0.4 0.6' : '0.8 0.2 0.1'
  const mark = `${color} rg 500 698 24 24 re f 0 g`
  return [mark, textAt(title, 698, 20), ...renderParagraph(first, 652), ...renderParagraph(second, 592)].join('\n')
}

function buildPdf(commands: string[]) {
  const pageRefs = commands.map((_, index) => `${4 + index * 2} 0 R`)
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /Lang (en-GB) >>',
    `<< /Type /Pages /Count ${commands.length} /Kids [${pageRefs.join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  commands.forEach((content, index) => {
    const contentId = 5 + index * 2
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${paper.width} ${paper.height}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`,
      `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    )
  })
  let pdf = '%PDF-1.7\n'
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(pdf)
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
    return offset
  })
  const startXref = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${startXref}\n%%EOF\n`
  return Buffer.from(pdf)
}

export function makeReadingPdf(count = printedPages.length) {
  return buildPdf(Array.from({ length: count }, (_, index) => drawPrintedPage(printedPages[index % printedPages.length], index)))
}

export function makeGraphicOnlyPdf() {
  return buildPdf(['0.2 0.4 0.6 rg 500 698 24 24 re f'])
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const destination = process.argv[2]
  if (!destination) throw new Error('Usage: node test/material-pdf-fixture.ts /path/to/worksheet.pdf')
  await writeFile(destination, makeReadingPdf())
}
