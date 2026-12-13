/**
 * 置信度自评（1-5）屏：会话前后各一次
 * specs §7 Sessions 表 confidence_before / after
 * 无文字动画，5 个大按钮
 */

interface Props {
  busy?: boolean
  title: string
  subtitle: string
  onSubmit: (value: number) => void
  onBack?: () => void
  onHeadingMount?: (heading: HTMLHeadingElement | null) => void
}

const FACES: ReadonlyArray<{ face: string; label: string }> = [
  { face: '😞', label: 'Not sure' },
  { face: '😔', label: 'A bit unsure' },
  { face: '😐', label: 'So-so' },
  { face: '🙂', label: 'Fairly sure' },
  { face: '😊', label: 'Very sure' },
]

export function ConfidenceScreen({ title, subtitle, onSubmit, busy = false, onBack, onHeadingMount }: Props) {
  return (
    <div className="screen" style={{ justifyContent: 'center' }}>
      <div className="card form-stack screen-panel">
        <h2 ref={onHeadingMount} tabIndex={onHeadingMount ? -1 : undefined}>{title}</h2>
        <p>{subtitle}</p>
        {onBack && <button type="button" className="btn-secondary" onClick={onBack} disabled={busy}>Back to goal</button>}
        <div
          role="group"
          aria-label="Confidence rating"
          style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}
        >
          {[1, 2, 3, 4, 5].map((v) => (
            <button
              key={v}
              type="button"
              className="btn-secondary"
              style={{ flexDirection: 'column', minWidth: 96, gap: '0.2rem' }}
              disabled={busy}
              onClick={() => onSubmit(v)}
              aria-label={`Confidence ${v} of 5: ${FACES[v - 1].label}`}
            >
              <span aria-hidden="true" style={{ fontSize: '1.6rem' }}>{FACES[v - 1].face}</span>
              <span style={{ fontWeight: 'bold' }}>{v}</span>
              <span style={{ fontSize: '0.8rem' }}>{FACES[v - 1].label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
