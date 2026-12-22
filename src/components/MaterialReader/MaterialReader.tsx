import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { MaterialSessionSource } from '../../../shared/contracts'
import type { MaterialErrorCode, MaterialPage, MaterialSegment, MaterialStatusResponse } from '../../../shared/materials'
import { MaterialRequestError, materialApi } from '../../lib/material-api'
import { BrandLogo } from '../Brand/BrandLogo'
import { MaterialMarkdown } from './MaterialMarkdown'
import {
  clearReaderPosition, loadReaderPosition, saveReaderPosition,
  splitMaterialSpeech, splitSentences, type ReaderPosition,
} from '../../lib/material-reader'
import type { PlaybackOutcome, PlaybackState } from '../../lib/tts-playback'
import './material-reader.css'

interface Props {
  onBack: () => void
  playback: PlaybackState | null
  playSentence: (
    sentence: { id: string; text: string; lang: string },
    onFinish: (outcome: PlaybackOutcome) => void,
  ) => void
  pauseReading: () => void
  audioEnabled: boolean
  layoutModelEnabled?: boolean
  initialPosition?: ReaderPosition
  readOnly?: boolean
  returnToChat?: boolean
  onStartGuide?: (selection: { source: MaterialSessionSource; ocrReviewed?: true }) => void
}

type SelectedFile = { file: File; requestId: string; fromCamera?: true }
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
    if (error.status === 413) return 'This file is too large. Choose a smaller file and try again.'
    if (error.status === 400) return 'We could not open this file. Choose a PDF, JPG, or PNG and try again.'
    if (error.status === 404) return 'File uploads are not available right now.'
    return error.message
  }
  return 'Your file could not be uploaded. Check your connection and try again.'
}

function processingMessage(code?: MaterialErrorCode) {
  switch (code) {
    case 'PDF_PASSWORD_REQUIRED': return 'This PDF is locked. Upload an unlocked copy.'
    case 'PDF_PAGE_LIMIT': return 'This PDF has more than 10 pages. Upload a copy with just the pages you need.'
    case 'PDF_PREVIEW_LIMIT':
    case 'PDF_TIMEOUT': return 'This PDF was too complex to process. Try uploading fewer pages.'
    case 'IMAGE_TOO_LARGE': return 'This image is too large to open. Crop or resize it and try again.'
    case 'IMAGE_INVALID': return 'We could not open this image. Upload another JPG or PNG.'
    case 'OCR_UNAVAILABLE': return 'Text recognition is unavailable right now. Try a PDF with selectable text.'
    case 'OCR_FAILED': return 'We could not read the text in this file. Try a clearer photo or scan.'
    default: return 'We could not read this file. Choose another PDF, JPG, or PNG and try again.'
  }
}

function noTextMessage(issue: MaterialPage['ocrIssue']) {
  switch (issue) {
    case 'OCR_UNAVAILABLE': return 'Text recognition is unavailable right now. You can still view the original.'
    case 'OCR_FAILED': return 'Text recognition could not finish. Open the original or upload a clearer copy.'
    default: return 'We could not find readable text. Open the original or upload a clearer copy.'
  }
}

function selectedPassageBounds(segment?: MaterialSegment) {
  if (segment?.sourceMethod !== 'ocr' || !segment.boxes?.length) return
  const left = Math.min(...segment.boxes.map(box => box.x))
  const top = Math.min(...segment.boxes.map(box => box.y))
  const right = Math.min(1, Math.max(...segment.boxes.map(box => box.x + box.width)))
  const bottom = Math.min(1, Math.max(...segment.boxes.map(box => box.y + box.height)))
  return {
    left: `${left * 100}%`,
    top: `${top * 100}%`,
    width: `${(right - left) * 100}%`,
    height: `${(bottom - top) * 100}%`,
  }
}

function queued(material: MaterialStatusResponse) {
  return material.status === 'queued' || material.status === 'processing'
}

export function MaterialReader({
  onBack, playback, playSentence, pauseReading, audioEnabled, layoutModelEnabled, initialPosition, readOnly, returnToChat, onStartGuide,
}: Props) {
  const [position, setPosition] = useState(() => initialPosition ?? restorePosition())
  const [material, setMaterial] = useState<MaterialStatusResponse | null>(null)
  const [page, setPage] = useState<MaterialPage | null>(null)
  const [selectedFile, setSelectedFile] = useState<SelectedFile | null>(null)
  const [showUpload, setShowUpload] = useState(false)
  const [showPreview, setShowPreview] = useState(Boolean(initialPosition || returnToChat))
  const [reviewedPassage, setReviewedPassage] = useState<string | null>(null)
  const [loadedOriginal, setLoadedOriginal] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ page: string; url: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [issue, setIssue] = useState<RequestIssue | null>(null)
  const [retry, setRetry] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const uploadHeading = useRef<HTMLHeadingElement>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  const cameraPicker = useRef<HTMLInputElement>(null)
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
  const publishedPageCount = activeMaterial?.pages.length ?? 0
  const pageCount = activeMaterial?.pageCount ?? publishedPageCount
  const processing = activeMaterial !== null && queued(activeMaterial)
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
          setNotice('That file is no longer available. Upload a file to keep reading.')
          return
        }
        setIssue({ kind: 'status', message: 'Could not check your file. Check your connection and try again.' })
      }
    }

    void refreshStatus()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [materialId, moveTo, retry, stopReading])

  useEffect(() => {
    if (position && !processing && publishedPageCount && pageNumber > publishedPageCount) {
      moveTo({ materialId: position.materialId, revision, pageNumber: publishedPageCount })
    }
  }, [moveTo, pageNumber, position, processing, publishedPageCount, revision])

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
        if (!controller.signal.aborted) setIssue({ kind: 'preview', message: 'Could not load the original. Try again.' })
      },
    )
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [materialId, showPreview, hasPreview, pageNumber, previewKey, revision, retry])

  useEffect(() => { heading.current?.focus() }, [])
  useEffect(() => { if (showUpload) uploadHeading.current?.focus() }, [showUpload])
  useEffect(() => { if (initialPosition) writePosition(initialPosition) }, [initialPosition])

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
  const isImage = activeMaterial?.kind === 'jpeg' || activeMaterial?.kind === 'png'
  const originalTitle = isImage ? 'Original image' : `Original page ${pageNumber}`
  const outline = useMemo(() => selectedPassageBounds(segment), [segment])
  const weakPassage = segment?.quality === 'needs_review'

  function changePage(pageNumber: number) {
    if (!position || pageNumber < 1 || pageNumber > publishedPageCount) return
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
    const language = segment.lang

    function play(index: number, parts = splitMaterialSpeech(sentences[index], language), chunk = 0) {
      if (run !== readingRun.current) return
      const part = parts[chunk]
      if (!part) {
        setReading(false)
        return
      }
      if (chunk === 0) moveTo({ ...startingPosition, sentenceIndex: index })
      playSentence({ id: sentenceId(index), ...part }, (outcome) => {
        if (run !== readingRun.current) return
        if (outcome !== 'ended') return setReading(false)
        if (parts[chunk + 1]) play(index, parts, chunk + 1)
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
      setNotice('File removed.')
      setMaterial(null)
      setPage(null)
      setShowPreview(false)
      setPreview(null)
      heading.current?.focus()
    } catch {
      if (!controller.signal.aborted) setIssue({ kind: 'remove', message: 'Could not remove this file. Try again.' })
    } finally {
      if (request.current === controller) {
        request.current = null
        setBusy(false)
      }
    }
  }

  const showingUpload = !readOnly && (!position || showUpload)
  const activeSpeech = playback?.target.kind === 'material' && playback.target.id === sentenceId(sentenceIndex)
  const playingSentence = activeSpeech && playback.phase === 'playing'
  const audioUnavailable = activeSpeech && playback.phase === 'unavailable'
  const canRead = Boolean(segment?.quality === 'ready' && sentences.length && audioEnabled)
  const requiresReview = segment?.sourceMethod === 'ocr'
  const reviewKey = `${previewKey}:${segment?.segmentId}`
  const hasReviewed = reviewedPassage === reviewKey
  const originalVisible = showPreview && preview?.page === previewKey && loadedOriginal === preview.url
  const canGuide = Boolean(!readOnly && onStartGuide && segment?.quality === 'ready'
    && segment.sourceMethod !== 'fixture' && segment.text.trim())

  const originalToggle = hasPreview && (
    <button
      className="btn-secondary material-preview-toggle"
      aria-expanded={showPreview}
      aria-controls="material-original"
      onClick={() => {
        if (issue?.kind === 'preview') setIssue(null)
        setPreview(null)
        setShowPreview(!showPreview)
      }}
    >
      {`${showPreview ? 'Hide' : 'Show'} original ${isImage ? 'image' : 'page'}`}
    </button>
  )

  function startGuide() {
    if (!position || !canGuide || !segment || (requiresReview && !hasReviewed)) return
    stopReading()
    onStartGuide?.({
      source: { kind: 'material', materialId: position.materialId, revision, pageNumber, segmentIds: [segment.segmentId] },
      ...(requiresReview ? { ocrReviewed: true as const } : {}),
    })
  }

  return (
    <main className={`screen material-reader${showingUpload ? ' material-reader-uploading' : ''}${!showingUpload && showPreview && hasPreview ? ' material-reader-comparing' : ''}`}>
      <header className="material-reader-header">
        <BrandLogo />
        <button className="material-reader-back" onClick={onBack}>{returnToChat ? 'Back to chat' : 'Back to home'}</button>
      </header>

      <div className="material-reader-heading">
        <div>
          <h1 ref={heading} tabIndex={-1}>Material reader</h1>
          {!showingUpload && <p className="material-reader-subtitle">Read at your own pace, one passage at a time.</p>}
        </div>
        {position && !showingUpload && !readOnly && (
          <button className="btn-secondary" disabled={busy} onClick={() => {
            stopReading()
            setIssue(null)
            setNotice(null)
            setShowUpload(true)
          }}>Upload another file</button>
        )}
      </div>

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

      {showingUpload ? (
        <div className="material-upload-layout">
          <section className="card material-upload" aria-labelledby="material-upload-title">
            <h2 id="material-upload-title" ref={uploadHeading} tabIndex={-1}>Add your schoolwork</h2>
            <p>Choose a document or a photo to begin.</p>
            <form className="form-stack" onSubmit={(event) => void upload(event)}>
              <label className={`material-file-label${selectedFile ? ' material-file-selected' : ''}`} htmlFor="material-file" aria-disabled={busy}>
                <span className="material-file-symbol" aria-hidden="true"><span /></span>
                <span className="material-file-title">{selectedFile ? 'File selected' : 'Choose a file'}</span>
                <span className="material-file-description" id="material-file-description">
                  {selectedFile?.file.name ?? 'PDF, JPG or PNG'}
                </span>
                <span className="material-file-choose" id="material-file-choose">{selectedFile ? 'Change file' : 'Browse files'}</span>
                <input
                  id="material-file"
                  ref={filePicker}
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
                  aria-labelledby="material-file-choose"
                  aria-describedby="material-file-description"
                  disabled={busy}
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0]
                    setSelectedFile(file ? { file, requestId: crypto.randomUUID() } : null)
                    setIssue(null)
                  }}
                />
              </label>
              <div className="material-upload-controls">
                <input
                  id="material-camera"
                  ref={cameraPicker}
                  type="file"
                  accept="image/jpeg,image/png"
                  capture="environment"
                  hidden
                  disabled={busy}
                  onChange={(event) => {
                    const input = event.currentTarget
                    const file = input.files?.[0]
                    input.value = ''
                    if (!file) return
                    if (filePicker.current) filePicker.current.value = ''
                    setSelectedFile({ file, requestId: crypto.randomUUID(), fromCamera: true })
                    setIssue(null)
                  }}
                />
                <button className="btn-secondary" type="button" disabled={busy} onClick={() => cameraPicker.current?.click()}>
                  Take a photo
                </button>
                <button className="btn-primary" type="submit" disabled={!selectedFile || busy}>{busy ? 'Uploading…' : 'Upload file'}</button>
                {busy && <button className="btn-secondary" type="button" onClick={() => request.current?.abort()}>Cancel upload</button>}
                {position && !busy && (
                  <button className="btn-secondary" type="button" onClick={() => {
                    setShowUpload(false)
                    setSelectedFile(null)
                    setIssue(null)
                    heading.current?.focus()
                  }}>Return to reading</button>
                )}
              </div>
              <p className="material-upload-hint">PDFs can contain up to 10 pages.</p>
              {layoutModelEnabled && <p className="material-upload-hint">
                Formatting may send extracted text to an external AI provider. Files and images stay on the server.
              </p>}
              {selectedFile?.fromCamera && <p role="status">Photo selected. Choose Upload file to continue.</p>}
              {busy && <p role="status">Uploading your file…</p>}
            </form>
          </section>
          <section className="material-upload-intro" aria-labelledby="material-intro-title">
            <h2 id="material-intro-title">Make reading<br className="material-wide-break" /> feel easier.</h2>
            <p>Bring your own schoolwork and read it at a pace that feels right for you.</p>
            <ul className="material-benefits" role="list">
              <li><span className="material-benefit-icon material-benefit-read" aria-hidden="true" />Read shorter passages</li>
              <li><span className="material-benefit-icon material-benefit-listen" aria-hidden="true" />Listen sentence by sentence</li>
              <li><span className="material-benefit-icon material-benefit-guide" aria-hidden="true" />Get guided reading support</li>
            </ul>
          </section>
        </div>
      ) : (
        <>
          {(!activeMaterial || processing) && !issue && (
            <p className="material-reader-notice" role="status">
              {!activeMaterial ? 'Opening your file…'
                : publishedPageCount > 0 ? 'More pages are still being prepared. You can read the available pages now.'
                  : pageCount > 1 ? `Preparing the first of ${pageCount} pages…`
                    : 'Preparing text and the original preview…'}
            </p>
          )}
          {activeMaterial?.status === 'failed' && (
            <p className="material-reader-notice" role="status">
              {publishedPageCount > 0 ? 'Processing stopped. You can still open the pages that were prepared.'
                : processingMessage(activeMaterial.errorCode)}
            </p>
          )}

          {publishedPageCount > 0 && (
            <>
              {(pageCount > 1 || (hasPreview && !weakPassage)) && <div className="material-page-bar">
                {pageCount > 1 && <nav className="material-reader-controls" aria-label="PDF pages">
                  <button className="btn-secondary" disabled={pageNumber <= 1} onClick={() => changePage(Math.min(pageNumber - 1, publishedPageCount))}>Previous page</button>
                  <p aria-live="polite">Page {pageNumber} of {pageCount}</p>
                  <button className="btn-secondary" disabled={pageNumber >= publishedPageCount} onClick={() => changePage(pageNumber + 1)}>Next page</button>
                </nav>}
                {!weakPassage && originalToggle}
              </div>}

              <div className={`material-reader-pages${showPreview && hasPreview ? ' material-reader-with-original' : ''}`}>
                <section className="card material-passage" aria-labelledby="material-passage-title">
                  <h2 id="material-passage-title">
                    {segments.length ? `Passage ${segmentIndex + 1} of ${segments.length}` : 'Page text'}
                  </h2>
                  {!pageReady && processing && <p role="status">This page is still being prepared.</p>}
                  {pageReady && !activePage && issue?.kind !== 'page' && <p role="status">Opening page text…</p>}
                  {activePage && !segments.length && <p role="status">{noTextMessage(activePage.ocrIssue)}</p>}
                  {segment && (
                    <>
                      {weakPassage && <div className="material-review-message">
                        <p role="status">
                          {segment.sourceMethod === 'ocr'
                            ? 'Some words are unclear. Check the original or upload a clearer copy. Read aloud is paused.'
                            : 'Check the reading order against the original. Read aloud is paused.'}
                        </p>
                        {originalToggle}
                      </div>}
                      {segment.markdown?.trim() ? <MaterialMarkdown
                        markdown={segment.markdown}
                        lang={segment.lang}
                        sentences={sentences}
                        sentenceIndex={sentenceIndex}
                        playing={playingSentence}
                      /> : <p className="material-passage-text" lang={segment.lang}>
                        {sentences.map((sentence, index) => (
                          <span key={index} className={index === sentenceIndex ? (playingSentence ? 'material-sentence-playing' : 'material-sentence-current') : undefined}>
                            {sentence}{index < sentences.length - 1 ? ' ' : ''}
                          </span>
                        ))}
                      </p>}
                      <div className="material-audio">
                        <div className="material-reader-controls">
                          {reading
                            ? <button className="btn-primary" onClick={stopReading}>Pause reading</button>
                            : <button className="btn-primary" onClick={() => speak(true)} disabled={!canRead}>
                              {sentenceIndex > 0 ? 'Read from here' : 'Read passage'}
                            </button>}
                          <button className="btn-secondary" onClick={() => speak(false)} disabled={!canRead}>Replay sentence</button>
                        </div>
                        {sentences.length > 1 && <nav className="material-reader-controls material-sentence-bar" aria-label="Passage sentences">
                          <button className="material-reader-quiet" aria-label="Previous sentence" disabled={sentenceIndex <= 0} onClick={() => changeSentence(sentenceIndex - 1)}>Previous</button>
                          <p>Sentence {sentenceIndex + 1} of {sentences.length}</p>
                          <button className="material-reader-quiet" aria-label="Next sentence" disabled={sentenceIndex >= sentences.length - 1} onClick={() => changeSentence(sentenceIndex + 1)}>Next</button>
                        </nav>}
                      </div>
                      {!audioEnabled && <p>Turn on Read Aloud in Settings to listen to this passage.</p>}
                      {audioUnavailable && <p role="status">This part could not play. Check for a matching voice in your device’s speech settings, then replay.</p>}
                      {canGuide && <div className="material-guide-actions">
                        {requiresReview && <label className="material-guide-review">
                          <input
                            type="checkbox"
                            checked={hasReviewed}
                            disabled={!hasReviewed && !originalVisible}
                            onChange={event => setReviewedPassage(event.target.checked ? reviewKey : null)}
                          />
                          <span>I checked this passage against the original.</span>
                        </label>}
                        {requiresReview && !hasReviewed && !originalVisible && (
                          <p>Open the original to check this passage before guided reading.</p>
                        )}
                        <button className="btn-primary" disabled={requiresReview && !hasReviewed} onClick={startGuide}>Start guided reading</button>
                      </div>}
                      {segments.length > 1 && <nav className="material-reader-controls material-passage-nav" aria-label="Page passages">
                        <button className="material-reader-quiet" disabled={segmentIndex <= 0} onClick={() => changeSegment(segmentIndex - 1)}>Previous passage</button>
                        <button className="material-reader-quiet" disabled={segmentIndex >= segments.length - 1} onClick={() => changeSegment(segmentIndex + 1)}>Next passage</button>
                      </nav>}
                    </>
                  )}
                </section>
                {hasPreview && (
                  <section className="card material-original" id="material-original" aria-labelledby="material-original-title" hidden={!showPreview}>
                    <h2 id="material-original-title">{originalTitle}</h2>
                    {showPreview && (preview?.page === previewKey
                      ? <div className="material-original-frame">
                        <img
                          src={preview.url}
                          alt={isImage ? 'Original image' : `Original PDF page ${pageNumber}`}
                          onLoad={() => setLoadedOriginal(preview.url)}
                        />
                        {outline && <div className="material-original-outline" aria-hidden="true" style={outline} />}
                      </div>
                      : issue?.kind !== 'preview' && <p role="status">Loading original…</p>)}
                  </section>
                )}
              </div>
            </>
          )}
          {position && !readOnly && <div className="material-reader-footer">
            <button className="btn-danger" disabled={busy} onClick={() => void removeMaterial()}>Remove file</button>
          </div>}
        </>
      )}
    </main>
  )
}
