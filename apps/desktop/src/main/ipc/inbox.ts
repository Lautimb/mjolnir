import type { Services } from '.'
import { handle, listen } from './handle'
import { flag, id, repoRef } from '../schemas'

export function registerInboxIpc({ inbox }: Services): void {
  handle('inbox:state', [], () => inbox.state())
  handle('inbox:repos', [], () => inbox.repos())
  handle('inbox:preview', [id], (item) => inbox.preview(item))
  listen('inbox:check', [], () => void inbox.check(true))
  listen('inbox:markRead', [id.nullable()], (item) => inbox.markRead(item))
  listen('inbox:dismiss', [id], (item) => inbox.dismiss(item))
  listen('inbox:follow', [repoRef, flag], (repo, followed) => inbox.follow(repo, followed))
}
