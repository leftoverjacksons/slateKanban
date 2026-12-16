// Public clients. Bind each ID to exactly one callback. Never follow a user-supplied URL.
export const clients = {
  claude: { name: 'Claude', callback: 'https://claude.ai/api/mcp/auth_callback' },
  chatgpt: { name: 'ChatGPT', callback: 'https://chatgpt.com/connector_platform_oauth_redirect' },
} as const
export type ClientId = keyof typeof clients
export function isClient(id: unknown): id is ClientId {
  return id === 'claude' || id === 'chatgpt'
}
export const endpoint = 'https://irprpgjkgxmltyarwrjh.supabase.co/functions/v1/slate-mcp'
export const appUrl = 'https://leftoverjacksons.github.io/slateKanban/'
export const challengePattern = /^[A-Za-z0-9_-]{43}$/
