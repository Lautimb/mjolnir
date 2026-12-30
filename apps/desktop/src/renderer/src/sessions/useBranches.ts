import { useCallback, useEffect, useRef, useState } from 'react'
import type { BranchList } from '@mjolnir/core/browser'

const FETCH_WAIT_MS = 15_000

export function useBranches(repoId: string, { fetchOnOpen = false } = {}) {
  const [branches, setBranches] = useState<BranchList | null>(null)
  const [fetching, setFetching] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const pending = useRef<Promise<void>>(Promise.resolve())

  const fetch = useCallback(() => {
    setFetching(true)
    const run = window.mjolnir.repos.fetch(repoId).then(setBranches).finally(() => setFetching(false))
    pending.current = run.catch(() => {})
    return run
  }, [repoId])

  useEffect(() => {
    window.mjolnir.repos.branches(repoId).then((list) => setBranches((current) => current ?? list), setError)
    if (fetchOnOpen) fetch().catch(() => {})
  }, [repoId, fetchOnOpen, fetch])

  const refresh = useCallback(() => {
    setError(null)
    fetch().catch(setError)
  }, [fetch])

  const settled = useCallback(() => Promise.race([pending.current, new Promise<void>((resolve) => setTimeout(resolve, FETCH_WAIT_MS))]), [])

  return { branches, fetching, error, refresh, settled }
}
