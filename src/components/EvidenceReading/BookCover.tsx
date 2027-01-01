import { cityLesson, seedLesson, type ReadingLesson } from '../../lib/reading-lessons'

// These covers illustrate the two built-in stories. New catalogue entries get an open book.
export function BookCover({ lesson }: { lesson: ReadingLesson }) {
  const city = lesson.pack === cityLesson.pack
  const seed = lesson.pack === seedLesson.pack
  return <svg aria-hidden="true" focusable="false" width="100%" viewBox="0 0 190 112" className="book-cover">
    <rect width="190" height="112" rx="9" fill={city ? '#24413e' : seed ? '#d9e5ca' : '#f7e2c7'} />
    {city ? <>
      <circle cx="145" cy="27" r="16" fill="#f7d273" />
      <path fill="#45665c" d="M0 78h12V44h25V23h11V14h3v9h12v40h18V38h23v-9h22v29h24V45h24v33h16v25H0z" />
      <path fill="#132f2d" d="M0 108V57h26v51h8V32h34v76h9V56h24v52h9V47h32v61h8V69h25v39z" />
      <path stroke="#ffd267" strokeWidth="3" fill="none" d="M41 40h20v10H41zM117 54h18v16h-18zM81 65h15m-15 6h15" />
      <path stroke="#e59573" strokeWidth="2.5" d="M5 65h15M42 61h8m4 0h7m56 18h18m21 0h13" />
      <path fill="#8fbab0" d="M0 96q40-8 98 1t92-6v14H0z" />
      <path stroke="#c0d8bc" strokeWidth="3" d="M30 105h46m26 1h26m25-5h26" />
    </> : seed ? <>
      <circle fill="#f4be43" cx="146" cy="27" r="18" />
      <path fill="#8db6a0" d="M0 70q27-23 65-1t78-3q30-17 47-8v45H0z" />
      <path fill="#296354" d="M0 83q41-10 90 0t100-9v29H0z" />
      <g stroke="#214839" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path fill="#f4cd7b" d="M23 78h144v9H23zm6 9h7v21h-7zm125 0h7v21h-7z" />
        <path fill="#fff8de" d="M39 41h35v36H39z" /><path d="M40 43l17 12 16-12" fill="none" />
        <path fill="#da8159" d="M90 52h44l-6 25H96z" /><path fill="#f0a672" d="M87 47h50v8H87z" />
        <path fill="none" d="M112 47q0-17-6-22" />
        <path fill="#518a52" d="M110 37q-27-1-25-21 21-1 25 21Zm2 3q0-21 22-20 0 17-22 20Z" />
      </g>
    </> : <g stroke="#214839" strokeLinejoin="round" strokeWidth="3">
      <path d="M26 33h138v57H26z" fill="#457869" />
      <path d="M95 33Q73 19 33 25v56q36-5 62 5 26-10 62-5V25q-40-6-62 8Z" fill="#fffdf8" />
      <path d="M95 33v53M45 41l35 3M45 53l35 3M45 65l22 2M110 43l32-3m-32 15 32-3" fill="none" />
      <path fill="#f6c445" d="M119 23v45l7-8 7 6V23z" />
    </g>}
  </svg>
}
