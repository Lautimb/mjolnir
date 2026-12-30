import { useCallback, useRef, useState } from 'react'
import type { WorkspaceSession } from '@mjolnir/plugin-sdk'
import type { LaunchRequest } from './launch'

type Settle = (session: WorkspaceSession | null) => void

export function useLaunch() {
  const [request, setRequest] = useState<LaunchRequest | null>(null)
  const settle = useRef<Settle | null>(null)

  const ask = useCallback(
    (next: LaunchRequest) =>
      new Promise<WorkspaceSession | null>((resolve) => {
        if (settle.current) return resolve(null)
        settle.current = resolve
        setRequest(next)
      }),
    [],
  )

  const finish = useCallback<Settle>((session) => {
    settle.current?.(session)
    settle.current = null
    setRequest(null)
  }, [])

  return { request, ask, finish }
}
