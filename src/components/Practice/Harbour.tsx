export function Harbour({ t }: { t: (en: string, zh: string) => string }) {
  return <svg className="lp-picture" viewBox="0 0 360 180" role="img"
    aria-label={t('Two sailboats near a red lighthouse. Birds fly above the hills.', '兩艘帆船靠近一座紅色燈塔。小鳥在山上飛翔。')}>
    <rect width="360" height="180" fill="#e5f2f3" />
    <circle cx="258" cy="43" r="21" fill="#f8c657" />
    <path d="M0 107 70 61 153 110 219 70 314 115 360 90V135H0Z" fill="#86b3a2" />
    <path d="M0 102 54 90 131 130 238 99 360 119V137H0Z" fill="#4c8474" />
    <path d="M0 120H360V180H0Z" fill="#6cb2c4" />
    <path d="M0 111Q65 97 105 129H0Z" fill="#325953" />
    <path d="M34 111 41 48H60L68 111Z" fill="#bd4829" />
    <path d="M38 75H63L65 89H36Z" fill="#fff7de" />
    <path d="M41 48V33H60V48Z" fill="#ffe5a1" stroke="#244343" strokeWidth="3" />
    <path d="M33 33 51 21 68 33Z" fill="#ad412b" />
    {[0, 1].map(i => <g key={i} transform={i ? 'translate(253 135) scale(.66)' : 'translate(155 153)'}>
      <path d="M-37 -9H40L27 2H-24Z" fill="#284949" />
      <path d="M0 -10V-77" stroke="#244343" strokeWidth="3" />
      <path d="M5 -71 35 -15H5Z" fill="#fffbec" /><path d="M-5 -56 -32 -15H-5Z" fill="#ffcb68" />
    </g>)}
    <path d="M101 34q9 -8 16 2q7 -10 16 -2M170 53q6 -6 13 0q6 -6 13 0" fill="none" stroke="#244343" strokeWidth="3" />
    <path d="M24 144h46M103 164h65M215 149h52M295 162h48" stroke="#def7f5" strokeWidth="3" strokeLinecap="round" />
  </svg>
}
