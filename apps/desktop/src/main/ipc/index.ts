import type { Accounts } from '../accounts'
import type { AgentStatusFiles } from '../agent-status'
import type { Environment } from '../environment'
import type { Inbox } from '../inbox'
import type { PluginCatalog } from '../plugins/catalog'
import type { PluginPorts } from '../plugins/ports'
import type { PluginRegistry } from '../plugins/registry'
import type { PtyManager } from '../pty'
import type { Pulls } from '../pulls'
import type { Store } from '../store'
import type { Updater } from '../updater'
import type { MainWindow } from '../window'
import type { Workspace } from '../workspace'
import { registerAccountsIpc } from './accounts'
import { registerInboxIpc } from './inbox'
import { registerPluginsIpc } from './plugins'
import { registerPullsIpc } from './pulls'
import { registerTerminalsIpc } from './terminals'
import { registerUpdatesIpc } from './updates'
import { registerWindowIpc } from './window'
import { registerWorkspaceIpc } from './workspace'

export interface Services {
  environment: Environment
  window: MainWindow
  store: Store
  workspace: Workspace
  accounts: Accounts
  pulls: Pulls
  inbox: Inbox
  terminals: PtyManager
  agentStatus: AgentStatusFiles
  plugins: PluginRegistry
  pluginCatalog: PluginCatalog
  pluginPorts: PluginPorts
  updater: Updater
}

export function registerIpc(services: Services): void {
  registerWindowIpc(services)
  registerWorkspaceIpc(services)
  registerTerminalsIpc(services)
  registerAccountsIpc(services)
  registerPullsIpc(services)
  registerInboxIpc(services)
  registerPluginsIpc(services)
  registerUpdatesIpc(services)
}
