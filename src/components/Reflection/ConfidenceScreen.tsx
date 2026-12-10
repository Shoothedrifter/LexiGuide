/**
 * 置信度自评（1-5）屏：会话前后各一次
 * specs §7 Sessions 表 confidence_before / after
 * 无文字动画，5 个大按钮
 */

interface Props {
  title: string
  subtitle: string
  onSubmit: (value: number) => void
}

const FACES = ['😞', '😔', '😐', '🙂', '😊'] as const

export function ConfidenceScreen({ title, subtitle, onSubmit }: Props) {
  return (
    <div className="screen" style={{ justifyContent: 'center' }}>
      <h2>{title}</h2>
      <p>{subtitle}</p>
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
            style={{ flexDirection: 'column', minWidth: 72, gap: '0.2rem' }}
            onClick={() => onSubmit(v)}
            aria-label={`Confidence ${v} of 5`}
          >
            <span aria-hidden="true" style={{ fontSize: '1.6rem' }}>{FACES[v - 1]}</span>
            <span>{v}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
