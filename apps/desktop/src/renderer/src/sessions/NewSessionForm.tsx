import { useState, type FormEvent } from 'react'
import { isSafeRef, type Repo } from '@mjolnir/core/browser'
import { describeError, useI18n } from '../i18n/I18nProvider'
import { Button } from '../ui/Button'
import { FormActions, FormError } from '../ui/fields'
import { BranchFields, matchingBranch } from './BranchFields'
import { useBranches } from './useBranches'

interface Props {
  repo: Repo
  fallbackBase: string
  onCreate(branch: string, base: string): Promise<void>
  onCancel(): void
}

export function NewSessionForm({ repo, fallbackBase, onCreate, onCancel }: Props) {
  const { t } = useI18n()
  const { branches, fetching, error: branchesError, refresh } = useBranches(repo.id)
  const [branch, setBranch] = useState('')
  const [base, setBase] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const name = branch.trim()
  const valid = isSafeRef(name)
  const selectedBase = base ?? branches?.defaultBase ?? fallbackBase
  const failure = error ?? branchesError

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!valid) return
    setBusy(true)
    setError(null)
    try {
      await onCreate(name, selectedBase)
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <form
      className="mt-1 mr-2 mb-2 ml-[26px] flex flex-col gap-2 rounded-md border border-line-strong bg-raised p-3"
      onSubmit={submit}
      onKeyDown={(event) => event.key === 'Escape' && onCancel()}
    >
      <BranchFields
        autoFocus
        branch={branch}
        base={selectedBase}
        branches={branches}
        fetching={fetching}
        onBranchChange={setBranch}
        onBaseChange={setBase}
        onRefresh={refresh}
      />
      {failure !== null && <FormError>{describeError(t, failure)}</FormError>}
      <FormActions>
        <Button variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" variant="primary" disabled={busy || !valid}>
          {busy ? t('newSession.creating') : matchingBranch(branches, branch) ? t('newSession.open') : t('newSession.create')}
        </Button>
      </FormActions>
    </form>
  )
}
