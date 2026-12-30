import type { Exec } from './git'

const FIND_AND_RUN = [
  'PATH="$HOME/.opencode/bin:$HOME/.local/bin:$PATH"',
  `command -v opencode >/dev/null 2>&1 || PATH="$("\${SHELL:-sh}" -ic 'printf "\\n%s" "$PATH"' </dev/null 2>/dev/null | tail -n 1):$PATH"`,
  'exec opencode "$@" </dev/null',
].join('\n')

export function opencodeAgents(output: string): string[] {
  const agents: unknown = JSON.parse(output)
  if (!Array.isArray(agents)) return []
  return (agents as { id?: unknown; mode?: unknown; hidden?: unknown }[]).flatMap(({ id, mode, hidden }) =>
    typeof id === 'string' && mode !== 'subagent' && !hidden ? [id] : [],
  )
}

export function createOpencode(exec: Exec, windows: boolean) {
  const run = (cwd: string, ...args: string[]) => (windows ? exec(cwd, 'opencode', args) : exec(cwd, 'sh', ['-c', FIND_AND_RUN, 'sh', ...args]))

  return {
    async agents(dir: string): Promise<string[]> {
      return opencodeAgents(await run(dir, 'debug', 'agents'))
    },

    /** The opencode TUI has no flag to pick the agent, but it opens sessions with the one they were created with. */
    async createSession(dir: string, agent: string): Promise<string> {
      const created = JSON.parse(await run(dir, 'api', 'session.create', '--data', JSON.stringify({ agent, location: { directory: dir } }))) as { data?: { id?: unknown } }
      const id = created.data?.id
      if (typeof id !== 'string' || !/^ses\w+$/.test(id)) throw new Error('opencode did not return the session it created')
      return id
    },
  }
}
