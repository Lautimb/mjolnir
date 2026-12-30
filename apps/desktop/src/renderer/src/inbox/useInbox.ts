import { useEffect, useRef, useState } from 'react'
import type { InboxItem, InboxState } from '../../../shared/inbox'
import { useI18n } from '../i18n/I18nProvider'

const SUMMARY_TAG = 'mjolnir:inbox'
const MAX_SEPARATE = 3

interface Options {
  notify: boolean
  onOpen(item: InboxItem): void
  onOpenInbox(): void
}

export function useInbox(options: Options): InboxState | null {
  const { t } = useI18n()
  const [state, setState] = useState<InboxState | null>(null)
  const latest = useRef({ ...options, state, t })
  latest.current = { ...options, state, t }

  useEffect(() => {
    const { inbox, window: shell } = window.mjolnir
    void inbox.state().then(setState)
    const unsubscribe = [
      inbox.onChange(setState),
      inbox.onArrived((items) => {
        const { notify, t: translate } = latest.current
        if (!notify) return
        if (items.length > MAX_SEPARATE) return shell.notify(SUMMARY_TAG, translate('inbox.title'), translate('inbox.notify.many', { count: items.length }))
        for (const item of items) {
          const title = translate(`inbox.kinds.${item.kind}`, { author: item.actor.login }).slice(0, 200)
          shell.notify(item.id, title, `${item.repo.name} #${item.number}: ${item.title}`.slice(0, 500))
        }
      }),
      shell.onNotificationClick((tag) => {
        if (tag === SUMMARY_TAG) return latest.current.onOpenInbox()
        const item = latest.current.state?.items.find((candidate) => candidate.id === tag)
        if (item) latest.current.onOpen(item)
      }),
    ]
    return () => unsubscribe.forEach((stop) => stop())
  }, [])

  return state
}

export function unreadCount(state: InboxState | null): number {
  return state?.items.filter((item) => !item.read).length ?? 0
}
