import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Server } from '../types'
import { SCAN_ARGV, findServers, stopArgv } from './scan'
import type { Scan } from './scan'

const PANE = 'dev-servers'
const servers = atom({ plugin: 'dev-servers', key: 'servers' } as const, [] as Server[], { shape: 'servers-1' })
const branches = atom({ plugin: 'dev-servers', key: 'branches' } as const, {} as Record<string, string>, { shape: 'branches-1' })
const stopping = atom({ plugin: 'dev-servers', key: 'stopping' } as const, [] as number[], { shape: 'stopping-1' })
const status = atom({ plugin: 'dev-servers', key: 'status' } as const, '', { shape: 'status-1' })

const nameOf = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path
const labelOf = (s: Server) => nameOf(s.worktree) + ' ' + s.folder
const isSame = (a: Server) => (b: Server) => a.pid === b.pid && a.started === b.started
const age = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60_000))
  return m < 60 ? m + 'm' : m < 1440 ? Math.floor(m / 60) + 'h' + (m % 60) + 'm' : Math.floor(m / 1440) + 'd'
}
const setStatus = ($: EngineInterface, text: string) => update($, status, () => text)

async function scan($: EngineInterface): Promise<Scan> {
  const ran = await $.process.run(SCAN_ARGV)
  if (ran.exitCode !== 0) throw new Error(ran.stderr.trim().slice(0, 300) || 'process scan failed')
  return JSON.parse(ran.stdout)
}

async function refresh($: EngineInterface): Promise<Scan> {
  const git = await $.process.run(['git', 'worktree', 'list', '--porcelain'], { cwd: await $.session.root() })
  if (git.exitCode !== 0) throw new Error('not a git repo')
  const names: Record<string, string> = {}
  let path = ''
  for (const line of git.stdout.split(/\r?\n/)) {
    if (line.startsWith('worktree ')) names[(path = line.slice(9))] = 'detached'
    if (line.startsWith('branch ')) names[path] = line.slice(7).replace('refs/heads/', '')
  }
  const seen = await scan($)
  await update($, branches, () => names)
  await update($, servers, () => findServers(Object.keys(names), seen))
  return seen
}

async function show($: EngineInterface) {
  await setStatus($, 'Scanning processes…')
  try {
    await refresh($)
    await setStatus($, '')
  } catch (err) {
    await setStatus($, "Can't list servers: " + (err as Error).message)
  }
}

async function stop($: EngineInterface, target: Server) {
  if ((await read($, stopping)).includes(target.pid)) return
  await update($, stopping, list => [...list, target.pid])
  await setStatus($, 'Stopping ' + labelOf(target) + '…')
  try {
    // Rescan first: the drawn row can be stale, and its pid someone else's by now.
    const before = await refresh($)
    const live = (await read($, servers)).find(isSame(target))
    if (!live) return await setStatus($, labelOf(target) + ' had already stopped')
    const killed = await $.process.run(stopArgv(live))
    // taskkill also exits non-zero for a child that died with its parent, so look instead.
    const after = await refresh($)
    const left = after.procs.filter(p =>
      live.pids.includes(p.pid) && before.procs.some(b => b.pid === p.pid && b.started === p.started))
    await setStatus($, left.length === 0
      ? 'Stopped ' + labelOf(live)
      : 'Still running: pid ' + left.map(p => p.pid).join(', ') + ' ' + killed.stderr.trim().slice(0, 200))
  } catch (err) {
    await setStatus($, 'Stop failed: ' + (err as Error).message)
  } finally {
    await update($, stopping, list => list.filter(pid => pid !== target.pid))
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'servers', description: "Show this repo's running servers and clients, all worktrees, with a Stop button each" })
    let isBusy = false
    // A scan takes about 5 s of PowerShell, so not more often, and only while the pane shows.
    $.clock.every(15_000, async () => {
      if (isBusy) return
      isBusy = true
      try {
        if ((await $.ui.panes()).some(p => p.id === PANE && p.isShown)) await refresh($)
      } catch (err) {
        await setStatus($, "Can't list servers: " + (err as Error).message)
      } finally {
        isBusy = false
      }
    })
    return next(e)
  })

  on('command.run', { command: 'servers' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Servers', focus: true, closeOnEscape: true })
    void show($)
    return { text: 'Servers pane opened.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const [list, names, busy, st] = await Promise.all([read($, servers), read($, branches), read($, stopping), read($, status)])
    const now = Date.now()

    return (
      <Box flexDirection="column" gap={1}>
        {/* Presses never await: a scan outlasts the 10 s a press may take. */}
        <Box flexDirection="row" gap={1}>
          <Text bold>{list.length + ' running'}</Text>
          <Button key="refresh" onPress={() => { void show($) }}>Refresh</Button>
        </Box>
        {st ? <Text dimColor>{st}</Text> : null}
        <Box flexDirection="column" gap={1} overflowY="scroll">
          {list.length === 0 && !st ? <Text dimColor>No servers or clients running.</Text> : null}
          {[...new Set(list.map(s => s.worktree))].map(worktree => (
            <Box key={worktree} flexDirection="column">
              <Text bold wrap="truncate">{nameOf(worktree)}</Text>
              <Text dimColor wrap="truncate">{names[worktree] ?? ''}</Text>
              {list.filter(s => s.worktree === worktree).map(s => (
                <Box key={'row' + s.pid} flexDirection="row" gap={1}>
                  <Button key={'stop' + s.pid} onPress={() => { void stop($, s) }}>{busy.includes(s.pid) ? 'Stopping…' : 'Stop'}</Button>
                  <Text wrap="truncate">
                    {s.folder + ' ' + (s.ports.length ? s.ports.map(p => ':' + p).join(' ') : '(no port)') + (s.isTest ? ' · test run' : '') + ' · ' + age(now - s.started)}
                  </Text>
                </Box>
              ))}
            </Box>
          ))}
        </Box>
      </Box>
    )
  })
}
