import type { Server } from '../types'

export type Proc = { pid: number; ppid: number; name: string; cmd: string; started: number }
export type Scan = { procs: Proc[]; ports: { pid: number; port: number }[] }

// shortcut: Windows only; add a ps + lsof scan when another OS needs it
export const SCAN_ARGV = ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$procs = @(Get-CimInstance -Query "SELECT ProcessId, ParentProcessId, Name, CommandLine, CreationDate FROM Win32_Process" | Where-Object { $_.CommandLine -and $_.CreationDate } | ForEach-Object {
  @{ pid = $_.ProcessId; ppid = $_.ParentProcessId; name = $_.Name; cmd = $_.CommandLine; started = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } })
$ports = @(netstat -ano -p TCP; netstat -ano -p TCPv6) | ForEach-Object {
  if ($_ -match '^\\s*TCP\\s+\\S+:(\\d+)\\s+\\S+:0\\s+\\S+\\s+(\\d+)\\s*$') { @{ port = [int]$Matches[1]; pid = [int]$Matches[2] } } }
@{ procs = $procs; ports = @($ports) } | ConvertTo-Json -Depth 4 -Compress`]

export const stopArgv = (s: Server) => ['taskkill.exe', '/F', '/T', ...s.pids.flatMap(pid => ['/PID', String(pid)])]

const norm = (s: string) => s.replace(/[\\/]+/g, '/').toLowerCase()
const SHELL = /^(cmd|powershell|pwsh|bash|sh|conhost|claude|code)\.exe$/i
const TEST_RUNNER = /node_modules\/(\.bin\/\.\.\/)?(vitest|tinypool|jest[\w-]*|playwright[\w-]*|@playwright)\//
const PACKAGE_RUNNER = /\/(npm|npx|yarn|pnpm)(-cli)?\.c?js\b/
// A watcher counts even with no port: starting up, or waiting after a crash.
const WATCHER = /\/nodemon\.js\b|\/vite\.js\b(?!"?\s+(build|optimize)\b)/

/** The dev servers of these worktrees, one per process tree that can be stopped alone. */
export function findServers(worktrees: string[], { procs, ports }: Scan): Server[] {
  const byPid = new Map(procs.map(p => [p.pid, p]))
  // Windows reuses pids: a "parent" younger than its child is some other process.
  const parentOf = (p: Proc) => {
    const up = byPid.get(p.ppid)
    return up && up.pid !== p.pid && up.started <= p.started ? up : undefined
  }
  const roots = worktrees.map(path => ({ path, key: norm(path) + '/' })).sort((a, b) => b.key.length - a.key.length)
  // shortcut: a process is placed by a path in its command line; a bare `node index.js` shows none and is not listed
  const placeOf = (p: Proc) => {
    if (SHELL.test(p.name)) return undefined
    const cmd = norm(p.cmd)
    const root = roots.find(r => cmd.includes(r.key))
    if (!root) return undefined
    const rest = cmd.slice(cmd.indexOf(root.key) + root.key.length)
    const first = rest.split('/')[0] ?? ''
    return { worktree: root.path, folder: rest.includes('/') && first !== 'node_modules' ? first : '(root)' }
  }
  const isRunner = (p: Proc) =>
    /^cmd\.exe$/i.test(p.name) ? /\s\/d \/s \/c\s/i.test(p.cmd) : PACKAGE_RUNNER.test(norm(p.cmd))
  const listening = new Set(ports.map(p => p.pid))
  const found = new Map<number, Server>()

  for (const p of procs) {
    const place = placeOf(p)
    const cmd = norm(p.cmd)
    if (!place || TEST_RUNNER.test(cmd) || !(listening.has(p.pid) || WATCHER.test(cmd))) continue
    // Climb to what started it (npm, nodemon), or stopping would leave a watcher behind.
    let top = p
    for (let up = parentOf(p); up; up = parentOf(up)) {
      const at = placeOf(up)
      const isSamePackage = at?.worktree === place.worktree && at.folder === place.folder && !TEST_RUNNER.test(norm(up.cmd))
      if (!isRunner(up) && !isSamePackage) break
      top = up
    }
    let isTest = false
    for (let up = parentOf(top); up; up = parentOf(up)) if (TEST_RUNNER.test(norm(up.cmd))) isTest = true
    found.set(top.pid, { pid: top.pid, started: top.started, ...place, ports: [], isTest, pids: [] })
  }

  const children = new Map<Proc, Proc[]>()
  for (const p of procs) {
    const up = parentOf(p)
    if (up) children.set(up, [...(children.get(up) ?? []), p])
  }
  for (const s of found.values()) {
    const tree = [byPid.get(s.pid)!]
    for (const p of tree) tree.push(...(children.get(p) ?? []))
    s.pids = tree.map(p => p.pid)
    s.ports = [...new Set(ports.filter(p => s.pids.includes(p.pid)).map(p => p.port))].sort((a, b) => a - b)
  }
  const all = [...found.values()]
  return all
    .filter(s => !all.some(o => o !== s && o.pids.includes(s.pid)))
    .sort((a, b) => worktrees.indexOf(a.worktree) - worktrees.indexOf(b.worktree) || a.folder.localeCompare(b.folder) || a.pid - b.pid)
}
