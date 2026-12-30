import { useEffect, useState } from 'react'

export function useOpencodeAgents(repoId: string, enabled: boolean): string[] | null {
  const [loaded, setLoaded] = useState<{ repoId: string; agents: string[] } | null>(null)
  const agents = loaded?.repoId === repoId ? loaded.agents : null
  const missing = enabled && agents === null

  useEffect(() => {
    if (!missing) return
    let cancelled = false
    const finish = (found: string[]) => !cancelled && setLoaded({ repoId, agents: found })
    window.mjolnir.repos.opencodeAgents(repoId).then(finish, () => finish([]))
    return () => {
      cancelled = true
    }
  }, [repoId, missing])

  return agents
}
