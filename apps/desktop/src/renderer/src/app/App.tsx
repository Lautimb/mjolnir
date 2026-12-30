import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { AGENT_SETTINGS_ENV, envReference, promptArgument, sameHost, supportsPrompt, type Repo, type TerminalProfile, type Worktree } from '@mjolnir/core/browser'
import { readTheme, type NotifyKind, type PluginContext, type WorkspaceSession } from '@mjolnir/plugin-sdk'
import { appErrorCode } from '../../../shared/errors'
import type { InboxItem } from '../../../shared/inbox'
import type { Settings } from '../../../shared/settings'
import { useChangedFiles } from '../diff/useChangedFiles'
import { describeError, useI18n } from '../i18n/I18nProvider'
import { InboxView } from '../inbox/InboxView'
import { unreadCount, useInbox } from '../inbox/useInbox'
import { pluginText, pluginUrl, pluginViews, touch, type PluginViewKey } from '../plugins/model'
import type { RequestedPull } from '../pulls/PullsView'
import { PluginBackgrounds } from '../plugins/PluginBackgrounds'
import { PluginFrame } from '../plugins/PluginFrame'
import { PluginsView } from '../plugins/PluginsView'
import { usePlugins } from '../plugins/usePlugins'
import { AddRepoDialog } from '../sessions/AddRepoDialog'
import { repoKeyPrefix, SCRATCH_KEY, sessionKey } from '../sessions/model'
import { LaunchDialog } from '../sessions/LaunchDialog'
import { sameRemote, type AgentPrompt, type LaunchStart } from '../sessions/launch'
import { Sidebar } from '../sessions/Sidebar'
import { useLaunch } from '../sessions/useLaunch'
import { useSessions } from '../sessions/useSessions'
import { useWorkspace } from '../sessions/useWorkspace'
import { SettingsView } from '../settings/SettingsView'
import type { UpdateSettings } from '../settings/useSettings'
import { Launchpad } from '../terminals/Launchpad'
import { agentLaunch, type Agent } from '../terminals/model'
import { TabBar } from '../terminals/TabBar'
import { TerminalView } from '../terminals/TerminalView'
import { useAgentNotifications } from '../terminals/useAgentNotifications'
import { useTerminalTabs } from '../terminals/useTerminalTabs'
import { cx } from '../ui/cx'
import { pendingUpdate, useUpdates } from '../updates/useUpdates'
import { LAYOUTS, MAIN_COLUMN } from './layout'
import { Rail, type RailPluginView, type View } from './Rail'
import { StatusBar } from './StatusBar'
import { TitleBar } from './TitleBar'
import { Toast } from './Toast'
import { useNotice } from './useNotice'

const DiffView = lazy(() => import('../diff/DiffView').then((module) => ({ default: module.DiffView })))
const PullsView = lazy(() => import('../pulls/PullsView').then((module) => ({ default: module.PullsView })))

interface Props {
  settings: Settings
  onSettingsChange: UpdateSettings
}

export function App({ settings, onSettingsChange: updateSettings }: Props) {
  const { t, locale } = useI18n()
  const workspace = useWorkspace()
  const { repos, worktrees } = workspace
  const sessions = useSessions(repos, worktrees)
  const terminals = useTerminalTabs()
  const [view, setView] = useState<View>('sessions')
  const [profiles, setProfiles] = useState<TerminalProfile[]>([])
  const [activeKey, setActiveKey] = useState(SCRATCH_KEY)
  const [addingRepo, setAddingRepo] = useState(false)
  const { notice, show: setNotice, dismiss: dismissNotice } = useNotice()
  const { plugins } = usePlugins()
  const updates = useUpdates()
  const [mountedViews, setMountedViews] = useState<PluginViewKey[]>([])
  const launch = useLaunch()
  const [requestedPull, setRequestedPull] = useState<RequestedPull | null>(null)

  const { restore: restoreTabs, close: closeTabs, wake: wakeTab } = terminals
  useEffect(() => {
    void Promise.all([window.mjolnir.profiles.list(), window.mjolnir.tabs.load()]).then(([list, saved]) => {
      setProfiles(list)
      restoreTabs(saved, list)
    })
  }, [restoreTabs])

  useEffect(() => {
    closeTabs((tab) => {
      const repo = repos.find((candidate) => tab.sessionKey.startsWith(repoKeyPrefix(candidate)))
      const list = repo && worktrees[repo.id]
      return !!list && !list.some((worktree) => sessionKey(repo, worktree) === tab.sessionKey)
    })
  }, [repos, worktrees, terminals.tabs, closeTabs])

  const views = useMemo(() => pluginViews(plugins), [plugins])
  const railViews = useMemo<RailPluginView[]>(
    () =>
      views
        .filter(({ key }) => !settings.hiddenPluginViews.includes(key))
        .map(({ key, plugin, view: entry }) => ({
          key,
          title: pluginText(plugin, entry.title, locale),
          iconUrl: entry.icon ? pluginUrl(plugin, entry.icon) : null,
        })),
    [views, locale, settings.hiddenPluginViews],
  )
  const pluginContext = useMemo<Omit<PluginContext, 'session'>>(() => ({ locale, theme: readTheme(getComputedStyle(document.documentElement)) }), [locale])
  const clearRequestedPull = useCallback(() => setRequestedPull(null), [])
  const notifyFromPlugin = useCallback((message: string, kind: NotifyKind) => setNotice(message, kind === 'error' ? 'danger' : 'info'), [setNotice])

  useEffect(() => {
    const available = new Set(views.map((entry) => entry.key))
    setMountedViews((keys) => keys.filter((key) => available.has(key)))
    setView((current) => (current.startsWith('plugin:') && !available.has(current as PluginViewKey) ? 'sessions' : current))
  }, [views])

  const changeView = (next: View) => {
    if (next.startsWith('plugin:')) setMountedViews((keys) => touch(keys, next as PluginViewKey))
    setView(next)
  }

  const session = sessions.get(activeKey) ?? sessions.get(SCRATCH_KEY)!
  const changes = useChangedFiles(session)
  const { repo: sessionRepo, worktree: sessionWorktree } = session
  const pluginSession = useMemo<WorkspaceSession | null>(
    () =>
      sessionRepo && sessionWorktree
        ? { repoId: sessionRepo.id, worktree: sessionWorktree.path, repoName: sessionRepo.name, branch: sessionWorktree.branch }
        : null,
    [sessionRepo, sessionWorktree],
  )
  const sessionProfiles = session.key === SCRATCH_KEY ? profiles : profiles.filter((profile) => sameHost(profile.host, session.host))
  const { tabs: sessionTabs, activeId: activeTabId } = terminals.forSession(session.key)
  const activeTab = sessionTabs.find((tab) => tab.id === activeTabId)

  useEffect(() => {
    if (view === 'sessions' && activeTab?.dormant) wakeTab(activeTab.id)
  }, [view, activeTab, wakeTab])

  useAgentNotifications(
    terminals.tabs,
    (key) => {
      const target = sessions.get(key)
      return target?.repo ? `${target.repo.name} · ${target.title}` : (target?.title ?? '')
    },
    (tab) => {
      setActiveKey(tab.sessionKey)
      terminals.activate(tab.sessionKey, tab.id)
      setView('sessions')
    },
  )

  const openInboxItem = async (item: InboxItem) => {
    window.mjolnir.inbox.markRead(item.id)
    const candidates = await Promise.all(
      repos.map(async (repo) => {
        const context = await window.mjolnir.pulls.context(repo.id).catch(() => null)
        return context?.remote && sameRemote(context.remote, item.repo) ? repo : null
      }),
    )
    const repo = candidates.find((candidate) => candidate?.id === sessionRepo?.id && candidate) ?? candidates.find((candidate) => candidate !== null)
    const main = repo && worktrees[repo.id]?.find((worktree) => worktree.main)
    if (!repo || !main) return void window.open(item.url)
    if (repo.id !== sessionRepo?.id) setActiveKey(sessionKey(repo, main))
    setRequestedPull({ repoId: repo.id, number: item.number })
    setView('pulls')
  }

  const inbox = useInbox({ notify: settings.notifyInbox, onOpen: (item) => void openInboxItem(item), onOpenInbox: () => setView('inbox') })

  const openShell = (profile: TerminalProfile) =>
    terminals.open(session.key, { profile, label: profile.label, kind: 'shell', cwd: session.cwd })

  const openAgent = (agent: Agent, resume = false) => {
    const profile = sessionProfiles[0]
    if (!profile) return setNotice(t('errors.noTerminal'))
    terminals.open(session.key, {
      profile,
      label: agent.label,
      kind: 'agent',
      agent: agent.id,
      cwd: session.cwd,
      ...agentLaunch(agent, { mode: resume ? 'latest' : 'new' }, () => crypto.randomUUID(), envReference(profile, AGENT_SETTINGS_ENV)),
    })
  }

  const addRepo = async (request: () => Promise<Repo | null>) => {
    const repo = await workspace.addRepo(request)
    if (!repo) return false
    const main = (await window.mjolnir.worktrees.list(repo.id)).find((wt) => wt.main)
    if (main) setActiveKey(sessionKey(repo, main))
    setView('sessions')
    setAddingRepo(false)
    return true
  }

  const removeRepo = async (repo: Repo) => {
    if (!confirm(t('sessions.confirmRemoveRepo', { name: repo.name }))) return
    const prefix = repoKeyPrefix(repo)
    terminals.close((tab) => tab.sessionKey.startsWith(prefix))
    if (activeKey.startsWith(prefix)) setActiveKey(SCRATCH_KEY)
    await workspace.removeRepo(repo.id)
  }

  const startSession = async (repo: Repo, openWorktree: () => Promise<Worktree>, take?: AgentPrompt) => {
    const hostProfiles = profiles.filter((profile) => sameHost(profile.host, repo.host))
    const profile = take && hostProfiles.find(supportsPrompt)
    if (take && !profile) throw new Error(hostProfiles[0] ? t('errors.promptUnsupported', { profile: hostProfiles[0].label }) : t('errors.noTerminal'))
    const worktree = await openWorktree()
    const key = sessionKey(repo, worktree)
    setActiveKey(key)
    if (!take || !profile) return worktree
    const session = take.opencodeAgent && (await window.mjolnir.worktrees.createOpencodeSession(repo.id, worktree.path, take.opencodeAgent))
    terminals.open(key, {
      profile,
      label: take.agent.label,
      kind: 'agent',
      agent: take.agent.id,
      cwd: worktree.path,
      prompt: take.prompt,
      ...agentLaunch(
        take.agent,
        { mode: 'new', promptArgument: promptArgument(profile) ?? undefined, ...(session && { session }) },
        () => crypto.randomUUID(),
        envReference(profile, AGENT_SETTINGS_ENV),
      ),
    })
    return worktree
  }

  const openBranch = async (repo: Repo, branch: string, base: string) =>
    worktrees[repo.id]?.find((worktree) => worktree.branch === branch) ?? (await workspace.createWorktree(repo.id, branch, base))

  const startLaunch = async ({ repo, target, agentPrompt }: LaunchStart) => {
    const worktree = await startSession(
      repo,
      () => (target.kind === 'review' ? workspace.openReview(repo.id, target.number) : openBranch(repo, target.branch, target.base)),
      agentPrompt,
    )
    setView('sessions')
    launch.finish({ repoId: repo.id, worktree: worktree.path, repoName: repo.name, branch: worktree.branch })
  }

  const removeSession = async (repo: Repo, worktree: Worktree) => {
    const name = worktree.branch ?? worktree.path
    if (!confirm(t('sessions.confirmRemove', { name }))) return
    const key = sessionKey(repo, worktree)
    terminals.close((tab) => tab.sessionKey === key)
    if (activeKey === key) {
      const main = worktrees[repo.id]?.find((wt) => wt.main)
      setActiveKey(main ? sessionKey(repo, main) : SCRATCH_KEY)
    }
    try {
      await workspace.removeWorktree(repo.id, worktree.path, false)
    } catch (error) {
      if (appErrorCode(error) !== 'worktreeDirty') return setNotice(describeError(t, error))
      if (!confirm(t('sessions.confirmForceRemove', { name }))) return
      await workspace.removeWorktree(repo.id, worktree.path, true).catch((err: unknown) => setNotice(describeError(t, err)))
    }
  }

  return (
    <div
      data-panel={settings.panelPosition}
      className={cx('grid h-full grid-rows-[var(--spacing-titlebar)_minmax(0,1fr)_var(--spacing-statusbar)]', LAYOUTS[settings.panelPosition])}
    >
      <TitleBar context={session.repo ? `${session.repo.name} · ${session.title}` : session.title} updates={updates} />
      <Rail view={view} changes={changes} unread={unreadCount(inbox)} pluginViews={railViews} pendingUpdate={pendingUpdate(updates)} onChange={changeView} />
      {view === 'settings' && <SettingsView settings={settings} updates={updates} onChange={updateSettings} />}
      {view === 'plugins' && (
        <PluginsView
          plugins={plugins}
          hiddenViews={settings.hiddenPluginViews}
          onHiddenViewsChange={(hiddenPluginViews) => updateSettings({ hiddenPluginViews })}
          onOpenView={changeView}
        />
      )}
      <Sidebar
        hidden={view === 'settings' || view === 'plugins'}
        repos={repos}
        worktrees={worktrees}
        errors={workspace.errors}
        tabs={terminals.tabs}
        activeKey={session.key}
        onSelect={(key) => {
          setActiveKey(key)
          setView((current) => (current === 'settings' || current === 'plugins' ? 'sessions' : current))
        }}
        onAddRepo={() => setAddingRepo(true)}
        onRemoveRepo={removeRepo}
        onCreateSession={async (repo, branch, base) => void (await startSession(repo, () => openBranch(repo, branch, base)))}
        onRemoveSession={removeSession}
      />
      <section hidden={view !== 'sessions'} className={MAIN_COLUMN}>
        <TabBar
          tabs={sessionTabs}
          activeId={activeTabId}
          profiles={sessionProfiles}
          onActivate={(id) => terminals.activate(session.key, id)}
          onClose={(id) => terminals.close((tab) => tab.id === id)}
          onOpenShell={openShell}
          onOpenAgent={(agent) => openAgent(agent)}
        />
        <div className="relative min-h-0 flex-1">
          {terminals.tabs
            .filter((tab) => !tab.dormant)
            .map((tab) => (
              <TerminalView
                key={tab.id}
                tab={tab}
                cursorStyle={settings.terminalCursorStyle}
                cursorBlink={settings.terminalCursorBlink}
                fontSize={settings.terminalFontSize}
                active={view === 'sessions' && tab.sessionKey === session.key && tab.id === activeTabId}
                onExit={(code) => terminals.markExited(tab.id, code)}
              />
            ))}
          {sessionTabs.length === 0 && (
            <Launchpad session={session} defaultProfile={sessionProfiles[0]} onOpenShell={openShell} onOpenAgent={openAgent} />
          )}
        </div>
      </section>
      {view === 'diff' && (
        <Suspense fallback={<section className={MAIN_COLUMN} />}>
          <DiffView
            session={session}
            sideBySide={settings.diffSideBySide}
            tree={settings.diffTree}
            onSideBySideChange={(diffSideBySide) => updateSettings({ diffSideBySide })}
            onTreeChange={(diffTree) => updateSettings({ diffTree })}
          />
        </Suspense>
      )}
      {view === 'inbox' && (
        <InboxView
          state={inbox}
          notify={settings.notifyInbox}
          onNotifyChange={(notifyInbox) => updateSettings({ notifyInbox })}
          onOpen={(item) => void openInboxItem(item)}
          onOpenSettings={() => setView('settings')}
        />
      )}
      {view === 'pulls' && (
        <Suspense fallback={<section className={MAIN_COLUMN} />}>
          <PullsView session={session} requested={requestedPull} onRequestedShown={clearRequestedPull} sideBySide={settings.diffSideBySide} tree={settings.diffTree} onTreeChange={(diffTree) => updateSettings({ diffTree })} onOpenSettings={() => setView('settings')} onReview={(repoId, number) => void launch.ask({ kind: 'review', repoId, number })} />
        </Suspense>
      )}
      {views
        .filter((entry) => mountedViews.includes(entry.key))
        .map((entry) => (
          <PluginFrame
            key={`${entry.key}@${entry.plugin.revision}`}
            entry={entry}
            title={pluginText(entry.plugin, entry.view.title, locale)}
            active={view === entry.key}
            context={pluginContext}
            session={pluginSession}
            onNotify={notifyFromPlugin}
            onLaunch={launch.ask}
          />
        ))}
      <PluginBackgrounds plugins={plugins} context={pluginContext} session={pluginSession} onNotify={notifyFromPlugin} />
      <StatusBar session={session} changes={changes} onOpenDiff={() => changeView('diff')} />
      {addingRepo && <AddRepoDialog existing={repos} onAdd={addRepo} onClose={() => setAddingRepo(false)} />}
      {launch.request && (
        <LaunchDialog
          request={launch.request}
          repos={repos}
          worktrees={worktrees}
          activeRepoId={sessionRepo?.id}
          agent={settings.launchAgent}
          onAgentChange={(launchAgent) => updateSettings({ launchAgent })}
          opencodeAgent={settings.opencodeAgents[launch.request.kind]}
          onOpencodeAgentChange={(agent) => updateSettings({ opencodeAgents: { ...settings.opencodeAgents, [launch.request!.kind]: agent } })}
          onStart={startLaunch}
          onCancel={() => launch.finish(null)}
        />
      )}
      {notice && <Toast notice={notice} onClose={dismissNotice} />}
    </div>
  )
}
