import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Connector, DemoNote } from '../data/demo'
import { loadDirectory } from '../services/connectors'
import type { SourceState } from '../services/connectors'

export function useNotebook(connectors: Connector[]) {
  const [notes, setNotes] = useState<DemoNote[]>([])
  const [sources, setSources] = useState<Record<string, SourceState>>({})
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  useEffect(() => { window.addEventListener('circlenote:files-changed', refresh); return () => window.removeEventListener('circlenote:files-changed', refresh) }, [refresh])
  useEffect(() => {
    const controller = new AbortController()
    setNotes([])
    setSources(Object.fromEntries(connectors.map((connector) => [connector.id, { status: 'loading' }])))
    connectors.forEach(async (connector) => {
      try {
        const files = await loadDirectory(connector, controller.signal)
        if (controller.signal.aborted) return
        setNotes((previous) => [...previous.filter((note) => note.connectorId !== connector.id), ...files])
        setSources((previous) => ({ ...previous, [connector.id]: { status: 'ready' } }))
      } catch (error) {
        if (controller.signal.aborted) return
        setSources((previous) => ({ ...previous, [connector.id]: { status: 'error', message: error instanceof Error ? error.message : '目录读取失败。' } }))
      }
    })
    return () => controller.abort()
  }, [connectors, revision])
  const orderedNotes = useMemo(() => [...notes].sort((a, b) => {
    const sourceOrder = connectors.findIndex((item) => item.id === a.connectorId) - connectors.findIndex((item) => item.id === b.connectorId)
    return sourceOrder || (a.path ?? a.title).localeCompare(b.path ?? b.title, 'zh-CN', { numeric: true })
  }), [notes, connectors])
  return { notes: orderedNotes, sources, refresh }
}
