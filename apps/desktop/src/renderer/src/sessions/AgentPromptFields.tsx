import type { LaunchAgent } from '../../../shared/settings'
import { useI18n } from '../i18n/I18nProvider'
import { AGENTS } from '../terminals/model'
import { Field, Select, TextArea } from '../ui/fields'
import { Segmented } from '../ui/Segmented'

interface Props {
  agent: LaunchAgent
  onAgentChange(agent: LaunchAgent): void
  opencodeAgents: string[] | null
  opencodeAgent: string | null
  onOpencodeAgentChange(agent: string | null): void
  prompt: string
  edited: boolean
  loading: boolean
  onPromptChange(prompt: string | null): void
}

export function AgentPromptFields({ agent, onAgentChange, opencodeAgents, opencodeAgent, onOpencodeAgentChange, prompt, edited, loading, onPromptChange }: Props) {
  const { t } = useI18n()
  return (
    <>
      <Field as="div" label={t('newSession.agent')}>
        <Segmented
          className="self-start"
          value={agent}
          options={[...AGENTS.map(({ id, label }) => ({ value: id, label })), { value: 'none', label: t('newSession.noAgent') }]}
          onChange={onAgentChange}
        />
      </Field>
      {agent === 'opencode' && opencodeAgents?.length !== 0 && (
        <Field label={t('newSession.opencodeAgent')}>
          <Select value={opencodeAgent ?? ''} disabled={opencodeAgents === null} onChange={(event) => onOpencodeAgentChange(event.target.value || null)}>
            <option value="">{opencodeAgents === null ? t('newSession.loadingAgents') : t('newSession.opencodeDefault')}</option>
            {opencodeAgents?.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {agent !== 'none' && (
        <>
          <Field
            as="div"
            label={
              <span className="flex items-center justify-between">
                {t('newSession.prompt')}
                {edited && (
                  <button type="button" className="text-accent hover:underline" onClick={() => onPromptChange(null)}>
                    {t('newSession.resetPrompt')}
                  </button>
                )}
              </span>
            }
          >
            <TextArea
              rows={10}
              aria-label={t('newSession.prompt')}
              className="text-sm"
              value={prompt}
              disabled={loading}
              onChange={(event) => onPromptChange(event.target.value)}
            />
          </Field>
          <div className="text-xs text-subtle">{t('newSession.promptReview')}</div>
        </>
      )}
    </>
  )
}
