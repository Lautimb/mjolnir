import { useMemo } from 'react'
import { Bot, ExternalLink, GitBranch, GitPullRequest, Play, X } from 'lucide-react'
import { Badge, Button, IconButton, useMjolnir } from '@mjolnir/plugin-sdk/react'
import { workItemUrl, type BoardsClient } from './client'
import { htmlToText } from './html'
import { useT } from './i18n'
import { columnOf, type ArtifactRef, type Board, type LinkedPull, type Scope, type WorkItem } from './model'
import { useAsync } from './useAsync'

interface Props {
  client: BoardsClient
  scope: Scope
  board: Board
  item: WorkItem
  onStart(): void
  onReview(pull: LinkedPull): void
  onClose(): void
}

function PullLink({ client, org, link, onReview }: { client: BoardsClient; org: string; link: ArtifactRef; onReview(pull: LinkedPull): void }) {
  const t = useT()
  const { data: pull, error } = useAsync(() => client.pull(org, link), [client, org, link.projectId, link.repoId, link.name])
  return (
    <li className="detail-pull">
      <span className="link">
        <GitPullRequest size={12} />
        {`PR ${link.name}`}
        {pull && ` · ${pull.title}`}
        {!!error && ` · ${t('pullUnavailable')}`}
      </span>
      {pull?.open && (
        <Button onClick={() => onReview(pull)}>
          <Bot size={13} />
          {t('codeReview')}
        </Button>
      )}
      {pull && !pull.open && <Badge tone="muted">{t('pullClosed')}</Badge>}
    </li>
  )
}

export function Detail({ client, scope, board, item, onStart, onReview, onClose }: Props) {
  const t = useT()
  const { ui } = useMjolnir()
  const description = useMemo(() => htmlToText(item.description), [item.description])
  const acceptance = useMemo(() => htmlToText(item.acceptance), [item.acceptance])
  const branches = item.links.filter((link) => link.kind === 'branch')
  const pulls = item.links.filter((link) => link.kind === 'pullRequest')

  return (
    <aside className="detail" aria-label={`#${item.id}`}>
      <header className="detail-header">
        <Badge tone="muted">{item.type}</Badge>
        <span className="card-id">#{item.id}</span>
        <span className="detail-spacer" />
        <IconButton title={t('openItem', { id: item.id })} aria-label={t('openItem', { id: item.id })} onClick={() => void ui.openExternal(workItemUrl(scope.org, scope.project, item.id))}>
          <ExternalLink size={14} />
        </IconButton>
        <IconButton title={t('close')} aria-label={t('close')} onClick={onClose}>
          <X size={14} />
        </IconButton>
      </header>
      <div className="detail-body">
        <h2 className="detail-title">{item.title}</h2>
        <dl className="detail-facts">
          <dt>{t('state')}</dt>
          <dd>
            {item.state}
            {columnOf(item, board) && ` · ${columnOf(item, board)!.name}`}
          </dd>
          <dt>{t('assignee')}</dt>
          <dd>{item.assignedTo?.name ?? t('unassigned')}</dd>
        </dl>
        {item.tags.length > 0 && (
          <div className="card-footer">
            {item.tags.map((tag) => (
              <Badge key={tag} tone="accent">
                {tag}
              </Badge>
            ))}
          </div>
        )}
        {item.links.length > 0 && (
          <ul className="detail-links">
            {branches.map((link) => (
              <li key={`${link.repoId}/${link.name}`} className="link">
                <GitBranch size={12} />
                {link.name}
              </li>
            ))}
            {pulls.map((link) => (
              <PullLink key={`${link.repoId}/${link.name}`} client={client} org={scope.org} link={link} onReview={onReview} />
            ))}
          </ul>
        )}
        <p className="detail-description">{description || t('noDescription')}</p>
        {acceptance && (
          <>
            <h3 className="detail-section">{t('acceptance')}</h3>
            <p className="detail-description">{acceptance}</p>
          </>
        )}
      </div>
      <footer className="detail-footer">
        {pulls.length === 0 && <p className="note">{t('noPulls')}</p>}
        <p className="note">{t('startHint')}</p>
        <Button variant="primary" onClick={onStart}>
          <Play size={14} />
          {t('start')}
        </Button>
      </footer>
    </aside>
  )
}
