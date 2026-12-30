import { lazy, Suspense, useState } from 'react'
import { Bell, BellOff, CheckCheck, PanelRight, RefreshCw, SlidersHorizontal, X } from 'lucide-react'
import type { InboxItem, InboxState } from '../../../shared/inbox'
import { MAIN_COLUMN, TOOLBAR } from '../app/layout'
import { useI18n } from '../i18n/I18nProvider'
import { useRelativeTime } from '../i18n/useRelativeTime'
import { Button, IconButton } from '../ui/Button'
import { EmptyState, Loading, Note } from '../ui/EmptyState'
import { InboxCard } from './InboxCard'
import { RepoRules } from './RepoRules'
import { unreadCount } from './useInbox'

const InboxPreview = lazy(() => import('./InboxPreview').then((module) => ({ default: module.InboxPreview })))

interface Props {
  state: InboxState | null
  notify: boolean
  onNotifyChange(notify: boolean): void
  onOpen(item: InboxItem): void
  onOpenSettings(): void
}

export function InboxView({ state, notify, onNotifyChange, onOpen, onOpenSettings }: Props) {
  const { t } = useI18n()
  const ago = useRelativeTime()
  const [configuring, setConfiguring] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const { inbox } = window.mjolnir
  if (!state) return <section className={MAIN_COLUMN} />

  const { items, followed, checking, checkedAt, sources, failures, outdated } = state
  const selected = items.find((item) => item.id === selectedId)
  const select = (item: InboxItem) => {
    setSelectedId(item.id)
    if (!item.read) inbox.markRead(item.id)
  }
  const notifyLabel = notify ? t('inbox.mute') : t('inbox.unmute')

  return (
    <section className={MAIN_COLUMN}>
      <header className={TOOLBAR}>
        <span className="font-medium">{t('inbox.title')}</span>
        {checkedAt !== null && <span className="text-xs text-subtle">{t('inbox.checked', { when: ago(checkedAt) })}</span>}
        <span className="flex-1" />
        <Button variant="ghost" className="h-7 px-2 text-xs" disabled={unreadCount(state) === 0} onClick={() => inbox.markRead(null)}>
          <CheckCheck size={13} />
          {t('inbox.markAll')}
        </Button>
        {!configuring && (
          <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => setConfiguring(true)}>
            <SlidersHorizontal size={13} />
            {t('inbox.rules.title')}
          </Button>
        )}
        <IconButton title={notifyLabel} aria-label={notifyLabel} aria-pressed={!notify} onClick={() => onNotifyChange(!notify)}>
          {notify ? <Bell size={14} /> : <BellOff size={14} />}
        </IconButton>
        <IconButton title={t('common.refresh')} aria-label={t('common.refresh')} disabled={checking} onClick={() => inbox.check()}>
          <RefreshCw size={14} className={checking ? 'animate-spin' : undefined} />
        </IconButton>
      </header>

      {failures.length > 0 && <Note error>{t('inbox.failed', { providers: failures.join(', ') })}</Note>}
      {outdated.length > 0 && <Note>{t('inbox.outdated', { providers: outdated.join(', ') })}</Note>}

      {configuring ? (
        <RepoRules followed={followed} onClose={() => setConfiguring(false)} />
      ) : items.length > 0 ? (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(360px,38%)]">
          <ul className="flex min-h-0 flex-col gap-2 overflow-y-auto p-4">
            {items.map((item) => (
              <li key={item.id} className="relative">
                <InboxCard item={item} selected={item.id === selectedId} onSelect={() => select(item)} onOpen={() => onOpen(item)} />
                <IconButton
                  small
                  className="absolute top-3 right-3"
                  title={t('inbox.dismiss')}
                  aria-label={t('inbox.dismissPull', { number: String(item.number) })}
                  onClick={() => inbox.dismiss(item.id)}
                >
                  <X size={14} />
                </IconButton>
              </li>
            ))}
          </ul>
          <aside aria-label={t('inbox.preview.title')} className="flex min-h-0 min-w-0 flex-col border-l border-line">
            {selected ? (
              <Suspense fallback={<Loading>{t('launch.loadingPull')}</Loading>}>
                <InboxPreview key={selected.id} item={selected} onOpen={() => onOpen(selected)} />
              </Suspense>
            ) : (
              <EmptyState icon={<PanelRight size={22} />}>
                <p>{t('inbox.preview.empty')}</p>
              </EmptyState>
            )}
          </aside>
        </div>
      ) : sources.length > 0 && followed.length > 0 && checkedAt === null && checking ? (
        <Loading>{t('inbox.checking')}</Loading>
      ) : (
        <EmptyState icon={<Bell size={22} />}>
          {sources.length > 0 && followed.length === 0 ? (
            <>
              <p className="font-medium text-fg">{t('inbox.noRepos')}</p>
              <p className="max-w-md text-center text-sm">{t('inbox.noReposHint')}</p>
              <Button variant="primary" onClick={() => setConfiguring(true)}>
                {t('inbox.chooseRepos')}
              </Button>
            </>
          ) : sources.length > 0 ? (
            <p>{t('inbox.empty', { providers: sources.join(', ') })}</p>
          ) : (
            <>
              <p>{t('inbox.noAccounts')}</p>
              <Button variant="primary" onClick={onOpenSettings}>
                {t('pulls.connect')}
              </Button>
            </>
          )}
        </EmptyState>
      )}
    </section>
  )
}
