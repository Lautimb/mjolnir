import type { Services } from '.'
import { handle, listen } from './handle'
import { defaultMode, id, repoMode, repoRef } from '../schemas'

export function registerInboxIpc({ inbox }: Services): void {
  handle('inbox:state', [], () => inbox.state())
  handle('inbox:repos', [], () => inbox.repos())
  listen('inbox:check', [], () => void inbox.check(true))
  listen('inbox:markRead', [id.nullable()], (item) => inbox.markRead(item))
  listen('inbox:setFallback', [defaultMode], (mode) => inbox.setFallback(mode))
  listen('inbox:setRepoMode', [repoRef, repoMode.nullable()], (repo, mode) => inbox.setRepoMode(repo, mode))
}
