import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '../../hooks/useIPC'
import { useToast } from '../../contexts/ToastContext'
import type { MeasureBatchView, NightReportsView } from '@shared/types'

interface NightReportState {
  view: NightReportsView | null
  failed: boolean
  /** Lights measured and left while measuring; null when it is not. */
  measuring: { done: number; left: number } | null
  reload: () => void
  measure: (retry?: boolean) => Promise<void>
  stop: () => void
}

/** One night's report (the latest when none is named), and measuring its lights a batch at a time. */
export function useNightReport(night: string | null): NightReportState {
  const [view, setView] = useState<NightReportsView | null>(null)
  const [failed, setFailed] = useState(false)
  const [measuring, setMeasuring] = useState<{ done: number; left: number } | null>(null)
  const stopped = useRef(false)
  // Only the newest request may answer, so a slow report never shows under another night's name.
  const request = useRef(0)
  // Which opening of a night this is, so measuring one left behind never reports over the next.
  const opening = useRef(0)
  const { addToast } = useToast()

  const reload = useCallback((): void => {
    const mine = ++request.current
    invoke<NightReportsView>('night-report:get', night ? { night } : {})
      .then(v => {
        if (mine !== request.current) return
        setView(v)
        setFailed(false)
      })
      .catch(() => { if (mine === request.current) setFailed(true) })
  }, [night])

  useEffect(() => {
    stopped.current = true
    setView(null)
    setMeasuring(null)
    reload()
    // Stop measuring when the page closes or another night is opened.
    return () => {
      stopped.current = true
      request.current++
      opening.current++
    }
  }, [reload])

  const measure = async (retry = false): Promise<void> => {
    const report = view?.report
    if (!report || measuring) return
    stopped.current = false
    const mine = opening.current
    let done = 0
    let last: string | null = null
    setMeasuring({ done, left: retry ? report.unreadable : report.toMeasure })
    try {
      while (mine === opening.current && !stopped.current) {
        const batch: MeasureBatchView = await invoke<MeasureBatchView>('night-report:measure', { night: report.night, retry, retry_after: last })
        if (mine !== opening.current) return
        last = batch.last ?? last
        done += batch.measured + batch.failed
        setMeasuring({ done, left: batch.remaining })
        if (batch.remaining === 0 || batch.measured + batch.failed === 0) break
      }
    } catch {
      if (mine === opening.current) addToast('Measuring stopped before every light was read', 'error')
    } finally {
      if (mine === opening.current) {
        setMeasuring(null)
        reload()
      }
    }
  }

  return { view, failed, measuring, reload, measure, stop: () => { stopped.current = true } }
}
