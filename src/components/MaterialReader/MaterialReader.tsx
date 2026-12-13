import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { MaterialErrorCode, MaterialPage, MaterialStatusResponse } from '../../../shared/materials'
import { MaterialRequestError, materialApi } from '../../lib/material-api'
import {
  clearReaderPosition, loadReaderPosition, saveReaderPosition,
  splitSentences, splitSpeech, type ReaderPosition,
} from '../../lib/material-reader'
import type { PlaybackOutcome, PlaybackState } from '../../lib/tts-playback'
import './material-reader.css'

interface Props {
  onBack: () => void
  playback: PlaybackState | null
  playSentence: (
    sentence: { id: string; text: string },
    onFinish: (outcome: PlaybackOutcome) => void,
  ) => void
  pauseReading: () => void
  audioEnabled: boolean
}

type SelectedFile = { file: File; requestId: string }
type RequestIssue = { kind: 'upload' | 'status' | 'page' | 'preview' | 'remove'; message: string }

function restorePosition(): ReaderPosition | null {
  try { return loadReaderPosition(window.localStorage) }
  catch { return null }
}

function writePosition(position: ReaderPosition | null) {
  try {
    if (position) saveReaderPosition(window.localStorage, position)
    else clearReaderPosition(window.localStorage)
  } catch {
    // The current reading session can continue when browser storage is unavailable.
  }
}

function uploadMessage(error: unknown) {
  if (error instanceof MaterialRequestError) {
    if (error.status === 413) return 'This PDF is too large. Choose a smaller PDF and try again.'
    if (error.status === 400) return 'We could not open this file as a PDF. Choose another PDF and try again.'
    if (error.status === 404) return 'PDF uploads are not available right now.'
    return error.message
  }
  return 'Your PDF could not be uploaded. Check your connection and try again.'
}

function processingMessage(code?: MaterialErrorCode) {
  switch (code) {
    case 'PDF_PASSWORD_REQUIRED': return 'This PDF is locked. Upload an unlocked copy.'
    case 'PDF_PAGE_LIMIT': return 'This PDF has more than 10 pages. Upload a copy with just the pages you need.'
    case 'PDF_PREVIEW_LIMIT':
    case 'PDF_TIMEOUT': return 'This PDF was too complex to process. Try uploading fewer pages.'
    default: return 'We could not read this PDF. Choose a PDF with selectable text and try again.'
  }
}

function queued(material: MaterialStatusResponse) {
  return material.status === 'queued' || material.status === 'processing'
}

export function MaterialReader({ onBack, playback, playSentence, pauseReading, audioEnabled }: Props) {
  const [position, setPosition] = useState(restorePosition)
  const [material, setMaterial] = useState<MaterialStatusResponse | null>(null)
  const [page, setPage] = useState<MaterialPage | null>(null)
  const [selectedFile, setSelectedFile] = useState<SelectedFile | null>(null)
  const [showUpload, setShowUpload] = useState(false)
  const [showPreview, setShowPreview] = useState(false)
  const [preview, setPreview] = useState<{ page: string; url: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [issue, setIssue] = useState<RequestIssue | null>(null)
  const [retry, setRetry] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const request = useRef<AbortController | null>(null)
  const readingRun = useRef(0)

  const moveTo = useCallback((nextPosition: ReaderPosition | null) => {
    setPosition(nextPosition)
    writePosition(nextPosition)
  }, [])

  const stopReading = useCallback(() => {
    ++readingRun.current
    pauseReading()
    setReading(false)
  }, [pauseReading])

  const materialId = position?.materialId
  const activeMaterial = material?.materialId === materialId ? material : null
  const pageNumber = position?.pageNumber ?? 1
  const revision = activeMaterial?.revision ?? position?.revision ?? 1
  const activePage = page?.materialId === materialId && page?.pageNumber === pageNumber && page?.revision === revision
    ? page
    : null
  const pageEntry = activeMaterial?.pages.find((entry) => entry.pageNumber === pageNumber)
  const pageReady = Boolean(pageEntry)
  const previewKey = `${materialId}:${revision}:${pageNumber}`

  useEffect(() => {
    if (!materialId) return
    const controller = new AbortController()
    let timer: number | undefined

    async function refreshStatus() {
      if (!materialId) return
      try {
        const next = await materialApi.status(materialId, controller.signal)
        if (controller.signal.aborted) return
        setMaterial(next)
        if (queued(next)) timer = window.setTimeout(() => void refreshStatus(), 1200)
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof MaterialRequestError && error.status === 404) {
          stopReading()
          moveTo(null)
          setMaterial(null)
          setPage(null)
          setPreview(null)
          setNotice('That PDF is no longer available. Upload a PDF to keep reading.')
          return
        }
        setIssue({ kind: 'status', message: 'Could not check your PDF. Check your connection and try again.' })
      }
    }

    void refreshStatus()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [materialId, moveTo, retry, stopReading])

  useEffect(() => {
    const lastPage = activeMaterial?.pageCount
    if (position && lastPage && pageNumber > lastPage) {
      moveTo({ materialId: position.materialId, revision, pageNumber: lastPage })
    }
  }, [activeMaterial?.pageCount, moveTo, pageNumber, position, revision])

  useEffect(() => {
    if (!materialId || !pageReady) return
    const controller = new AbortController()
    void materialApi.page(materialId, revision, pageNumber, controller.signal).then(
      (next) => { if (!controller.signal.aborted) setPage(next) },
      () => {
        if (!controller.signal.aborted) setIssue({ kind: 'page', message: 'Could not open this page. Try again.' })
      },
    )
    return () => controller.abort()
  }, [materialId, pageReady, pageNumber, revision, retry])

  const hasPreview = Boolean(pageEntry?.hasPreview)
  useEffect(() => {
    if (!materialId || !showPreview || !hasPreview) return
    const controller = new AbortController()
    let objectUrl: string | undefined
    void materialApi.preview(materialId, revision, pageNumber, controller.signal).then(
      (blob) => {
        if (controller.signal.aborted) return
        objectUrl = URL.createObjectURL(blob)
        setPreview({ page: previewKey, url: objectUrl })
      },
      () => {
        if (!controller.signal.aborted) setIssue({ kind: 'preview', message: 'Could not load the original page. Try again.' })
      },
    )
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [materialId, showPreview, hasPreview, pageNumber, previewKey, revision, retry])

  useEffect(() => { heading.current?.focus() }, [])

  useEffect(() => () => {
    const pending = request.current
    request.current = null
    pending?.abort()
    ++readingRun.current
    pauseReading()
  }, [pauseReading])

  const segments = activePage?.segments ?? []
  const segmentIndex = Math.max(0, segments.findIndex(({ segmentId }) => segmentId === position?.segmentId))
  const segment = segments[segmentIndex]
  const sentences = useMemo(() => segment ? splitSentences(segment.text, segment.lang) : [], [segment])
  const sentenceIndex = Math.max(0, Math.min(position?.sentenceIndex ?? 0, sentences.length - 1))
  const pageCount = activeMaterial?.pageCount ?? activeMaterial?.pages.length ?? 0

  function changePage(pageNumber: number) {
    if (!position || pageNumber < 1 || pageNumber > pageCount) return
    stopReading()
    setIssue(null)
    setPreview(null)
    moveTo({ materialId: position.materialId, revision, pageNumber })
  }

  function changeSegment(index: number) {
    if (!position || !segments[index]) return
    stopReading()
    moveTo({ ...position, segmentId: segments[index].segmentId, sentenceIndex: 0 })
  }

  function changeSentence(index: number) {
    if (!position || !segment || !sentences[index]) return
    stopReading()
    moveTo({ ...position, segmentId: segment.segmentId, sentenceIndex: index })
  }

  function sentenceId(index: number) {
    return `material:${previewKey}:${segment?.segmentId}:${index}`
  }

  function speak(continuePassage: boolean) {
    if (!position || !segment || segment.quality !== 'ready' || !sentences[sentenceIndex] || !audioEnabled) return
    const run = ++readingRun.current
    pauseReading()
    setReading(true)
    const startingPosition = { ...position, segmentId: segment.segmentId }

    function play(index: number, chunks = splitSpeech(sentences[index]), chunk = 0) {
      if (run !== readingRun.current) return
      if (!chunks[chunk]) {
        setReading(false)
        return
      }
      if (chunk === 0) moveTo({ ...startingPosition, sentenceIndex: index })
      playSentence({ id: sentenceId(index), text: chunks[chunk] }, (outcome) => {
        if (run !== readingRun.current) return
        if (outcome !== 'ended') return setReading(false)
        if (chunks[chunk + 1]) play(index, chunks, chunk + 1)
        else if (continuePassage && sentences[index + 1]) play(index + 1)
        else setReading(false)
      })
    }

    play(sentenceIndex)
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedFile || request.current) return
    const controller = new AbortController()
    request.current = controller
    setIssue(null)
    setNotice(null)
    setBusy(true)
    try {
      const uploaded = await materialApi.upload(selectedFile.file, selectedFile.requestId, controller.signal)
      if (controller.signal.aborted) return
      stopReading()
      setPage(null)
      setShowPreview(false)
      setPreview(null)
      setMaterial(uploaded)
      moveTo({ materialId: uploaded.materialId, revision: uploaded.revision, pageNumber: 1 })
      setShowUpload(false)
      setSelectedFile(null)
      heading.current?.focus()
    } catch (error) {
      if (!controller.signal.aborted) setIssue({ kind: 'upload', message: uploadMessage(error) })
    } finally {
      if (request.current === controller) {
        request.current = null
        setBusy(false)
      }
    }
  }

  async function removeMaterial() {
    if (!materialId || request.current) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setIssue(null)
    try {
      await materialApi.remove(materialId, controller.signal)
      if (controller.signal.aborted) return
      stopReading()
      moveTo(null)
      setNotice('PDF removed.')
      setMaterial(null)
      setPage(null)
      setShowPreview(false)
      setPreview(null)
    } catch {
      if (!controller.signal.aborted) setIssue({ kind: 'remove', message: 'Could not remove this PDF. Try again.' })
    } finally {
      if (request.current === controller) {
        request.current = null
        setBusy(false)
      }
    }
  }

  const uploading = !position || showUpload
  const activeSpeech = playback?.target.kind === 'material' && playback.target.id === sentenceId(sentenceIndex)
  const playingSentence = activeSpeech && playback.phase === 'playing'
  const audioUnavailable = activeSpeech && playback.phase === 'unavailable'
  const canRead = Boolean(segment?.quality === 'ready' && sentences.length && audioEnabled)

  return (
    <main className="screen material-reader">
      <header className="material-reader-header">
        <button className="btn-secondary" onClick={onBack}>Back</button>
        <h1 ref={heading} tabIndex={-1}>Material reader</h1>
        {position && !showUpload && (
          <button className="btn-secondary" disabled={busy} onClick={() => {
            stopReading()
            setIssue(null)
            setNotice(null)
            setShowUpload(true)
          }}>Upload another PDF</button>
        )}
      </header>

      {notice && <p className="material-reader-notice" role="status">{notice}</p>}
      {issue && <div className="material-reader-notice" role="alert">
        <p>{issue.message}</p>
        {(issue.kind === 'status' || issue.kind === 'page' || issue.kind === 'preview') && (
          <button className="btn-secondary" onClick={() => {
            setIssue(null)
            setRetry((attempt) => attempt + 1)
          }}>Try again</button>
        )}
      </div>}

      {uploading ? (
        <section className="card material-upload" aria-labelledby="material-upload-title">
          <h2 id="material-upload-title">Read your own PDF</h2>
          <p>Choose a PDF with selectable text. You can read it one passage at a time and listen to any sentence again.</p>
          <form className="form-stack" onSubmit={(event) => void upload(event)}>
            <label className="material-file-label" htmlFor="material-pdf">
              Choose PDF
              <input
                id="material-pdf"
                type="file"
                accept="application/pdf,.pdf"
                disabled={busy}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0]
                  setSelectedFile(file ? { file, requestId: crypto.randomUUID() } : null)
                  setIssue(null)
                }}
              />
            </label>
            <div className="material-reader-controls">
              <button className="btn-primary" type="submit" disabled={!selectedFile || busy}>Upload PDF</button>
              {busy && <button className="btn-secondary" type="button" onClick={() => request.current?.abort()}>Cancel upload</button>}
              {position && !busy && (
                <button className="btn-secondary" type="button" onClick={() => {
                  setShowUpload(false)
                  setSelectedFile(null)
                  setIssue(null)
                }}>Return to PDF</button>
              )}
            </div>
            {busy && <p role="status">Uploading PDF…</p>}
          </form>
        </section>
      ) : (
        <>
          {(!activeMaterial || queued(activeMaterial)) && !issue && (
            <p className="material-reader-notice" role="status">
              {activeMaterial ? 'Preparing the pages…' : 'Opening your PDF…'}
            </p>
          )}
          {activeMaterial?.status === 'failed' && pageCount === 0 && (
            <p className="material-reader-notice" role="status">{processingMessage(activeMaterial.errorCode)}</p>
          )}

          {pageCount > 0 && (
            <>
              <nav className="material-page-bar" aria-label="PDF pages">
                <div className="material-reader-controls">
                  <button className="btn-secondary" disabled={pageNumber <= 1} onClick={() => changePage(pageNumber - 1)}>Previous page</button>
                  <p aria-live="polite">Page {pageNumber} of {pageCount}</p>
                  <button className="btn-secondary" disabled={pageNumber >= pageCount} onClick={() => changePage(pageNumber + 1)}>Next page</button>
                </div>
                {hasPreview && (
                  <button className="btn-secondary" aria-expanded={showPreview} aria-controls="material-original" onClick={() => {
                    if (issue?.kind === 'preview') setIssue(null)
                    setPreview(null)
                    setShowPreview(!showPreview)
                  }}>{showPreview ? 'Hide original page' : 'Show original page'}</button>
                )}
              </nav>

              <div className={`material-reader-pages${showPreview && hasPreview ? ' material-reader-with-original' : ''}`}>
                <section className="card material-passage" aria-labelledby="material-passage-title">
                  <h2 id="material-passage-title">
                    {segments.length ? `Passage ${segmentIndex + 1} of ${segments.length}` : 'Page text'}
                  </h2>
                  {pageReady && !activePage && issue?.kind !== 'page' && <p role="status">Opening page text…</p>}
                  {activePage && !segments.length && <p>This page has no selectable text. You can still view the original page.</p>}
                  {segment && (
                    <>
                      {segment.quality === 'needs_review' && <p>Check this passage against the original page before reading it.</p>}
                      <p className="material-passage-text" lang={segment.lang}>
                        {sentences.map((sentence, index) => (
                          <span key={index} className={index === sentenceIndex ? (playingSentence ? 'material-sentence-playing' : 'material-sentence-current') : undefined}>
                            {sentence}{index < sentences.length - 1 ? ' ' : ''}
                          </span>
                        ))}
                      </p>
                      <div className="material-reader-controls">
                        {reading
                          ? <button className="btn-primary" onClick={stopReading}>Pause reading</button>
                          : <button className="btn-primary" onClick={() => speak(true)} disabled={!canRead}>
                            {sentenceIndex > 0 ? 'Read from here' : 'Read passage'}
                          </button>}
                        <button className="btn-secondary" onClick={() => speak(false)} disabled={!canRead}>Replay sentence</button>
                      </div>
                      <nav className="material-sentence-bar" aria-label="Passage sentences">
                        <button className="btn-secondary" disabled={sentenceIndex <= 0} onClick={() => changeSentence(sentenceIndex - 1)}>Previous sentence</button>
                        <p>Sentence {sentenceIndex + 1} of {sentences.length}</p>
                        <button className="btn-secondary" disabled={sentenceIndex >= sentences.length - 1} onClick={() => changeSentence(sentenceIndex + 1)}>Next sentence</button>
                      </nav>
                      {!audioEnabled && <p>Turn on Read Aloud in Settings to listen to this passage.</p>}
                      {audioUnavailable && <p role="status">A local voice is unavailable. Try replaying the sentence or keep reading the text.</p>}
                      {segments.length > 1 && <nav className="material-reader-controls" aria-label="Page passages">
                        <button className="btn-secondary" disabled={segmentIndex <= 0} onClick={() => changeSegment(segmentIndex - 1)}>Previous passage</button>
                        <button className="btn-secondary" disabled={segmentIndex >= segments.length - 1} onClick={() => changeSegment(segmentIndex + 1)}>Next passage</button>
                      </nav>}
                    </>
                  )}
                </section>
                {hasPreview && (
                  <section className="card material-original" id="material-original" aria-labelledby="material-original-title" hidden={!showPreview}>
                    <h2 id="material-original-title">Original page {pageNumber}</h2>
                    {showPreview && (preview?.page === previewKey
                      ? <img src={preview.url} alt={`Original PDF page ${pageNumber}`} />
                      : issue?.kind !== 'preview' && <p role="status">Loading original page…</p>)}
                  </section>
                )}
              </div>
            </>
          )}
          {position && <div className="material-reader-footer">
            <button className="btn-danger" disabled={busy} onClick={() => void removeMaterial()}>Remove PDF</button>
          </div>}
        </>
      )}
    </main>
  )
}
