import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import type { RepoRef } from '@mjolnir/core/browser'
import { repoKey } from '../../../shared/inbox'
import { describeError, useI18n } from '../i18n/I18nProvider'
import { IconButton } from '../ui/Button'
import { Description } from '../ui/Description'
import { Loading, Note } from '../ui/EmptyState'
import { TextInput } from '../ui/fields'

const PAGE_SIZE = 20

export function RepoRules({ followed: chosenRepos, onClose }: { followed: RepoRef[]; onClose(): void }) {
  const { t } = useI18n()
  const [repos, setRepos] = useState<RepoRef[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const { inbox } = window.mjolnir

  useEffect(() => {
    inbox.repos().then(setRepos, setError)
  }, [])

  const followed = useMemo(() => new Set(chosenRepos.map(repoKey)), [chosenRepos])

  const matches = useMemo(() => {
    const all = new Map([...chosenRepos, ...(repos ?? [])].map((repo) => [repoKey(repo), repo]))
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return [...all]
      .filter(([key]) => words.every((word) => key.includes(word)))
      .map(([, repo]) => repo)
      .sort((left, right) => left.name.localeCompare(right.name))
  }, [repos, chosenRepos, query])

  const chosen = matches.filter((repo) => followed.has(repoKey(repo)))
  const rest = matches.filter((repo) => !followed.has(repoKey(repo)))
  const pages = Math.max(1, Math.ceil(rest.length / PAGE_SIZE))
  const current = Math.min(page, pages - 1)

  const search = (text: string) => {
    setQuery(text)
    setPage(0)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-6 py-4">
      <div className="flex items-start justify-between gap-6">
        <div>
          <div className="font-medium">{t('inbox.rules.heading')}</div>
          <Description>{t('inbox.rules.hint')}</Description>
        </div>
        <IconButton title={t('common.close')} aria-label={t('common.close')} onClick={onClose}>
          <X size={16} />
        </IconButton>
      </div>
      <TextInput type="search" className="w-full flex-none" placeholder={t('inbox.rules.search')} aria-label={t('inbox.rules.search')} value={query} onChange={(event) => search(event.target.value)} />
      {error !== null && <Note error>{describeError(t, error)}</Note>}
      {!repos && error === null && <Loading>{t('inbox.rules.loading')}</Loading>}
      {repos && matches.length === 0 && <Note>{t('inbox.rules.noMatch')}</Note>}
      {chosen.length > 0 && <RepoList title={t('inbox.rules.chosen', { count: chosen.length })} repos={chosen} checked />}
      {rest.length > 0 && <RepoList title={t('inbox.rules.rest', { count: rest.length })} repos={rest.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE)} checked={false} />}
      {pages > 1 && (
        <div className="flex items-center justify-center gap-2 text-sm text-muted">
          <IconButton title={t('inbox.rules.previous')} aria-label={t('inbox.rules.previous')} disabled={current === 0} onClick={() => setPage(current - 1)}>
            <ChevronLeft size={16} />
          </IconButton>
          {t('inbox.rules.page', { page: String(current + 1), pages: String(pages) })}
          <IconButton title={t('inbox.rules.next')} aria-label={t('inbox.rules.next')} disabled={current === pages - 1} onClick={() => setPage(current + 1)}>
            <ChevronRight size={16} />
          </IconButton>
        </div>
      )}
    </div>
  )
}

function RepoList({ title, repos, checked }: { title: string; repos: RepoRef[]; checked: boolean }) {
  return (
    <section>
      <h3 className="pb-1 text-xs font-semibold text-muted">{title}</h3>
      <ul>
        {repos.map((repo) => (
          <li key={repoKey(repo)}>
            <label className="flex cursor-pointer items-center gap-3 rounded-sm border-b border-line px-1 py-2 hover:bg-hover">
              <input type="checkbox" checked={checked} onChange={() => window.mjolnir.inbox.follow(repo, !checked)} />
              <span className="min-w-0 truncate">
                {repo.name} <span className="text-xs text-subtle">{repo.owner}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  )
}
