import { describe, expect, it } from 'vitest'
import type { RemoteRepo, Repo } from '@mjolnir/core/browser'
import { launchRepos } from './launch'

const repo = (id: string): Repo => ({ id, name: id, path: `/${id}`, host: { kind: 'posix' } })
const remote = (name: string): RemoteRepo => ({ provider: 'azure-devops.azure-devops', host: 'dev.azure.com', owner: 'acme/Web', name })
const repos = [repo('api'), repo('site'), repo('site-wsl'), repo('scripts')]
const remotes = { api: remote('api'), site: remote('site'), 'site-wsl': remote('site'), scripts: null }
const site = { host: 'dev.azure.com', owner: 'ACME/web', name: 'Site' }
const ids = (result: ReturnType<typeof launchRepos>) => [result.options.map((option) => option.id), result.preferred?.id]

describe('launchRepos', () => {
  const all = repos.map((entry) => entry.id)

  it('lets a task start in any repo, preferring the linked one, then the requested one, then the active one', () => {
    expect(ids(launchRepos({ kind: 'task', branch: 'b', remote: site, repoId: 'api' }, repos, remotes, 'scripts'))).toEqual([all, 'site'])
    expect(ids(launchRepos({ kind: 'task', branch: 'b', repoId: 'site' }, repos, {}, 'scripts'))).toEqual([all, 'site'])
    expect(ids(launchRepos({ kind: 'task', branch: 'b', repoId: 'removed' }, repos, {}, 'scripts'))).toEqual([all, 'scripts'])
    expect(ids(launchRepos({ kind: 'task', branch: 'b' }, repos, {}, undefined))).toEqual([all, 'api'])
  })

  it('only reviews a pull request in clones of its repo, preferring the active clone', () => {
    expect(ids(launchRepos({ kind: 'review', number: 7, remote: site }, repos, remotes, 'site-wsl'))).toEqual([['site', 'site-wsl'], 'site-wsl'])
    expect(ids(launchRepos({ kind: 'review', number: 7, remote: { ...site, name: 'other' } }, repos, remotes, 'site'))).toEqual([[], undefined])
    expect(ids(launchRepos({ kind: 'review', number: 7, repoId: 'api' }, repos, {}, 'site'))).toEqual([['api'], 'api'])
  })
})
