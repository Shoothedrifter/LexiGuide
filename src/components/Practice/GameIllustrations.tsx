// Scene artwork is decorative. Instructions and answer state are always available as text.
export function Gull() {
  return <svg aria-hidden="true" viewBox="0 0 130 145" fill="none" stroke="#192d2b" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
    <path d="M66 97v38H49m34-35v35H69" />
    <path d="M42 42 14 54l34 3" fill="#ffca52"/>
    <path d="M113 70q-14 26-55-30C45 22 19 40 30 59c8 12-7 41 31 51q42 9 52-40Z" fill="#fffef3"/>
    <path d="M51 75q15 16 50 8-30 32-50-8Z" fill="#b0cfd1"/>
    <path d="M27 43q11-21 33-6l8-9-7 16z" fill="#ee7450"/>
    <path d="M46 61q-6 19-19 25l-6-6 7-14m2-7 19 1-1 10-18-2Z" fill="#eb7953"/>
    <circle cx="41" cy="48" r="2" fill="currentColor"/>
  </svg>
}

export function GearArt({ gear }: { gear: string }) {
  return <svg aria-hidden="true" viewBox="0 0 48 48" fill="none" stroke="#172f30" strokeWidth="2.8" strokeLinejoin="round" strokeLinecap="round">
    {gear === 'lantern' ? <>
      <path d="M18 14V9a6 6 0 0 1 12 0v5M16 43h16" />
      <rect x="10" y="13" width="28" height="27" rx="7" fill="#ffcb50"/><path d="M24 20v13" stroke="#bb562e" strokeWidth="5"/>
    </> : gear === 'umbrella' ? <>
      <path d="M24 5v33a5 5 0 0 0 10 0" /><path d="M3 25c0-24 42-24 42 0q-6-4-14 0-7-4-14 0-6-4-14 0Z" fill="#eb8051"/>
    </> : <>
      <path d="M24 6v8" /><circle cx="24" cy="36" r="6" fill="#ffce57"/>
      <path d="M4 35c11-3 0-24 20-24s9 21 20 24Z" fill="#71b9a9"/>
    </>}
  </svg>
}

export function Customer({ second }: { second: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 124 148">
    <path d="M5 148q0-54 57-54t57 54Z" fill={second ? '#7aadc8' : '#b25332'} />
    <path d="M29 98Q0 21 64 21t29 77Z" fill="#172928"/>
    <circle cx="62" cy="64" r="39" fill={second ? '#b87348' : '#f0ba8d'}/>
    <path d="M20 56Q19 10 64 16q34 3 42 45-39-40-86-5" fill="#172928"/>
    {second ? <path d="M19 43q6-38 42-38t43 38L15 45 2 39Z" fill="#fac756"/> : <circle cx="83" cy="21" r="19" fill="#172928"/>}
    <circle cx="46" cy="65" r="4" fill="#172928"/><circle cx="78" cy="65" r="4" fill="#172928"/>
    <path d="M48 82q14 13 28 0" stroke="#172928" strokeWidth="4" fill="none" strokeLinecap="round"/>
  </svg>
}

function Fish({ colour }: { colour: string }) {
  return <g>
    <path d="M65 20 94 6v43L65 35Z" fill={colour}/>
    <ellipse cx="40" cy="28" rx="34" ry="22" fill={colour}/>
    <path d="M31 8q18 19 0 41M51 8q18 18 0 40" stroke="#fff7e5" strokeWidth="7" fill="none"/>
    <circle cx="19" cy="25" r="7" fill="white"/><circle cx="17" cy="25" r="4" fill="#213533"/>
    <path d="M10 36q8 8 15 1" stroke="#442e25" strokeWidth="2" fill="none"/>
  </g>
}

export function Bay({ expanded = false, index = 0, typed = 0 }: { expanded?: boolean; index?: number; typed?: number }) {
  const height = expanded ? 280 : 133
  return <svg className="game-bay" viewBox={'0 0 420 ' + height} aria-hidden="true">
    <path d="M101 0h34L39 310H5zM177 0h51L130 310H79ZM314 0h25L242 310h-25Z" fill="#d9fcff" opacity=".07"/>
    <g transform={'translate(' + (expanded ? 205 : 197) + ' 8)'}>
      <path d="M9 58q28-28 80-29l22-24 4 26 53 18 32-31-11 40 11 35-32-30-66 16-29 21 6-21q-43-2-70-21" fill="#87a4b0"/>
      <path d="M9 58q21 24 79 21l78-17Z" fill="#e9eee9"/>
      <path d="M18 62q16 13 37 3l-10 9Z" fill="#203936"/>
      <path d="M53 48l-3 12m11-12-3 12m11-12-3 12" stroke="#4c737e" strokeWidth="2"/>
      <circle cx="40" cy="50" r="4" fill="#193232"/>
    </g>
    <g transform={expanded ? 'translate(' + (55 + Math.min(typed, 6)*20) + ' 115)' : 'translate(25 39)'}>
      <Fish colour={index ? '#ffca4b' : '#f07e3f'}/>
      <g stroke="#d3ebec" strokeWidth="2" fill="none"><circle cx="4" cy="4" r="5"/><circle cx="18" cy="-12" r="3"/></g>
    </g>
    {expanded && <>
      <path d="M0 199q17-56 26 14 7-24 14-36-3 58 5 72l20 31H0Z" fill="#488678"/>
      <path d="M0 280v-38q17-55 47 12 42-3 60 26Z" fill="#eb956c"/>
      <path d="M0 271q120-16 193 4t227-8v14H0Z" fill="#dfb479"/>
      <g transform="translate(278 198) scale(.8)"><Fish colour={index ? '#ff936a' : '#8bc9de'}/></g>
    </>}
  </svg>
}

export function PositionPicture({ cups = false }: { cups?: boolean }) {
  return <svg className="game-position" aria-hidden="true" viewBox="0 0 360 208">
    <rect width="360" height="208" fill="#dfebe2"/>
    <path d="M0 154h360v54H0z" fill="#f9e8b5"/>
    {cups ? ['#6ea7cd','#cd5034','#478c6f'].map((colour, i) => <g key={colour} transform={'translate('+(31+i*104)+' 78)'}>
      <circle cx="61" cy="35" r="20" stroke={colour} strokeWidth="10" fill="none"/>
      <path d="M0 8h65l-6 66Q33 83 7 74Z" fill={colour}/>
      <ellipse cx="32.5" cy="8" rx="32.5" ry="6" fill="#fff7df" stroke={colour} strokeWidth="5"/>
    </g>) : <>
      <path d="M115 168V25h13v46h105V25h13v143h-13V86H128v82Z" fill="#975f3a"/>
      <rect x="111" y="30" width="139" height="26" rx="5" fill="#c88c55"/>
      <rect x="107" y="70" width="146" height="15" rx="5" fill="#d29e67"/>
      <path d="M206 159q22-3 16-35" fill="none" stroke="#b55f2d" strokeWidth="9" strokeLinecap="round"/>
      <ellipse cx="186" cy="150" rx="33" ry="17" fill="#cf7136"/>
      <path d="M142 132v-30l15 11 17-1 13-10v30c0 25-45 25-45 0Z" fill="#e38843"/>
      <circle cx="154" cy="129" r="3"/><circle cx="175" cy="129" r="3"/>
      <path d="M161 135h7l-3 4z" fill="#603f30"/>
      <path d="M152 137l-15-2m15 5-15 3m40-6 16-2m-16 5 16 3" stroke="#654124" strokeWidth="1.5"/>
    </>}
  </svg>
}

export function Tram() {
  return <svg aria-hidden="true" viewBox="0 0 52 64">
    <path d="M26 10V2M12 2h28" stroke="#233e39" strokeWidth="4"/>
    <rect x="5" y="9" width="42" height="49" rx="5" fill="#215449"/>
    <path d="M10 15h13v12H10zm19 0h13v12H29zM10 32h13v11H10zm19 0h13v11H29Z" fill="#fff6d9"/>
    <circle cx="26" cy="51" r="4" fill="#ffcc4f"/>
  </svg>
}

const signs = ['PIER','DIM SUM','BOOKS','CINEMA','TAILOR','12:00','MARKET','BAY','CAFE','TRAM','HOME']
export function Skyline({ lights = 0, roof = '', fog = false }: { lights?: number; roof?: string; fog?: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 1100 305" className="game-sky">
    <rect width="1100" height="305" fill="#183630"/>
    <circle cx="1018" cy="42" r="19" fill="#fff1c1"/>
    {signs.map((sign,i) => {
      const on = i < lights
      const height = [109,166,126,194,105,147,183,116,145,117,159][i]
      return <g key={sign} transform={'translate('+(17+97*i)+' '+(252-height)+')'}>
        <rect width="91" height={height} fill={on ? '#39776f' : '#234841'} />
        <rect x="5" y="10" width="81" height="37" rx="6" stroke={on ? '#ffcb50' : '#446660'} fill="#1b3935" strokeWidth="3"/>
        <text x="45" y="34" fontSize="16" fontWeight="bold" textAnchor="middle" fill={on ? '#ffdb77' : '#56766e'}>{sign}</text>
        {[0,1,2,3].filter(j=>j*25+77<height).map(j=><path key={j} d={'M13 '+(60+j*25)+'h26v14H13zm39 0h26v14H52z'} fill={on ? '#ffeea7' : '#173833'}/>)}
        {roof === 'flag' && i === 0 && <path d="M45 0v-51l35 12-35 12" stroke="#f8d08b" strokeWidth="4" fill="#e98251"/>}
        {roof === 'lantern' && i === 0 && <g transform="translate(45 -23)"><ellipse rx="17" ry="21" fill="#ef865b"/><path d="M-10-19h20M-10 19h20" stroke="#fdd768" strokeWidth="6"/></g>}
        {on && <path d={'M22 '+(height+11)+'h40m-26 12h36m-54 11h45'} stroke="#eac766" strokeWidth="5" opacity=".45"/>}
      </g>
    })}
    {fog && <g fill="#e6efec" opacity={lights ? '.34' : '.77'}>
      <path d="M0 32Q311 0 325 108T0 162Z"/>
      <ellipse cx="589" cy="119" rx="278" ry="81"/>
      <path d="M1100 33Q850 0 824 102T1100 174Z"/>
      <ellipse cx="767" cy="238" rx="290" ry="67"/>
      <path d="M0 195Q470 116 585 224T0 291Z"/>
    </g>}
  </svg>
}
