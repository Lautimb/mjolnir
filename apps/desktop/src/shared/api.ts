import type {
  Account,
  AgentEvent,
  BranchList,
  CommitSummary,
  CompareMode,
  CreatePullRequestInput,
  DeviceCode,
  DiscoveredRepos,
  FileChange,
  Host,
  LineCommentInput,
  PullRequestComment,
  PullRequestDetail,
  PullRequestFeature,
  PullRequestMergeInput,
  PullRequestQuery,
  PullRequestReviewInput,
  PullRequestSummary,
  PullRequestThread,
  RemoteRepo,
  Repo,
  RepoRef,
  TerminalProfile,
  ThreadStatus,
  Worktree,
} from '@mjolnir/core/browser'
import type { GrantablePermissions } from '@mjolnir/plugin-sdk'
import type { PluginManifest } from '@mjolnir/plugin-sdk/manifest'
import type { InboxItem, InboxPreview, InboxState } from './inbox'
import type { PluginPortRole } from './plugins'
import type { Settings } from './settings'
import type { UpdateState } from './updates'

export interface SpawnRequest {
  id: string
  profileId: string
  cols: number
  rows: number
  cwd?: string
  initialInput?: string
  prompt?: string
  agentStatus?: boolean
}

export interface TakePrompts {
  app: string | null
  repo: string | null
}

export interface SavedTab {
  id: string
  sessionKey: string
  kind: 'shell' | 'agent'
  profileId: string
  label: string
  agent?: string
  conversation?: string
  pristine?: true
}

export interface SavedTabs {
  tabs: SavedTab[]
  active: Record<string, string>
}

export interface SessionDiff {
  mode: CompareMode
  base: string | null
  from: string
  files: FileChange[]
}

export type HistoryScope = 'branch' | 'all'

export interface SessionHistory {
  base: string | null
  commits: CommitSummary[]
  more: boolean
}

export interface CommitDiff {
  from: string
  to: string
  files: FileChange[]
}

export type DiffFile = { kind: 'text'; original: string; modified: string } | { kind: 'binary' } | { kind: 'too-large' }

export type AuthMethod = 'cli' | 'device' | 'token'

export interface ProviderInfo {
  id: string
  displayName: string
  cli: string | null
  methods: AuthMethod[]
  pullFeatures: PullRequestFeature[]
}

export interface PullRequestContext {
  remote: RemoteRepo | null
  provider: ProviderInfo | null
  account: Account | null
  defaultBranch: string | null
}

export interface PullRequestDiff {
  from: string
  to: string
  files: FileChange[]
}

export type PluginStatus =
  | { kind: 'ready' }
  | { kind: 'missing' }
  | { kind: 'invalid'; issue: string }
  | { kind: 'incompatible'; reason: 'app' | 'api'; required: string }

export type PluginSource =
  | { kind: 'folder'; path: string }
  | { kind: 'package'; version: string; sha256: string; origin: 'file' | 'catalog'; verified: boolean }

export interface CatalogPlugin {
  id: string
  version: string
  size: number
  verified: boolean
  manifest: PluginManifest
  strings: Record<string, Record<string, string>>
  status: Extract<PluginStatus, { kind: 'ready' | 'incompatible' }>
}

export interface PluginCatalogState {
  plugins: CatalogPlugin[]
  fetchedAt: number | null
  failed: boolean
}

export interface PluginInfo {
  id: string
  source: PluginSource
  update: { version: string; pending: GrantablePermissions } | null
  enabled: boolean
  active: boolean
  status: PluginStatus
  manifest: PluginManifest | null
  strings: Record<string, Record<string, string>>
  pending: GrantablePermissions
  revision: number
}

export interface MjolnirApi {
  platform: NodeJS.Platform
  appHost: Host
  window: {
    minimize(): void
    toggleMaximize(): void
    close(): void
    isMaximized(): Promise<boolean>
    onMaximizedChange(listener: (maximized: boolean) => void): () => void
    notify(tag: string, title: string, body: string): void
    onNotificationClick(listener: (tag: string) => void): () => void
  }
  settings: {
    get(): Promise<Settings>
    update(patch: Partial<Settings>): Promise<Settings>
    onChange(listener: (settings: Settings) => void): () => void
  }
  profiles: {
    list(): Promise<TerminalProfile[]>
  }
  updates: {
    state(): Promise<UpdateState>
    check(): void
    apply(): void
    onChange(listener: (state: UpdateState) => void): () => void
  }
  repos: {
    list(): Promise<Repo[]>
    hosts(): Promise<Host[]>
    discover(host: Host): Promise<DiscoveredRepos>
    add(host: Host, path: string): Promise<Repo>
    browse(host: Host, title: string): Promise<Repo | null>
    remove(id: string): Promise<void>
    branches(id: string): Promise<BranchList>
    fetch(id: string): Promise<BranchList>
    takePrompts(id: string): Promise<TakePrompts>
    setTakePrompt(id: string, template: string | null): Promise<void>
    opencodeAgents(id: string): Promise<string[]>
  }
  worktrees: {
    list(repoId: string): Promise<Worktree[]>
    create(repoId: string, branch: string, base: string): Promise<Worktree>
    remove(repoId: string, path: string, force: boolean): Promise<void>
    changedFiles(repoId: string, path: string): Promise<number>
    createOpencodeSession(repoId: string, path: string, agent: string): Promise<string>
  }
  accounts: {
    providers(): Promise<ProviderInfo[]>
    list(): Promise<Account[]>
    connectCli(provider: string): Promise<Account>
    connectToken(provider: string, token: string): Promise<Account>
    startDeviceFlow(provider: string): Promise<DeviceCode>
    finishDeviceFlow(provider: string): Promise<Account>
    cancelDeviceFlow(provider: string): void
    disconnect(provider: string, host: string): Promise<void>
  }
  inbox: {
    state(): Promise<InboxState>
    check(): void
    markRead(id: string | null): void
    dismiss(id: string): void
    repos(): Promise<RepoRef[]>
    follow(repo: RepoRef, followed: boolean): void
    preview(id: string): Promise<InboxPreview | null>
    onChange(listener: (state: InboxState) => void): () => void
    onArrived(listener: (items: InboxItem[]) => void): () => void
  }
  pulls: {
    context(repoId: string): Promise<PullRequestContext>
    list(repoId: string, query: PullRequestQuery): Promise<PullRequestSummary[]>
    get(repoId: string, number: number): Promise<PullRequestDetail>
    forBranch(repoId: string, branch: string): Promise<PullRequestSummary | null>
    comments(repoId: string, number: number): Promise<PullRequestComment[]>
    comment(repoId: string, number: number, body: string): Promise<PullRequestComment>
    review(repoId: string, number: number, input: PullRequestReviewInput): Promise<void>
    merge(repoId: string, number: number, input: PullRequestMergeInput): Promise<void>
    threads(repoId: string, number: number): Promise<PullRequestThread[]>
    commentOnLine(repoId: string, number: number, input: LineCommentInput): Promise<PullRequestThread>
    reply(repoId: string, number: number, threadId: string, body: string): Promise<PullRequestComment>
    deleteComment(repoId: string, number: number, commentId: string, threadId: string | null): Promise<void>
    setThreadStatus(repoId: string, number: number, threadId: string, status: ThreadStatus): Promise<void>
    create(repoId: string, worktreePath: string, input: CreatePullRequestInput): Promise<PullRequestSummary>
    openReview(repoId: string, number: number): Promise<Worktree>
    diff(repoId: string, number: number, base: string): Promise<PullRequestDiff>
    diffFile(repoId: string, from: string, to: string, change: FileChange): Promise<DiffFile>
  }
  diff: {
    compare(repoId: string, path: string, mode: CompareMode): Promise<SessionDiff>
    file(repoId: string, path: string, from: string, change: FileChange): Promise<DiffFile>
    history(repoId: string, path: string, scope: HistoryScope, limit: number): Promise<SessionHistory>
    commit(repoId: string, path: string, sha: string): Promise<CommitDiff>
    commitFile(repoId: string, path: string, from: string, to: string, change: FileChange): Promise<DiffFile>
  }
  plugins: {
    list(): Promise<PluginInfo[]>
    addFolder(title: string): Promise<PluginInfo | null>
    installFile(title: string, filterName: string): Promise<PluginInfo | null>
    catalog(refresh: boolean): Promise<PluginCatalogState>
    installFromCatalog(id: string): Promise<PluginInfo>
    applyUpdate(id: string, approved: GrantablePermissions): Promise<void>
    discardUpdate(id: string): Promise<void>
    enable(id: string, approved: GrantablePermissions): Promise<void>
    disable(id: string): Promise<void>
    remove(id: string): Promise<void>
    connect(id: string, nonce: string, role: PluginPortRole): void
    onChange(listener: () => void): () => void
    onBackground(listener: (pluginId: string, running: boolean) => void): () => void
  }
  tabs: {
    load(): Promise<SavedTabs>
    save(state: SavedTabs): void
  }
  pty: {
    spawn(request: SpawnRequest): Promise<void>
    write(id: string, data: string): void
    resize(id: string, cols: number, rows: number): void
    kill(id: string): void
    onData(listener: (id: string, data: string) => void): () => void
    onExit(listener: (id: string, exitCode: number) => void): () => void
    onAgentEvent(listener: (id: string, event: AgentEvent) => void): () => void
  }
}
