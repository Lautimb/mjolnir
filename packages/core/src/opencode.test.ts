import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHostExec } from './node'
import { createOpencode, opencodeAgents } from './opencode'

describe('opencodeAgents', () => {
  it('offers only the agents a session can start with', () => {
    const agents = [{ id: 'build', mode: 'primary', hidden: false }, { id: 'both', mode: 'all' }, { id: 'title', mode: 'primary', hidden: true }, { id: 'explore', mode: 'subagent' }]
    expect(opencodeAgents(JSON.stringify(agents))).toEqual(['build', 'both'])
  })
})

describe.skipIf(process.platform === 'win32')('createOpencode', () => {
  let home: string
  const install = (script: string) => {
    const bin = path.join(home, '.opencode/bin')
    mkdirSync(bin, { recursive: true })
    writeFileSync(path.join(bin, 'opencode'), `#!/bin/sh\n${script}\n`)
    chmodSync(path.join(bin, 'opencode'), 0o755)
  }

  beforeEach(() => {
    home = realpathSync(mkdtempSync(path.join(tmpdir(), 'mjolnir-opencode-')))
    vi.stubEnv('HOME', home)
    vi.stubEnv('PATH', '/usr/bin:/bin')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(home, { recursive: true, force: true })
  })

  const opencode = () => createOpencode(createHostExec({ kind: 'posix' }), false)

  it('creates the session in the worktree with the agent, finding opencode outside of the PATH', async () => {
    install(`printf '%s\\n' "$@" > "$HOME/args"; echo '{"data":{"id":"ses_1aB"}}'`)
    expect(await opencode().createSession(home, 'my "agent" $HOME')).toBe('ses_1aB')
    const { readFileSync } = await import('node:fs')
    const args = readFileSync(path.join(home, 'args'), 'utf8').trim().split('\n')
    expect(args.slice(0, 3)).toEqual(['api', 'session.create', '--data'])
    expect(JSON.parse(args[3]!)).toEqual({ agent: 'my "agent" $HOME', location: { directory: home } })
  })

  it('rejects ids that could not be typed safely in a shell', async () => {
    install(`echo '{"data":{"id":"ses_1; rm -rf x"}}'`)
    await expect(opencode().createSession(home, 'build')).rejects.toThrow('did not return the session')
  })
})
