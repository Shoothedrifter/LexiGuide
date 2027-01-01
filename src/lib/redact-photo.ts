// Coordinates refer to the upright, cropped raster, in whole pixels.
export type PhotoBox = [number, number, number, number]
export type PhotoMasks = Partial<Record<'name' | 'class' | 'score', PhotoBox>> & { extra?: PhotoBox[] }

export const sampleCovers: PhotoMasks = {
  name: [0, 0, 800, 85], class: [0, 400, 256, 100], score: [605, 180, 195, 130],
}

export function validBox([x, y, w, h]: PhotoBox, page: HTMLCanvasElement) {
  return [x, y, w, h].every(Number.isSafeInteger)
    && x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= page.width && y + h <= page.height
}

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) throw Error('Canvas unavailable')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  return context
}

export async function openPhoto(file: Blob) {
  if (file.size > 15 * 1024 * 1024) throw Error('File size')
  const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  const prefix = file.type === 'image/png' ? [137, 80, 78, 71, 13, 10, 26, 10]
    : file.type === 'image/jpeg' ? [255, 216, 255] : null
  if (!prefix?.every((byte, i) => byte === signature[i])) throw Error('Photo format')
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const scale = Math.min(1, 2048 / Math.max(image.width, image.height))
    const ctx = surface(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)))
    ctx.drawImage(image, 0, 0, ctx.canvas.width, ctx.canvas.height)
    return ctx.canvas
  } finally {
    image.close()
  }
}

export function changeFrame(source: HTMLCanvasElement, crop?: PhotoBox) {
  if (crop) {
    if (!validBox(crop, source)) throw Error('Crop bounds')
    const ctx = surface(crop[2], crop[3])
    ctx.drawImage(source, ...crop, 0, 0, crop[2], crop[3])
    return ctx.canvas
  }
  const ctx = surface(source.height, source.width)
  ctx.translate(source.height, 0)
  ctx.rotate(Math.PI / 2)
  ctx.drawImage(source, 0, 0)
  return ctx.canvas
}

export function coverPhoto(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, masks: PhotoMasks) {
  ctx.drawImage(source, 0, 0)
  ctx.fillStyle = '#000'
  for (const box of [masks.name, masks.class, masks.score, ...masks.extra ?? []]) {
    if (!box) continue
    if (!validBox(box, source)) throw Error('Cover bounds')
    ctx.fillRect(...box)
  }
}

// Canvas encoders can add e.g. pHYs or colour profile chunks. Copy only
// the raster chunks from a new canvas, never any bytes of the selected file.
async function rasterPng(canvas: HTMLCanvasElement) {
  const encoded = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('PNG encoding')), 'image/png'))
  const bytes = await encoded.arrayBuffer()
  const input = new DataView(bytes)
  const parts = [bytes.slice(0, 8)]
  for (let pos = 8; pos < bytes.byteLength;) {
    const end = pos + 12 + input.getUint32(pos)
    const tag = String.fromCharCode(...new Uint8Array(bytes, pos + 4, 4))
    if (end > bytes.byteLength) throw Error('Invalid PNG')
    if (tag === 'IHDR' || tag === 'IDAT' || tag === 'IEND') parts.push(bytes.slice(pos, end))
    pos = end
  }
  return new Blob(parts, { type: 'image/png' })
}

export async function prepareRedactedPhoto(file: File | HTMLCanvasElement, masks: PhotoMasks): Promise<Blob> {
  if (!masks.name || !masks.class || !masks.score || (masks.extra?.length ?? 0) > 16) throw Error('Missing covers')
  const source = file instanceof File ? await openPhoto(file) : file
  const ctx = surface(source.width, source.height)
  try {
    coverPhoto(ctx, source, masks)
    return await rasterPng(ctx.canvas)
  } finally {
    ctx.canvas.width = 0
    if (file instanceof File) source.width = 0
  }
}

// Fingerprint the actual export. Approval is scoped to one exact, opaque image,
// regardless of different browsers' PNG compression or chunk boundaries.
export async function photoDigest(photo: Blob) {
  const page = await openPhoto(photo)
  try {
    const { width, height } = page
    const pixels = page.getContext('2d')!.getImageData(0, 0, width, height).data
    const rgb = new Uint8Array(8 + width * height * 3)
    const header = new DataView(rgb.buffer)
    header.setUint32(0, width)
    header.setUint32(4, height)
    for (let src = 0, dst = 8; src < pixels.length; src += 4) {
      rgb[dst++] = pixels[src]
      rgb[dst++] = pixels[src + 1]
      rgb[dst++] = pixels[src + 2]
    }
    const digest = await crypto.subtle.digest('SHA-256', rgb)
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
  } finally {
    page.width = 0
  }
}

// Embedded 1-bit English passage keeps the exercise deterministic offline.
// The name, handwritten corner and central mark below are entirely fictitious.
const samplePage = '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'

export async function openPracticePhoto() {
  const bytes = Uint8Array.from(atob(samplePage), ch => ch.charCodeAt(0))
  const canvas = await openPhoto(new Blob([bytes], { type: 'image/png' }))
  const ctx = canvas.getContext('2d')!
  ctx.font = 'bold 34px sans-serif'
  ctx.fillStyle = '#19385d'
  ctx.fillText('Name: Sam Sample', 26, 57)
  ctx.save()
  ctx.translate(25, 472)
  ctx.rotate(-0.09)
  ctx.font = 'italic 37px cursive'
  ctx.fillText('Class 2A', 0, 0, 198)
  ctx.restore()
  ctx.fillStyle = '#b01e23'
  ctx.font = 'italic bold 40px sans-serif'
  ctx.fillText('86/100', 625, 249, 156)
  return canvas
}
