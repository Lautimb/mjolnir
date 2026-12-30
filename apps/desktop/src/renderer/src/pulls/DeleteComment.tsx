import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useI18n } from '../i18n/I18nProvider'
import { IconButton } from '../ui/Button'

export function DeleteComment({ onDelete }: { onDelete(): Promise<void> }) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)

  const remove = async () => {
    if (!confirm(t('pulls.threads.confirmDelete'))) return
    setBusy(true)
    await onDelete()
    setBusy(false)
  }

  return (
    <IconButton danger small className="ml-auto" disabled={busy} title={t('pulls.threads.delete')} aria-label={t('pulls.threads.delete')} onClick={() => void remove()}>
      <Trash2 size={13} />
    </IconButton>
  )
}
