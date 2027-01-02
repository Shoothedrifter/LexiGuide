// Ahafox V12 core.js, FOXM brand mark and pip("idle", "scarf") with its lantern.
// Keep the original vector paths, palette, layer order and aspect ratios.
type AhaFoxProps = { size: number; variant: 'mark' | 'mascot' }

export function AhaFox({ size, variant }: AhaFoxProps) {
  if (variant === 'mark') {
    return <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="8" fill="#23345F"/>
      <g transform="translate(2.200 2) scale(.86)">
        <path d="M4 4Q10 6 13 10Q16 9 19 10Q22 6 28 4Q30 13 27 19Q23 25 16 29Q9 25 5 19Q2 13 4 4z" fill="#F08A4B"/>
        <path d="M5 19Q10 18 13.500 21.500Q15 24 16 29Q9 25 5 19zM27 19Q22 18 18.500 21.500Q17 24 16 29Q23 25 27 19z" fill="#FFF3E0"/>
        <path d="M16 11q3.500 4 0 8.500q-3.500-4.500 0-8.500z" fill="#F6C445"/>
        <circle cx="10.500" cy="16" r="1.600" fill="#141B36"/>
        <circle cx="21.500" cy="16" r="1.600" fill="#141B36"/>
        <path d="M14.300 24.500h3.400l-1.700 2.300z" fill="#141B36"/>
      </g>
    </svg>
  }

  return <svg width={size} height={size * 162 / 144} viewBox="-14 -3 144 162" aria-hidden="true" focusable="false">
    <path d="M72 146C108 154 128 126 121 92C117 74 103 69 99 84C96 102 92 114 72 120z" fill="none" stroke="#FFF9EC" strokeWidth="10" strokeLinejoin="round" strokeLinecap="round"/>
    <path d="M37 74Q24 108 27 148Q28 153 34 153H76Q82 153 82 148Q84 108 71 74z" fill="none" stroke="#FFF9EC" strokeWidth="10" strokeLinejoin="round" strokeLinecap="round"/>
    <path d="M37 96Q22 104 13 116" fill="none" stroke="#FFF9EC" strokeWidth="20" strokeLinejoin="round" strokeLinecap="round"/>
    <g transform="rotate(0 54 60)">
      <path d="M19 7Q32 12 41 22Q54 18 67 22Q76 12 89 7Q95 30 90 46Q82 64 54 78Q26 64 18 46Q13 30 19 7z" fill="none" stroke="#FFF9EC" strokeWidth="10" strokeLinejoin="round"/>
    </g>
    <g stroke="#1D2233" strokeWidth="3.200" strokeLinejoin="round">
      <path d="M72 146C108 154 128 126 121 92C117 74 103 69 99 84C96 102 92 114 72 120z" fill="#E8702A"/>
      <path d="M121 92C117 74 103 69 99 84Q100 92 98 98Q106 92 110 98Q115 92 121 98z" fill="#FFF3E0"/>
      <path d="M37 74Q24 108 27 148Q28 153 34 153H76Q82 153 82 148Q84 108 71 74z" fill="#E8702A"/>
      <path d="M42 84Q54 92 66 84Q72 112 66 132Q54 140 42 132Q36 112 42 84z" fill="#FFF3E0" stroke="none"/>
      <path d="M28 140Q40 132 50 142L50 153H34Q27 153 28 140zM81 140Q68 132 58 142L58 153H76Q82 153 81 140z" fill="#3A2B3F"/>
    </g>
    <path d="M37 96Q22 104 13 116" fill="none" stroke="#1D2233" strokeWidth="14" strokeLinecap="round"/>
    <path d="M37 96Q22 104 13 116" fill="none" stroke="#E8702A" strokeWidth="8.500" strokeLinecap="round"/>
    <path d="M35 73q19 12 38 0l3 11q-22 12-44 0z" fill="#F6C445" stroke="#1D2233" strokeWidth="3" strokeLinejoin="round"/>
    <path d="M63 86l5 22 11-3-7-22z" fill="#F6C445" stroke="#1D2233" strokeWidth="3" strokeLinejoin="round"/>
    <g transform="rotate(0 54 60)">
      <path d="M19 7Q32 12 41 22Q54 18 67 22Q76 12 89 7Q95 30 90 46Q82 64 54 78Q26 64 18 46Q13 30 19 7z" fill="#E8702A" stroke="#1D2233" strokeWidth="3.400" strokeLinejoin="round"/>
      <path d="M24 15Q31 19 36 26Q28 29 25 34Q22 24 24 15zM84 15Q77 19 72 26Q80 29 83 34Q86 24 84 15z" fill="#3A2B3F"/>
      <path d="M19 47Q36 46 46 56Q51 62 54 76Q27 64 19 47zM89 47Q72 46 62 56Q57 62 54 76Q81 64 89 47z" fill="#FFF3E0"/>
      <ellipse cx="39" cy="45" rx="6" ry="6.500" fill="#fff"/>
      <ellipse cx="69" cy="45" rx="6" ry="6.500" fill="#fff"/>
      <circle cx="40" cy="46" r="4" fill="#1D2233"/>
      <circle cx="68" cy="46" r="4" fill="#1D2233"/>
      <path d="M31 42.500q8-5.500 15.500-1.500M61.500 41q7.500-4 15.500 1.500" fill="#E8702A" stroke="#1D2233" strokeWidth="3.200" strokeLinecap="round"/>
      <path d="M48 62q6-4 12 0q-2 7-6 7t-6-7z" fill="#1D2233"/>
      <path d="M43 25Q42 12 56 11Q53 15 56 17Q63 13 69 17Q64 19 65 24Q58 21 54 30Q50 22 43 25z" fill="#C9551A" stroke="#1D2233" strokeWidth="2.500" strokeLinejoin="round"/>
    </g>
    <g transform="translate(11 115) scale(1.05)">
      <circle cy="14" r="17" fill="#F6C445" opacity=".28"/>
      <path d="M-6 3q6-11 12 0" fill="none" stroke="#1D2233" strokeWidth="2.500"/>
      <rect x="-8" y="3" width="16" height="21" rx="5" fill="#F6C445" stroke="#1D2233" strokeWidth="2.800"/>
      <path d="M0 8q5 5 0 11q-5-6 0-11z" fill="#FFF9E6"/>
    </g>
  </svg>
}
