import { Fragment, useMemo } from 'react'
import { findMarkdownHighlight, parseMaterialMarkdown, splitMarkdownHighlight } from '../../lib/material-markdown'
import type { MarkdownLine, TextFragment } from '../../lib/material-markdown'

interface Props {
  markdown: string
  lang: string
  sentences: string[]
  sentenceIndex: number
  playing: boolean
}

const headingTags = ['h3', 'h4', 'h5', 'h6'] as const

export function MaterialMarkdown({ markdown, lang, sentences, sentenceIndex, playing }: Props) {
  const { blocks, comparableText } = useMemo(() => parseMaterialMarkdown(markdown), [markdown])
  const highlight = findMarkdownHighlight(comparableText, sentences, sentenceIndex)
  const highlightClass = playing ? 'material-sentence-playing' : 'material-sentence-current'

  function renderText(fragment: TextFragment) {
    const [before, active, after] = splitMarkdownHighlight(fragment, highlight)
    return active ? <>{before}<span className={highlightClass}>{active}</span>{after}</> : before
  }

  function renderLines(lines: MarkdownLine[]) {
    return lines.map((line, index) => (
      <Fragment key={index}>
        {renderText(line)}
        {index < lines.length - 1 && (line.hardBreak ? <br /> : ' ')}
      </Fragment>
    ))
  }

  return (
    <div className="material-passage-text material-markdown" lang={lang}>
      {blocks.map((block, index) => {
        switch (block.type) {
          case 'heading': {
            const Heading = headingTags[Math.min(headingTags.length, block.level) - 1]
            return <Heading key={index}>{renderText(block.content)}</Heading>
          }
          case 'paragraph':
            return <p key={index}>{renderLines(block.lines)}</p>
          case 'list': {
            const items = block.items.map((item, itemIndex) => <li key={itemIndex}>{renderLines(item)}</li>)
            return block.start === undefined ? <ul key={index}>{items}</ul> : <ol key={index} start={block.start}>{items}</ol>
          }
          case 'table':
            return <div key={index} className="material-markdown-table">
              <table>
                <thead><tr>{block.headers.map((cell, cellIndex) => <th key={cellIndex} scope="col">{renderText(cell)}</th>)}</tr></thead>
                <tbody>{block.rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{renderText(cell)}</td>)}</tr>
                ))}</tbody>
              </table>
            </div>
        }
      })}
    </div>
  )
}
