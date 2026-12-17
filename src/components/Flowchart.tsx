'use client'

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { useI18n } from '../i18n'
import { CopyButton } from './CopyButton'

const SAMPLE_CODE = `flowchart TD
    A[Paste Mermaid code] --> B{Valid syntax?}
    B -->|Yes| C[Render flowchart]
    B -->|No| D[Show error details]
    C --> E[Zoom / pan / fullscreen]
    E --> F[Copy share link]`

const MIN_ZOOM = 0.05
const MAX_ZOOM = 4

type MermaidApi = (typeof import('mermaid'))['default']

let mermaidPromise: Promise<MermaidApi> | null = null

function loadMermaid(): Promise<MermaidApi> {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid')
      .then((mod) => {
        const mermaid = mod.default
        mermaid.initialize({
          startOnLoad: false,
          theme: 'base',
          darkMode: true,
          securityLevel: 'strict',
          themeVariables: {
            darkMode: true,
            background: '#0d1017',
            primaryColor: '#1c2230',
            primaryTextColor: '#eef0f6',
            primaryBorderColor: '#f0b90b',
            lineColor: '#8b93a7',
            secondaryColor: '#1a202c',
            tertiaryColor: '#12161f',
            textColor: '#eef0f6',
            clusterBkg: 'rgba(255, 255, 255, 0.04)',
            clusterBorder: 'rgba(255, 255, 255, 0.16)',
            edgeLabelBackground: '#101219',
            fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif',
          },
        })
        return mermaid
      })
      .catch((error) => {
        mermaidPromise = null
        throw error
      })
  }
  return mermaidPromise
}

type Diagram = {
  svg: string
  width: number
  height: number
}

type RenderResult =
  | { kind: 'ok'; diagram: Diagram }
  | { kind: 'error'; message: string }
  | null

type ViewState = {
  zoom: number
  x: number
  y: number
}

function clampZoom(value: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))
}

function formatError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return message.trim()
}

function FlowViewer({
  diagram,
  error,
  loading,
}: {
  diagram: Diagram | null
  error: string | null
  loading: boolean
}) {
  const { t } = useI18n()
  const stageRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<ViewState>({ zoom: 1, x: 0, y: 0 })
  const viewRef = useRef(view)
  const fitModeRef = useRef(true)
  const dragRef = useRef<{
    id: number
    x: number
    y: number
  } | null>(null)
  const [pseudoFullscreen, setPseudoFullscreen] = useState(false)
  const [nativeFullscreen, setNativeFullscreen] = useState(false)
  const isFullscreen = pseudoFullscreen || nativeFullscreen

  const applyView = useCallback((next: ViewState) => {
    viewRef.current = next
    setView(next)
  }, [])

  const fitView = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport || !diagram) return
    const width = viewport.clientWidth
    const height = viewport.clientHeight
    if (width <= 0 || height <= 0) return
    const padding = Math.min(56, Math.max(16, Math.min(width, height) * 0.08))
    const zoom = clampZoom(
      Math.min(
        (width - padding * 2) / diagram.width,
        (height - padding * 2) / diagram.height,
        1,
      ),
    )
    fitModeRef.current = true
    applyView({ zoom, x: 0, y: 0 })
  }, [applyView, diagram])

  const zoomAt = useCallback(
    (pointX: number, pointY: number, factor: number) => {
      const viewport = viewportRef.current
      if (!viewport) return
      const current = viewRef.current
      const nextZoom = clampZoom(current.zoom * factor)
      if (nextZoom === current.zoom) return
      const centerX = viewport.clientWidth / 2
      const centerY = viewport.clientHeight / 2
      const sceneX = (pointX - centerX - current.x) / current.zoom
      const sceneY = (pointY - centerY - current.y) / current.zoom
      fitModeRef.current = false
      applyView({
        zoom: nextZoom,
        x: pointX - centerX - sceneX * nextZoom,
        y: pointY - centerY - sceneY * nextZoom,
      })
    },
    [applyView],
  )

  const zoomFromCenter = useCallback(
    (factor: number) => {
      const viewport = viewportRef.current
      if (!viewport) return
      zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, factor)
    },
    [zoomAt],
  )

  // Fit the diagram whenever it changes or the viewer size changes.
  useEffect(() => {
    if (!diagram) return
    const frame = window.requestAnimationFrame(fitView)
    return () => window.cancelAnimationFrame(frame)
  }, [diagram, fitView, isFullscreen])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const observer = new ResizeObserver(() => {
      if (fitModeRef.current) fitView()
    })
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [fitView])

  // Wheel zoom needs a non-passive listener so the page does not scroll.
  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const onWheel = (event: WheelEvent) => {
      if (!diagram) return
      event.preventDefault()
      const rect = viewport.getBoundingClientRect()
      const delta =
        event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
      const factor = Math.min(2, Math.max(0.5, Math.exp(-delta * 0.0015)))
      zoomAt(event.clientX - rect.left, event.clientY - rect.top, factor)
    }
    viewport.addEventListener('wheel', onWheel, { passive: false })
    return () => viewport.removeEventListener('wheel', onWheel)
  }, [diagram, zoomAt])

  useEffect(() => {
    const onChange = () => {
      setNativeFullscreen(document.fullscreenElement === stageRef.current)
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  useEffect(() => {
    if (!pseudoFullscreen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPseudoFullscreen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [pseudoFullscreen])

  const toggleFullscreen = useCallback(async () => {
    if (isFullscreen) {
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => undefined)
      }
      setPseudoFullscreen(false)
      setNativeFullscreen(false)
      return
    }
    const stage = stageRef.current
    if (stage?.requestFullscreen) {
      try {
        await stage.requestFullscreen()
        setNativeFullscreen(true)
        return
      } catch {
        // Fall back to a fixed overlay when the Fullscreen API is blocked.
      }
    }
    setPseudoFullscreen(true)
  }, [isFullscreen])

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!diagram) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const target = event.target as Element | null
    if (target?.closest('a, button')) return
    dragRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.id !== event.pointerId) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    if (dx === 0 && dy === 0) return
    drag.x = event.clientX
    drag.y = event.clientY
    fitModeRef.current = false
    const current = viewRef.current
    applyView({ zoom: current.zoom, x: current.x + dx, y: current.y + dy })
  }

  function endDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (dragRef.current?.id !== event.pointerId) return
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const status = loading
    ? t('flow.statusRendering')
    : error
      ? t('flow.statusError')
      : diagram
        ? t('flow.statusReady')
        : t('flow.statusEmpty')

  return (
    <div
      className={`flow-viewer${isFullscreen ? ' is-fullscreen' : ''}`}
      ref={stageRef}
    >
      <div className="flow-viewer-bar">
        <span
          className={`flow-status flow-status-${
            loading ? 'loading' : error ? 'error' : diagram ? 'ready' : 'empty'
          }`}
          aria-live="polite"
        >
          {loading && <span className="spinner" aria-hidden="true" />}
          {status}
        </span>

        <div className="flow-controls">
          <button
            className="flow-ctrl"
            type="button"
            onClick={() => zoomFromCenter(1 / 1.2)}
            disabled={!diagram}
            aria-label={t('flow.zoomOut')}
            title={t('flow.zoomOut')}
          >
            −
          </button>
          <span className="flow-zoom-label" aria-label={t('flow.zoomLevel')}>
            {Math.round(view.zoom * 100)}%
          </span>
          <button
            className="flow-ctrl"
            type="button"
            onClick={() => zoomFromCenter(1.2)}
            disabled={!diagram}
            aria-label={t('flow.zoomIn')}
            title={t('flow.zoomIn')}
          >
            +
          </button>
          <button
            className="flow-ctrl flow-ctrl-text"
            type="button"
            onClick={fitView}
            disabled={!diagram}
          >
            {t('flow.fit')}
          </button>
          <button
            className="flow-ctrl flow-ctrl-text"
            type="button"
            onClick={() => void toggleFullscreen()}
            disabled={!diagram}
          >
            {isFullscreen ? t('flow.exitFullscreen') : t('flow.fullscreen')}
          </button>
        </div>
      </div>

      <div
        className="flow-viewport"
        ref={viewportRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
      >
        {loading && !diagram ? (
          <div className="flow-state">
            <span className="spinner" aria-hidden="true" />
            <strong>{t('flow.rendering')}</strong>
          </div>
        ) : error ? (
          <div className="flow-error" role="alert">
            <strong>{t('flow.errorTitle')}</strong>
            <pre>{error}</pre>
          </div>
        ) : diagram ? (
          <div
            className="flow-scene"
            style={{
              width: diagram.width,
              height: diagram.height,
              transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
            }}
            dangerouslySetInnerHTML={{ __html: diagram.svg }}
          />
        ) : (
          <div className="flow-state">
            <strong>{t('flow.emptyTitle')}</strong>
            <p>{t('flow.emptyBody')}</p>
          </div>
        )}
      </div>
    </div>
  )
}

function buildShareUrl(code: string) {
  const url = new URL(window.location.href)
  if (code.trim()) {
    url.searchParams.set('code', code)
  } else {
    url.searchParams.delete('code')
  }
  return url.toString()
}

export function Flowchart() {
  const { t } = useI18n()
  const [code, setCode] = useState('')
  const [ready, setReady] = useState(false)
  const [result, setResult] = useState<RenderResult>(null)
  const [rendering, setRendering] = useState(false)
  const renderSeq = useRef(0)

  // Read shared code after hydration so the page stays fully prerendered.
  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      const shared = new URLSearchParams(window.location.search).get('code')
      if (shared !== null) setCode(shared)
      setReady(true)
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [])

  // Keep the URL shareable while editing. Replace the current history entry so
  // typing does not flood the back button.
  useEffect(() => {
    if (!ready) return
    const timer = window.setTimeout(() => {
      try {
        const url = new URL(window.location.href)
        if (code.trim()) {
          url.searchParams.set('code', code)
        } else {
          url.searchParams.delete('code')
        }
        window.history.replaceState(
          null,
          '',
          `${url.pathname}${url.search}${url.hash}`,
        )
      } catch {
        // Ignore URL length limits; the share button still builds the link.
      }
    }, 350)
    return () => window.clearTimeout(timer)
  }, [code, ready])

  useEffect(() => {
    if (!ready) return
    let cancelled = false
    const source = code.trim()
    const seq = ++renderSeq.current

    if (!source) {
      // oxlint-disable-next-line react/set-state-in-effect -- clear the preview for empty input
      setResult(null)
      setRendering(false)
      return
    }

    setRendering(true)
    const timer = window.setTimeout(async () => {
      try {
        const mermaid = await loadMermaid()
        const rendered = await mermaid.render(`flowchart-${seq}`, source)
        if (cancelled) return
        setResult({
          kind: 'ok',
          diagram: {
            svg: rendered.svg,
            width: Math.max(1, rendered.width),
            height: Math.max(1, rendered.height),
          },
        })
      } catch (error) {
        if (cancelled) return
        setResult({ kind: 'error', message: formatError(error) })
      } finally {
        if (!cancelled) setRendering(false)
      }
    }, 350)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [code, ready])

  const diagram = result?.kind === 'ok' ? result.diagram : null
  const error =
    result?.kind === 'error'
      ? result.message || t('flow.errorUnknown')
      : null
  const lineCount = code ? code.split('\n').length : 0

  return (
    <section className="panel flow-panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">{t('flow.eyebrow')}</p>
          <h2>{t('flow.title')}</h2>
        </div>
        <span className="network-chip">LOCAL</span>
      </div>

      <p className="flow-copy">{t('flow.copy')}</p>

      <div className="flow-layout">
        <div className="flow-editor">
          <div className="flow-editor-head">
            <span>{t('flow.editorLabel')}</span>
            <span className="flow-line-count">
              {t('flow.lines', { count: lineCount })}
            </span>
          </div>
          <textarea
            className="flow-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder={t('flow.codePlaceholder')}
            aria-label={t('flow.editorLabel')}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            wrap="off"
          />
          <div className="flow-editor-actions">
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              onClick={() => setCode(SAMPLE_CODE)}
            >
              {t('flow.sample')}
            </button>
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              onClick={() => setCode('')}
              disabled={!code}
            >
              {t('flow.clear')}
            </button>
          </div>
        </div>

        <FlowViewer diagram={diagram} error={error} loading={rendering} />
      </div>

      <div className="flow-toolbar">
        <div className="flow-toolbar-actions">
          <CopyButton
            value={() => buildShareUrl(code)}
            label={t('flow.share')}
            className="btn btn-primary btn-sm copy-btn"
            disabled={!code}
          />
          <CopyButton
            value={code}
            label={t('flow.copyCode')}
            disabled={!code}
          />
        </div>
      </div>

      <p className="flow-privacy">{t('flow.privacy')}</p>
    </section>
  )
}
