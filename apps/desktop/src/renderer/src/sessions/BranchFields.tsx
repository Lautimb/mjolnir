import { findBranch, isSafeRef, type BranchList } from '@mjolnir/core/browser'
import { useI18n } from '../i18n/I18nProvider'
import { Field, FormError, TextInput } from '../ui/fields'
import { BranchPicker } from './BranchPicker'

interface Props {
  branch: string
  base: string
  branches: BranchList | null
  fetching: boolean
  autoFocus?: boolean
  onBranchChange(branch: string): void
  onBaseChange(base: string): void
  onRefresh(): void
}

export function matchingBranch(branches: BranchList | null, branch: string) {
  const name = branch.trim()
  return branches && name ? findBranch(branches.refs, name) : undefined
}

export function BranchFields({ branch, base, branches, fetching, autoFocus, onBranchChange, onBaseChange, onRefresh }: Props) {
  const { t } = useI18n()
  const name = branch.trim()
  const match = matchingBranch(branches, branch)

  return (
    <>
      <Field label={t('newSession.branch')}>
        <TextInput
          autoFocus={autoFocus}
          placeholder={t('newSession.branchPlaceholder')}
          value={branch}
          onChange={(event) => onBranchChange(event.target.value)}
          spellCheck={false}
        />
      </Field>
      {name && !isSafeRef(name) && <FormError>{t('newSession.invalidBranch')}</FormError>}
      {match ? (
        <div className="text-sm text-muted">
          {match.remote ? t('newSession.existsRemote', { branch: match.name }) : t('newSession.existsLocal')}
        </div>
      ) : (
        <Field as="div" label={t('newSession.from')}>
          <BranchPicker list={branches} value={base} refreshing={fetching} onChange={onBaseChange} onRefresh={onRefresh} />
        </Field>
      )}
    </>
  )
}
