import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react'
import { useLocale } from '../../lib/locale'
import {
  applyTextStyle, defaultStyle, displayPreferences, layoutPreset, MARKINGS, TEXT_LAYOUTS, READER_FONTS,
  type DisplayPreferences, type TextStyle,
} from '../../lib/text-style'
import { uiText } from '../../lib/ui-copy'
import './settings.css'

type Controls = { style: DisplayPreferences; onChange: (patch: Partial<DisplayPreferences>) => void }
export function TextControls({ style, onChange, sizeId = 'font', sample = true }: Controls & { sizeId?: string; sample?: boolean }) {
  const { lang, t } = useLocale()
  const copy = uiText(lang)
  const ranges = [
    ['letterSpacing', 0, .12, .01, 'em'], ['lineHeight', 1.4, 2.4, .1, '×'],
    ['fontWeight', 400, 700, 100, ''], ['lineWidth', 30, 80, 1, 'ch'],
  ] as const
  return <section className="type-controls" aria-label={copy('layout')}>
    {sample && <p className="reading-sample" lang="en">A quiet street leads to a park. Near the gate, two neighbours stop to talk.</p>}
    <label htmlFor={sizeId}>{t('Text size', '字號')} · {style.fontSize}px ({Math.round(style.fontSize / 18 * 100)}%)</label>
    <input id={sizeId} aria-label={copy('size')} type="range" min={16} max={27} step={1} value={style.fontSize}
      onChange={e => onChange({ fontSize: Number(e.target.value) })} />
    <label>{t('Try a layout', '試用排版')}
      <select value={style.readingLayout} onChange={e => onChange(layoutPreset(e.target.value as TextStyle['readingLayout']))}>
        {TEXT_LAYOUTS.map(layout => <option value={layout} key={layout}>{copy(layout)}</option>)}
      </select>
    </label>
    <label>{copy('font')}
      <select aria-label={copy('font')} value={style.fontFamily} onChange={e => onChange({ fontFamily: e.target.value as TextStyle['fontFamily'] })}>
        {READER_FONTS.map(font => <option value={font} key={font}>{copy(font)}</option>)}
      </select>
    </label>
    {ranges.map(([key, min, max, step, unit]) => <label key={key}>
      {copy(key)} · {style[key]}{unit}
      <input aria-label={copy(key)} type="range" min={min} max={max} step={step} value={style[key]}
        onChange={e => onChange({ [key]: Number(e.target.value) })} />
    </label>)}
    <button className="btn-secondary" type="button" onClick={() => onChange(defaultStyle)}>{copy('reset')}</button>
    <details className="settings-extra"><summary>{copy('marking')}</summary>
      <label>{copy('marking')}
        <select aria-label={copy('marking')} value={style.marking} onChange={e => onChange({ marking: e.target.value as DisplayPreferences['marking'] })}>
          {MARKINGS.map(mode => <option key={mode} value={mode}>{copy(mode)}</option>)}
        </select>
      </label>
      <p>{t('Only marked words in supported practice show extra information. Independent checks keep your layout.',
        '有支援的練習只會顯示已標註的詞語。獨立練習保留排版，隱藏標註。')}</p>
    </details>
  </section>
}

const key = 'lexiguide.display'
function loadDisplay() {
  try { return displayPreferences(JSON.parse(localStorage.getItem(key) ?? 'null')) }
  catch { return displayPreferences(null) }
}
// Personal settings stay with the existing app store. School preferences are device-only.
export const PersonalDisplay = createContext<Controls | null>(null)

export function DeviceSettings({ shortcuts = false }: { shortcuts?: boolean }) {
  const personal = useContext(PersonalDisplay)
  return personal ? <LayoutControls {...personal} shortcuts={shortcuts} /> : <DeviceDisplay shortcuts={shortcuts} />
}

function DeviceDisplay({ shortcuts }: { shortcuts: boolean }) {
  const [style, setStyle] = useState(loadDisplay)
  const [temporary, setTemporary] = useState(false)
  useLayoutEffect(() => applyTextStyle(style), [style])
  function apply(patch: Partial<DisplayPreferences>) {
    const next = displayPreferences({ ...style, ...patch })
    setStyle(next)
    try { localStorage.setItem(key, JSON.stringify(next)); setTemporary(false) }
    catch { setTemporary(true) }
  }
  return <LayoutControls style={style} onChange={apply} temporary={temporary} shortcuts={shortcuts} />
}

const stops = [16, 18, 21, 23, 27]
function LayoutControls({ style, onChange, temporary, shortcuts }: Controls & { temporary?: boolean; shortcuts: boolean }) {
  const { lang, t } = useLocale()
  const copy = uiText(lang)
  const personal = useContext(PersonalDisplay)
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const smaller = stops.filter(size => size < style.fontSize).pop()
  const larger = stops.find(size => size > style.fontSize)
  useLayoutEffect(() => { if (open) dialog.current?.showModal() }, [open])
  return <>
    {shortcuts && <div className="size-shortcuts">
      <button type="button" aria-label={t('Smaller text', '縮小文字')} disabled={!smaller}
        onClick={() => onChange({ fontSize: smaller })}>A−</button>
      <span aria-live="polite">{Math.round(style.fontSize / 18 * 100)}%</span>
      <button type="button" aria-label={t('Larger text', '放大文字')} disabled={!larger}
        onClick={() => onChange({ fontSize: larger })}>A+</button>
    </div>}
    <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>{copy('layout')}</button>
    {open && <dialog className="type-dialog" ref={dialog} aria-labelledby="type-heading" onClose={() => setOpen(false)}>
      <div className="topbar"><h2 id="type-heading">{copy('layout')}</h2>
        <button type="button" onClick={() => dialog.current?.close()}>{copy('close')}</button></div>
      {temporary !== undefined && <p>{temporary ? t('Changes will last until you reload.', '重新載入後，更改會失效。') :
        t('These preferences apply to everyone using this device.', '所有使用這部裝置的人都會套用這些偏好。')}</p>}
      <TextControls sizeId={personal ? 'quick-font' : 'font'} style={style} onChange={onChange} />
    </dialog>}
  </>
}
