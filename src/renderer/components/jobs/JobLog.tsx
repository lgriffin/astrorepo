import React, { useEffect, useState } from 'react'
import { invoke } from '../../hooks/useIPC'
import { useToast } from '../../contexts/ToastContext'
import { LinkButton } from '../common/Card'

/** The end of a job's log (specs/016-job-runner), read again every few seconds while it runs, with a button to copy it. */
export function JobLog({ jobId, live }: { jobId: string; live: boolean }): React.ReactElement {
  const { addToast } = useToast()
  const [log, setLog] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let current = true
    const read = (): void => {
      invoke<{ text: string }>('jobs:log', { job_id: jobId })
        .then(r => {
          if (!current) return
          setLog(r.text)
          setFailed(false)
        })
        .catch(() => current && setFailed(true))
    }
    read()
    const timer = live ? setInterval(read, 3000) : null
    return () => {
      current = false
      if (timer) clearInterval(timer)
    }
  }, [jobId, live])

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(log ?? '')
      addToast('Log copied', 'success')
    } catch {
      addToast('The log could not be copied. Select the text and copy it instead.', 'error')
    }
  }

  return (
    <div className="mt-1">
      {/* Focusable, so a long log scrolls from the keyboard. */}
      <pre tabIndex={0} aria-label="Job log" className="max-h-80 overflow-auto bg-astro-bg border border-astro-border rounded p-2 text-xs text-astro-text whitespace-pre-wrap">
        {log || (failed ? 'The log could not be read.' : log === null ? 'Reading the log…' : 'No output yet.')}
      </pre>
      {log && <LinkButton onClick={() => void copy()}>Copy log</LinkButton>}
    </div>
  )
}
