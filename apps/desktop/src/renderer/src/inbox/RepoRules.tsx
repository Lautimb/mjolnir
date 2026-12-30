import { useEffect, useMemo, useState } from 'react'
import type { RepoRef } from '@mjolnir/core/browser'
import { REPO_MODES, repoKey, type InboxRules, type RepoMode } from '../../../shared/inbox'
import { describeError, useI18n } from '../i18n/I18nProvider'
import { Description } from '../ui/Description'
import { Loading, Note } from '../ui/EmptyState'
import { Select, TextInput } from '../ui/fields'
import { Segmented } from '../ui/Segmented'

const MAX_SHOWN = 100
const FALLBACK = 'default'

export function RepoRules({ rules }: { rules: InboxRules }) {
  const { t } = useI18n()
  const [repos, setRepos] = useState<RepoRef[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [query, setQuery] = useState('')
  const { inbox } = window.mjolnir

  useEffect(() => {
    inbox.repos().then(setRepos, setError)
  }, [])

  const modes = useMemo(() => new Map(rules.repos.map((rule) => [repoKey(rule.repo), rule.mode])), [rules])
  const [initial] = useState(() => new Set(modes.keys()))

  const matches = useMemo(() => {
    const all = new Map([...rules.repos.map((rule) => rule.repo), ...(repos ?? [])].map((repo) => [repoKey(repo), repo]))
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return [...all]
      .filter(([key]) => words.every((word) => key.includes(word)))
      .sort(([a, left], [b, right]) => Number(initial.has(b)) - Number(initial.has(a)) || left.name.localeCompare(right.name))
  }, [repos, rules, query, initial])

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-6 py-4">
      <div className="flex items-center justify-between gap-6">
        <div>
          <div className="font-medium">{t('inbox.rules.fallback')}</div>
          <Description>{t('inbox.rules.fallbackHint')}</Description>
        </div>
        <Segmented
          label={t('inbox.rules.fallback')}
          value={rules.fallback}
          options={[
            { value: 'mine', label: t('inbox.rules.everyRepo') },
            { value: 'none', label: t('inbox.rules.onlyChosen') },
          ]}
          onChange={(mode) => inbox.setFallback(mode)}
        />
      </div>
      <TextInput type="search" className="w-full flex-none" placeholder={t('inbox.rules.search')} aria-label={t('inbox.rules.search')} value={query} onChange={(event) => setQuery(event.target.value)} />
      {error !== null && <Note error>{describeError(t, error)}</Note>}
      {!repos && error === null && <Loading>{t('inbox.rules.loading')}</Loading>}
      {repos && matches.length === 0 && <Note>{t('inbox.rules.noMatch')}</Note>}
      <ul>
        {matches.slice(0, MAX_SHOWN).map(([key, repo]) => (
          <li key={key} className="flex items-center justify-between gap-4 border-b border-line py-1.5">
            <span className="min-w-0 truncate">
              {repo.name} <span className="text-xs text-subtle">{repo.owner}</span>
            </span>
            <Select
              aria-label={t('inbox.rules.modeOf', { repo: repo.name })}
              value={modes.get(key) ?? FALLBACK}
              onChange={(event) => inbox.setRepoMode(repo, event.target.value === FALLBACK ? null : (event.target.value as RepoMode))}
            >
              <option value={FALLBACK}>{t('inbox.rules.default', { mode: t(`inbox.rules.modes.${rules.fallback}`) })}</option>
              {REPO_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {t(`inbox.rules.modes.${mode}`)}
                </option>
              ))}
            </Select>
          </li>
        ))}
      </ul>
      {matches.length > MAX_SHOWN && <p className="text-xs text-subtle">{t('inbox.rules.more', { count: matches.length - MAX_SHOWN })}</p>}
    </div>
  )
}
