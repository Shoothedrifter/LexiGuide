// Device presentation only. Reading permissions and attempts never enter this record.
export const READER_FONTS = ['sans', 'serif', 'mono', 'verdana', 'system'] as const
export const TEXT_LAYOUTS = ['standard', 'spaced', 'short-lines'] as const
export const MARKINGS = ['off', 'syllables', 'morphemes', 'grammar'] as const
export type Marking = typeof MARKINGS[number]
export interface TextStyle {
  readingLayout: typeof TEXT_LAYOUTS[number]
  fontSize: number
  letterSpacing: number
  lineHeight: number
  fontWeight: number
  lineWidth: number
  fontFamily: typeof READER_FONTS[number]
}
export type DisplayPreferences = TextStyle & { marking: Marking }
export const defaultStyle: TextStyle = {
  readingLayout: 'standard', fontSize: 18, letterSpacing: .05, lineHeight: 1.6,
  fontWeight: 400, lineWidth: 66, fontFamily: 'sans',
}
export function layoutPreset(readingLayout: TextStyle['readingLayout']) {
  const spaced = readingLayout === 'spaced'
  const short = readingLayout === 'short-lines'
  return { readingLayout, letterSpacing: spaced ? .09 : .05, lineHeight: spaced ? 2.1 : short ? 1.8 : 1.6, lineWidth: short ? 34 : 66 }
}
export function displayPreferences(input: unknown): DisplayPreferences {
  const data = (input && typeof input === 'object' ? input : {}) as Partial<DisplayPreferences>
  const layout = layoutPreset(TEXT_LAYOUTS.find(x => x === data.readingLayout) ?? 'standard')
  const limit = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback
  return {
    readingLayout: layout.readingLayout,
    fontSize: limit(data.fontSize, 16, 27, defaultStyle.fontSize),
    letterSpacing: limit(data.letterSpacing, 0, .12, layout.letterSpacing),
    lineHeight: limit(data.lineHeight, 1.4, 2.4, layout.lineHeight),
    fontWeight: limit(data.fontWeight, 400, 700, defaultStyle.fontWeight),
    lineWidth: limit(data.lineWidth, 30, 80, layout.lineWidth),
    fontFamily: READER_FONTS.find(x => x === data.fontFamily) ?? 'sans',
    marking: MARKINGS.find(x => x === data.marking) ?? 'off',
  }
}

export const fonts = {
  verdana: 'Verdana, Geneva, sans-serif',
  system: 'system-ui, sans-serif',
  sans: "'Atkinson Hyperlegible Reader', Arial, sans-serif",
  serif: 'Georgia, serif',
  mono: "'Courier New', monospace",
}
const changed = 'lexiguide:marking'
export const getMarking = () => document.documentElement.dataset.marking as Marking | undefined
export function subscribeMarking(callback: () => void) {
  window.addEventListener(changed, callback)
  return () => window.removeEventListener(changed, callback)
}
export function applyTextStyle(style: DisplayPreferences) {
  const root = document.documentElement
  root.style.setProperty('--font-scale', String(style.fontSize / 18))
  root.style.setProperty('--reader-spacing', style.letterSpacing + 'em')
  root.style.setProperty('--reader-height', String(style.lineHeight))
  root.style.setProperty('--reader-weight', String(style.fontWeight))
  root.style.setProperty('--reader-width', style.lineWidth + 'ch')
  root.style.setProperty('--reader-font', fonts[style.fontFamily])
  if (getMarking() !== style.marking) {
    root.dataset.marking = style.marking
    window.dispatchEvent(new Event(changed))
  }
}
