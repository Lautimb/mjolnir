import type { RemoteRepo, Repo } from '@mjolnir/core/browser'
import type { NewSessionRequest, RepoRemote, ReviewRequest } from '@mjolnir/plugin-sdk'
import type { Agent } from '../terminals/model'

export type TaskRequest = { kind: 'task' } & NewSessionRequest

export type PullReviewRequest = { kind: 'review'; repoId?: string } & Omit<ReviewRequest, 'remote'> & Partial<Pick<ReviewRequest, 'remote'>>

export type LaunchRequest = TaskRequest | PullReviewRequest

export type LaunchTarget = { kind: 'branch'; branch: string; base: string } | { kind: 'review'; number: number }

export interface AgentPrompt {
  agent: Agent
  prompt: string
  opencodeAgent?: string
}

export interface LaunchStart {
  repo: Repo
  target: LaunchTarget
  agentPrompt?: AgentPrompt
}

export type RepoRemotes = Record<string, RemoteRepo | null>

export function sameRemote(a: RepoRemote, b: RepoRemote): boolean {
  return (['host', 'owner', 'name'] as const).every((key) => a[key].toLowerCase() === b[key].toLowerCase())
}

export function launchRepos(
  request: LaunchRequest,
  repos: Repo[],
  remotes: RepoRemotes,
  activeRepoId: string | undefined,
): { options: Repo[]; preferred: Repo | null } {
  const { remote, repoId } = request
  const matches = repos.filter((repo) => remote && remotes[repo.id] && sameRemote(remotes[repo.id]!, remote))
  const reviewable = repoId ? repos.filter((repo) => repo.id === repoId) : matches
  const options = request.kind === 'review' ? reviewable : repos
  const byId = (list: Repo[], id: string | undefined) => list.find((repo) => repo.id === id)
  const preferred = byId(matches, activeRepoId) ?? matches[0] ?? byId(options, repoId) ?? byId(options, activeRepoId) ?? options[0]
  return { options, preferred: preferred ?? null }
}
