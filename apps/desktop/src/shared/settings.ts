import type { LanguagePreference } from './locales'

export const LAUNCH_AGENTS = ['claude', 'opencode', 'none'] as const

export type LaunchAgent = (typeof LAUNCH_AGENTS)[number]

/** Agent that opencode starts with for each kind of launch; null leaves the choice to opencode. */
export type OpencodeAgents = Record<'task' | 'review', string | null>

export interface Settings {
  language: LanguagePreference
  panelPosition: 'left' | 'right'
  zoom: number
  terminalCursorStyle: 'block' | 'bar' | 'underline'
  terminalCursorBlink: boolean
  terminalFontSize: number
  diffSideBySide: boolean
  diffTree: boolean
  hiddenPluginViews: string[]
  launchAgent: LaunchAgent
  notifyInbox: boolean
  opencodeAgents: OpencodeAgents
}

export const DEFAULT_SETTINGS: Settings = {
  language: 'system',
  panelPosition: 'left',
  zoom: 1,
  terminalCursorStyle: 'bar',
  terminalCursorBlink: true,
  terminalFontSize: 13,
  diffSideBySide: true,
  diffTree: true,
  hiddenPluginViews: [],
  launchAgent: 'claude',
  notifyInbox: true,
  opencodeAgents: { task: null, review: null },
}

export const TERMINAL_FONT_SIZE = { min: 8, max: 32, default: DEFAULT_SETTINGS.terminalFontSize }

export const TITLEBAR_HEIGHT = 36
