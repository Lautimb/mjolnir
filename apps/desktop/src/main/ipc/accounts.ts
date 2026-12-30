import type { Services } from '.'
import { handle, listen } from './handle'
import { id, label, token } from '../schemas'

export function registerAccountsIpc({ accounts, inbox }: Services): void {
  const refreshInbox = async <T>(change: Promise<T>): Promise<T> => {
    const result = await change
    void inbox.check(true)
    return result
  }

  handle('accounts:providers', [], () => accounts.providers())
  handle('accounts:list', [], () => accounts.list())
  handle('accounts:connectCli', [id], (provider) => refreshInbox(accounts.connectCli(provider)))
  handle('accounts:connectToken', [id, token], (provider, secret) => refreshInbox(accounts.connectToken(provider, secret)))
  handle('accounts:startDeviceFlow', [id], (provider) => accounts.startDeviceFlow(provider))
  handle('accounts:finishDeviceFlow', [id], (provider) => refreshInbox(accounts.finishDeviceFlow(provider)))
  listen('accounts:cancelDeviceFlow', [id], (provider) => accounts.cancelDeviceFlow(provider))
  handle('accounts:disconnect', [id, label], (provider, host) => refreshInbox(Promise.resolve(accounts.disconnect(provider, host))))
}
