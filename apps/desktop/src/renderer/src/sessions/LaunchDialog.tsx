import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { isSafeRef, renderPrompt, reviewBranch, type PullRequestDetail, type Repo, type Worktree } from '@mjolnir/core/browser'
import type { LaunchAgent } from '../../../shared/settings'
import { describeError, hostLabel, useI18n } from '../i18n/I18nProvider'
import { AGENTS } from '../terminals/model'
import { Button } from '../ui/Button'
import { cx } from '../ui/cx'
import { Field, FormActions, FormError, Select } from '../ui/fields'
import { popover } from '../ui/Menu'
import { AgentPromptFields } from './AgentPromptFields'
import { BranchFields } from './BranchFields'
import { launchRepos, type LaunchRequest, type LaunchStart, type LaunchTarget, type PullReviewRequest, type RepoRemotes, type TaskRequest } from './launch'
import { defaultTakePrompt, reviewPrompt } from './model'
import { useBranches } from './useBranches'
import { useOpencodeAgents } from './useOpencodeAgents'

interface Shared {
  agent: LaunchAgent
  onAgentChange(agent: LaunchAgent): void
  opencodeAgent: string | null
  onOpencodeAgentChange(agent: string | null): void
  onStart(start: LaunchStart): Promise<void>
  onBusyChange(busy: boolean): void
  onCancel(): void
}

interface Props extends Omit<Shared, 'onBusyChange'> {
  request: LaunchRequest
  repos: Repo[]
  worktrees: Record<string, Worktree[]>
  activeRepoId: string | undefined
}

export function LaunchDialog({ request, repos, worktrees, activeRepoId, onCancel, ...shared }: Props) {
  const { t } = useI18n()
  const [remotes, setRemotes] = useState<RepoRemotes | null>(request.remote ? null : {})
  const [chosenId, setChosenId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDivElement>(null)

  useEffect(() => dialog.current?.focus(), [])

  useEffect(() => {
    if (!request.remote) return
    let cancelled = false
    const entries = repos.map(async (repo) => {
      const context = await window.mjolnir.pulls.context(repo.id).catch(() => null)
      return [repo.id, context?.remote ?? null] as const
    })
    void Promise.all(entries).then((found) => !cancelled && setRemotes(Object.fromEntries(found)))
    return () => {
      cancelled = true
    }
  }, [request.remote, repos])

  const { options, preferred } = launchRepos(request, repos, remotes ?? {}, activeRepoId)
  const repo = options.find((candidate) => candidate.id === chosenId) ?? preferred
  const title =
    request.kind === 'review'
      ? t('launch.reviewTitle', { number: String(request.number) })
      : request.ticket
        ? t('launch.taskTitle', { id: request.ticket.id, title: request.ticket.title })
        : t('sidebar.newSession')
  const missing =
    request.kind === 'review' && request.remote && repos.length > 0 ? t('launch.missingRepo', { repo: request.remote.name }) : t('launch.noRepos')
  const cancel = () => {
    if (!busy) onCancel()
  }
  const form = { ...shared, onBusyChange: setBusy, onCancel: cancel }

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center bg-scrim px-4 pt-[8vh] pb-4" onMouseDown={cancel}>
      <div
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal
        aria-label={title}
        className={cx(popover, 'flex max-h-full w-[min(640px,100%)] flex-col gap-3 overflow-y-auto rounded-lg p-4 outline-none')}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.key === 'Escape' && cancel()}
      >
        <div className="font-semibold">{title}</div>
        {!remotes && <p className="text-sm text-muted">{t('launch.findingRepo')}</p>}
        {remotes && !repo && (
          <>
            <p className="text-sm text-muted">{missing}</p>
            <FormActions>
              <Button onClick={cancel}>
                {t('common.close')}
              </Button>
            </FormActions>
          </>
        )}
        {remotes && repo && (
          <>
            <Field label={t('launch.repo')}>
              <Select value={repo.id} disabled={busy || options.length === 1} onChange={(event) => setChosenId(event.target.value)}>
                {options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {`${option.name} · ${hostLabel(t, option.host)}`}
                  </option>
                ))}
              </Select>
            </Field>
            {request.kind === 'review' ? (
              <ReviewForm key={repo.id} repo={repo} request={request} {...form} />
            ) : (
              <TaskForm key={repo.id} repo={repo} request={request} fallbackBase={worktrees[repo.id]?.find((worktree) => worktree.main)?.branch ?? 'main'} {...form} />
            )}
          </>
        )}
      </div>
    </div>
  )
}

function TaskForm({ repo, request, fallbackBase, ...shared }: Shared & { repo: Repo; request: TaskRequest; fallbackBase: string }) {
  const { t } = useI18n()
  const { ticket } = request
  const { branches, fetching, error, refresh, settled } = useBranches(repo.id, { fetchOnOpen: true })
  const [branch, setBranch] = useState(request.branch)
  const [base, setBase] = useState<string | null>(null)
  const [template, setTemplate] = useState<string | null>(null)
  const [templateError, setTemplateError] = useState<unknown>(null)

  useEffect(() => {
    if (!ticket) return
    window.mjolnir.repos.takePrompts(repo.id).then(
      ({ app, repo: file }) => setTemplate(app ?? file ?? defaultTakePrompt(t)),
      (err: unknown) => {
        setTemplate(defaultTakePrompt(t))
        setTemplateError(err)
      },
    )
  }, [repo.id, ticket, t])

  const name = branch.trim()
  const selectedBase = base ?? branches?.defaultBase ?? fallbackBase
  const prompt = ticket && (template === null ? null : renderPrompt(template, { ...ticket, branch: name, base: selectedBase }))

  return (
    <LaunchForm
      {...shared}
      repo={repo}
      target={isSafeRef(name) ? { kind: 'branch', branch: name, base: selectedBase } : null}
      prompt={prompt}
      error={error ?? templateError}
      prepare={settled}
    >
      <BranchFields
        branch={branch}
        base={selectedBase}
        branches={branches}
        fetching={fetching}
        onBranchChange={setBranch}
        onBaseChange={setBase}
        onRefresh={refresh}
      />
    </LaunchForm>
  )
}

function ReviewForm({ repo, request, ...shared }: Shared & { repo: Repo; request: PullReviewRequest }) {
  const { t } = useI18n()
  const { number, ticket } = request
  const [detail, setDetail] = useState<PullRequestDetail | null>(null)
  const [error, setError] = useState<unknown>(null)

  useEffect(() => {
    window.mjolnir.pulls.get(repo.id, number).then(setDetail, setError)
  }, [repo.id, number])

  const target = useMemo<LaunchTarget | null>(() => detail && { kind: 'review', number }, [detail, number])

  return (
    <LaunchForm {...shared} repo={repo} target={target} prompt={detail && reviewPrompt(t, detail, ticket)} error={error}>
      {detail ? (
        <div className="flex flex-col gap-1 text-sm">
          <span>{detail.title}</span>
          <code className="font-mono text-muted">
            {detail.headRef} → {detail.baseRef}
          </code>
          <span className="text-muted">{t('launch.reviewHint', { branch: reviewBranch(number) })}</span>
        </div>
      ) : (
        error === null && <p className="text-sm text-muted">{t('launch.loadingPull')}</p>
      )}
    </LaunchForm>
  )
}

interface FormProps extends Shared {
  repo: Repo
  target: LaunchTarget | null
  prompt: string | null | undefined
  error: unknown
  prepare?(): Promise<void>
  children: ReactNode
}

function LaunchForm({ repo, target, prompt, error, prepare, children, agent: agentId, onAgentChange, opencodeAgent, onOpencodeAgentChange, onStart, onBusyChange, onCancel }: FormProps) {
  const { t } = useI18n()
  const [edited, setEdited] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<unknown>(null)

  const withAgent = prompt !== undefined
  const agent = withAgent ? AGENTS.find((candidate) => candidate.id === agentId) : undefined
  const text = edited ?? prompt ?? ''
  const opencodeAgents = useOpencodeAgents(repo.id, agent?.id === 'opencode')
  const startsWith = agent?.id === 'opencode' && opencodeAgent !== null && opencodeAgents?.includes(opencodeAgent) ? opencodeAgent : null
  const loadingAgents = agent?.id === 'opencode' && opencodeAgents === null
  const ready = target !== null && !loadingAgents && (!agent || !!text.trim())
  const shown = failure ?? error

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!ready || busy) return
    setBusy(true)
    onBusyChange(true)
    setFailure(null)
    try {
      await prepare?.()
      await onStart({ repo, target, ...(agent && { agentPrompt: { agent, prompt: text.trim(), ...(startsWith && { opencodeAgent: startsWith }) } }) })
    } catch (err) {
      setFailure(err)
      setBusy(false)
      onBusyChange(false)
    }
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={submit}>
      {children}
      {withAgent && (
        <AgentPromptFields
          agent={agentId}
          onAgentChange={onAgentChange}
          opencodeAgents={opencodeAgents}
          opencodeAgent={startsWith}
          onOpencodeAgentChange={onOpencodeAgentChange}
          prompt={text}
          edited={edited !== null}
          loading={prompt === null}
          onPromptChange={setEdited}
        />
      )}
      {shown !== null && <FormError>{describeError(t, shown)}</FormError>}
      <FormActions>
        <Button variant="ghost" disabled={busy} onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" variant="primary" disabled={busy || !ready}>
          {busy ? t('launch.starting') : t('launch.start')}
        </Button>
      </FormActions>
    </form>
  )
}
