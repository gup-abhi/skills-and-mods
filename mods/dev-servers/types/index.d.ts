export type Server = {
  pid: number
  started: number
  worktree: string
  folder: string
  ports: number[]
  isTest: boolean
  pids: number[]
}

declare module 'claude-code' {
  interface PluginState {
    'dev-servers': {
      servers: Shaped<Server[]>
      branches: Shaped<Record<string, string>>
      stopping: Shaped<number[]>
      status: Shaped<string>
    }
  }
}
