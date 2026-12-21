export type SessionMeta = {
  id: string
  project: string
  mtime: number
  size: number
  title: string
  prompt: string
  cwd: string
  msgs: number
  first: string
}
export type SearchHit = { id: string; hits: number; snips: { role: string; text: string }[] }
export type ViewMsg = { role: string; ts: string; text: string }
export type View = { id: string; total: number; msgs: ViewMsg[] }

declare module 'claude-code' {
  interface PluginState {
    'session-finder': {
      sessions: Shaped<SessionMeta[]>
      hits: Shaped<SearchHit[] | null>
      query: Shaped<string>
      view: Shaped<View | null>
      status: Shaped<string>
    }
  }
}
