import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCanvas } from '@napi-rs/canvas'
import sharp from 'sharp'

const width = 1200
const height = 800
const paperWidth = 612
const paperHeight = 408

export const imageMark = { x: 0.86, y: 0.14 }
export const passages = {
  png: 'Do not skip question 2.',
  jpeg: 'Do not circle question 3.',
  scan: 'Do not answer question 4.',
  text: 'This line belongs to the PDF text layer.',
}

function sheet(title: string, lines: string[], mark = '#2868ab') {
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = mark
  ctx.fillRect(width * imageMark.x - 20, height * imageMark.y - 20, 40, 40)
  if (!title) return canvas
  ctx.fillStyle = '#111'
  ctx.textBaseline = 'top'
  ctx.font = 'bold 52px sans-serif'
  ctx.fillText(title, 100, 90)
  ctx.font = '44px sans-serif'
  lines.forEach((line, index) => ctx.fillText(line, 100, 215 + 65 * index))
  return canvas
}

function makeImagePng() {
  return sheet('Reading homework', [passages.png, 'Read the story again.']).toBuffer('image/png')
}

function makeImageJpeg() {
  return sheet('Homework notes', [passages.jpeg, 'Read the opening paragraph again.'], '#c84a22').toBuffer('image/jpeg')
}

function makeRotatedJpeg() {
  const source = sheet('Homework notes', [passages.jpeg, 'Read the opening paragraph again.'], '#c84a22')
  const rotated = createCanvas(height, width)
  const ctx = rotated.getContext('2d')
  ctx.translate(0, width)
  ctx.rotate(-Math.PI / 2)
  ctx.drawImage(source, 0, 0)
  const jpeg = rotated.toBuffer('image/jpeg')
  // JPEG APP1 contains a single little-endian TIFF orientation entry (6 = clockwise).
  const exif = Buffer.from('45786966000049492a0008000000010012010300010000000600000000000000', 'hex')
  const marker = Buffer.alloc(4)
  marker.writeUInt16BE(0xffe1)
  marker.writeUInt16BE(exif.length + 2, 2)
  return Buffer.concat([jpeg.subarray(0, 2), marker, exif, jpeg.subarray(2)])
}

function makeScanJpeg() {
  return sheet('Class worksheet', [passages.scan, 'Underline the first two details.']).toBuffer('image/jpeg')
}

function makeLowConfidencePng() {
  const canvas = sheet('Practice notes', ['Read 2 lines. Do not skip.', 'The pencil is beside the book.'])
  const ctx = canvas.getContext('2d')
  ctx.strokeStyle = '#8c8c8c'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(203, 231)
  ctx.lineTo(229, 249)
  ctx.stroke()
  return canvas.toBuffer('image/png')
}

function stream(data: Buffer, dictionary = '') {
  return Buffer.concat([
    Buffer.from(`<< /Length ${data.length} ${dictionary} >>\nstream\n`),
    data,
    Buffer.from('\nendstream'),
  ])
}

/** Embed a JPEG as a page image, with no hidden OCR text layer. */
export function makeScanPdf(withTextPage = false) {
  const scanImage = makeScanJpeg()
  const objects: Buffer[] = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R /Lang (en) >>'),
    Buffer.from(withTextPage ? '<< /Type /Pages /Count 2 /Kids [7 0 R 3 0 R] >>' : '<< /Type /Pages /Count 1 /Kids [3 0 R] >>'),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${paperWidth} ${paperHeight}] /Resources << /XObject << /Scan 4 0 R >> >> /Contents 5 0 R >>`),
    stream(scanImage, `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`),
    stream(Buffer.from(`q ${paperWidth} 0 0 ${paperHeight} 0 0 cm /Scan Do Q`)),
  ]
  if (withTextPage) {
    objects.push(
      Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
      Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${paperWidth} ${paperHeight}] /Resources << /Font << /F1 6 0 R >> >> /Contents 8 0 R >>`),
      stream(Buffer.from(`BT /F1 22 Tf 40 330 Td (${passages.text}) Tj ET`)),
    )
  }
  const header = Buffer.from('%PDF-1.7\n%\xC7\xEC\x8F\xA2\n', 'latin1')
  let offset = header.length
  const offsets: number[] = []
  const encoded = objects.map((object, index) => {
    offsets.push(offset)
    const bytes = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), object, Buffer.from('\nendobj\n')])
    offset += bytes.length
    return bytes
  })
  const xrefRows = offsets.map(value => `${String(value).padStart(10, '0')} 00000 n \n`).join('')
  const trailer = Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${xrefRows}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`)
  return Buffer.concat([header, ...encoded, trailer])
}

export function makeOcrFixtures() {
  return {
    'worksheet.png': makeImagePng(),
    'homework.jpg': makeImageJpeg(),
    'rotated.jpg': makeRotatedJpeg(),
    'scanned.pdf': makeScanPdf(),
    'mixed.pdf': makeScanPdf(true),
    'blank.png': sheet('', []).toBuffer('image/png'),
    'low-confidence.png': makeLowConfidencePng(),
  }
}

export function makeDefocusedPng() {
  return sharp(makeImagePng()).blur(5).png().toBuffer()
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const directory = process.argv[2]
  if (!directory) throw new Error('Usage: node test/material-ocr-fixture.ts /path/to/directory')
  await mkdir(directory, { recursive: true })
  await Promise.all(Object.entries(makeOcrFixtures()).map(([name, contents]) => writeFile(join(directory, name), contents)))
  await writeFile(join(directory, 'defocused.png'), await makeDefocusedPng())
}
