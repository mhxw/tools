import type { Language, MessageKey } from './i18n'

export type ToolId =
  | 'home'
  | 'address'
  | 'tx'
  | 'domain'
  | 'safe'
  | 'stack'
  | 'diff'
  | 'flowchart'
  | 'swap'
  | 'position'
  | 'ccip'
  | 'approvals'
  | 'guide'
export type TopLevelToolId =
  | 'home'
  | 'eip7702'
  | 'domain'
  | 'safe'
  | 'stack'
  | 'diff'
  | 'flowchart'
  | 'swap'
  | 'position'
  | 'ccip'
  | 'approvals'
export type Eip7702ToolId = 'address' | 'tx' | 'guide'
export type ReadyToolId =
  | 'eip7702'
  | 'domain'
  | 'safe'
  | 'stack'
  | 'diff'
  | 'flowchart'
  | 'swap'
  | 'position'
  | 'ccip'
  | 'approvals'

type ToolBase = {
  icon: string
  title: MessageKey
  description: MessageKey
  tag: MessageKey
}

export type ReadyTool = ToolBase & {
  id: ReadyToolId
  status: 'ready'
  path: string
}

export type ComingTool = ToolBase & {
  id: string
  status: 'coming'
}

export type ToolDefinition = ReadyTool | ComingTool

/**
 * Top-level toolbox modules. EIP-7702 owns its own sub-tools (checker,
 * transaction inspector, revoke guide); they are not separate top-level
 * modules.
 */
export const TOP_LEVEL_TOOLS: ToolDefinition[] = [
  {
    id: 'eip7702',
    status: 'ready',
    icon: '7702',
    title: 'tool.eip7702Title',
    description: 'tool.eip7702Desc',
    tag: 'tool.eip7702Tag',
    path: '/eip7702',
  },
  {
    id: 'domain',
    status: 'ready',
    icon: 'DNS',
    title: 'tool.domainTitle',
    description: 'tool.domainDesc',
    tag: 'tool.domainTag',
    path: '/domain',
  },
  {
    id: 'safe',
    status: 'ready',
    icon: 'SAFE',
    title: 'tool.safeTitle',
    description: 'tool.safeDesc',
    tag: 'tool.safeTag',
    path: '/safe',
  },
  {
    id: 'stack',
    status: 'ready',
    icon: 'STACK',
    title: 'tool.stackTitle',
    description: 'tool.stackDesc',
    tag: 'tool.stackTag',
    path: '/stack',
  },
  {
    id: 'diff',
    status: 'ready',
    icon: 'DIFF',
    title: 'tool.diffTitle',
    description: 'tool.diffDesc',
    tag: 'tool.diffTag',
    path: '/diff',
  },
  {
    id: 'flowchart',
    status: 'ready',
    icon: 'FLOW',
    title: 'tool.flowTitle',
    description: 'tool.flowDesc',
    tag: 'tool.flowTag',
    path: '/flowchart',
  },
  {
    id: 'swap',
    status: 'ready',
    icon: 'SWAP',
    title: 'tool.swapTitle',
    description: 'tool.swapDesc',
    tag: 'tool.swapTag',
    path: '/swap',
  },
  {
    id: 'position',
    status: 'ready',
    icon: 'LP',
    title: 'tool.positionTitle',
    description: 'tool.positionDesc',
    tag: 'tool.positionTag',
    path: '/position',
  },
  {
    id: 'ccip',
    status: 'ready',
    icon: 'CCIP',
    title: 'tool.ccipTitle',
    description: 'tool.ccipDesc',
    tag: 'tool.ccipTag',
    path: '/ccip',
  },
  {
    id: 'approvals',
    status: 'ready',
    icon: 'ALLOW',
    title: 'tool.approvalsTitle',
    description: 'tool.approvalsDesc',
    tag: 'tool.approvalsTag',
    path: '/approvals',
  },
]

export const EIP7702_SUB_TOOLS: Array<{
  id: Eip7702ToolId
  path: string
  label: MessageKey
}> = [
  { id: 'address', path: '/eip7702', label: 'app.navAddress' },
  { id: 'tx', path: '/eip7702/tx', label: 'app.navTx' },
  { id: 'guide', path: '/eip7702/metamask', label: 'app.navGuide' },
]

export const TOOL_PATHS: Record<ToolId, string> = {
  home: '/',
  address: '/eip7702',
  tx: '/eip7702/tx',
  domain: '/domain',
  safe: '/safe',
  stack: '/stack',
  diff: '/diff',
  flowchart: '/flowchart',
  swap: '/swap',
  position: '/position',
  ccip: '/ccip',
  approvals: '/approvals',
  guide: '/eip7702/metamask',
}

export function toolFromPath(pathname: string): ToolId {
  const path = pathname.replace(/\/+$/, '') || '/'

  if (path === '/eip7702/tx') return 'tx'
  if (path === '/eip7702/metamask') return 'guide'
  if (path === '/eip7702') return 'address'
  if (path === '/domain') return 'domain'
  if (path === '/safe') return 'safe'
  if (path === '/stack') return 'stack'
  if (path === '/diff') return 'diff'
  if (path === '/flowchart') return 'flowchart'
  if (path === '/swap') return 'swap'
  if (path === '/position') return 'position'
  if (path === '/ccip') return 'ccip'
  if (path === '/approvals') return 'approvals'
  return 'home'
}

export function topLevelFromPath(pathname: string): TopLevelToolId {
  const path = stripLocale(pathname)

  if (path === '/domain' || path.startsWith('/domain/')) return 'domain'
  if (path === '/safe' || path.startsWith('/safe/')) return 'safe'
  if (path === '/stack' || path.startsWith('/stack/')) return 'stack'
  if (path === '/diff' || path.startsWith('/diff/')) return 'diff'
  if (path === '/flowchart' || path.startsWith('/flowchart/'))
    return 'flowchart'
  if (path === '/swap' || path.startsWith('/swap/')) return 'swap'
  if (path === '/position' || path.startsWith('/position/')) return 'position'
  if (path === '/ccip' || path.startsWith('/ccip/')) return 'ccip'
  if (path === '/approvals' || path.startsWith('/approvals/')) return 'approvals'
  if (path === '/eip7702' || path.startsWith('/eip7702/')) return 'eip7702'
  return 'home'
}

export function localePath(lang: Language, path: string) {
  if (lang !== 'zh') return path
  return path === '/' ? '/zh' : `/zh${path}`
}

export function stripLocale(pathname: string) {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (path === '/zh') return '/'
  if (path.startsWith('/zh/')) return path.slice(3)
  return path
}
