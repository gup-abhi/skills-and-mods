import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { SearchHit, SessionMeta, View } from '../types'

const PANE = 'session-finder'
const sessions = atom({ plugin: 'session-finder', key: 'sessions' } as const, [] as SessionMeta[], { shape: 'sessions-1' })
const hits = atom({ plugin: 'session-finder', key: 'hits' } as const, null as SearchHit[] | null, { shape: 'hits-1' })
const query = atom({ plugin: 'session-finder', key: 'query' } as const, '', { shape: 'query-1' })
const view = atom({ plugin: 'session-finder', key: 'view' } as const, null as View | null, { shape: 'view-1' })
const status = atom({ plugin: 'session-finder', key: 'status' } as const, '', { shape: 'status-1' })

// Runs hooks/helper.cjs with node: one process reads the transcripts so the 4 MiB fs read cap never bites.
async function helper($: any, mode: string, arg = ''): Promise<any> {
  const env = await $.process.hookEnv()
  const cache = (env.CLAUDE_PLUGIN_DATA ?? '') + '/index.json'
  // shortcut: needs node on PATH; ship a binary if a machine lacks it
  const r = await $.process.run(['node', $.plugin.root + '/hooks/helper.cjs', mode, arg, cache], { timeoutMs: 180_000 })
  if (r.exitCode !== 0) throw new Error((r.stderr || 'helper exit ' + r.exitCode).trim().slice(0, 300))
  return JSON.parse(r.stdout)
}

const setStatus = ($: any, s: string) => update($, status, () => s)

async function load($: any) {
  await setStatus($, 'Scanning sessions…')
  try {
    const list: SessionMeta[] = await helper($, 'list')
    await update($, sessions, () => list)
    await setStatus($, list.length + ' sessions · type to filter, Enter = full-text search')
  } catch (err) {
    await setStatus($, "Can't list sessions: " + (err as Error).message)
  }
}

async function search($: any, q: string) {
  const text = q.trim()
  await update($, query, () => q)
  await update($, view, () => null)
  if (!text) {
    await update($, hits, () => null)
    return load($)
  }
  await setStatus($, 'Searching every transcript for "' + text + '"…')
  try {
    const found: SearchHit[] = await helper($, 'search', text)
    await update($, hits, () => found)
    await setStatus($, found.length + ' sessions contain "' + text + '"')
  } catch (err) {
    await setStatus($, 'Search failed: ' + (err as Error).message)
  }
}

async function openSession($: any, id: string) {
  await setStatus($, 'Loading session…')
  try {
    const v = await helper($, 'view', id)
    if (v.error) return setStatus($, v.error)
    await update($, view, () => ({ id, total: v.total, msgs: v.msgs }))
    await setStatus($, '')
  } catch (err) {
    await setStatus($, "Can't read session: " + (err as Error).message)
  }
}

async function resumeHere($: any, s: SessionMeta) {
  try {
    const r = await $.session.load({ id: s.id })
    if (r.skip) return setStatus($, 'Resume refused: ' + r.skip)
    await $.ui.close(PANE)
  } catch (err) {
    await setStatus($, 'Resume here failed (' + (err as Error).message + '). Sessions of another folder open in a new terminal.')
  }
}

async function resumeInTerminal($: any, s: SessionMeta) {
  if (!/^[0-9a-f-]{36}$/.test(s.id)) return setStatus($, 'Bad session id')
  const cwd = (s.cwd || '~').replace(/'/g, "''")
  // shortcut: Windows only (PowerShell Start-Process); add osascript/x-terminal-emulator for other OSes when needed
  const r = await $.process.run(['powershell.exe', '-NoProfile', '-Command',
    "Start-Process powershell -WorkingDirectory '" + cwd + "' -ArgumentList '-NoExit','-Command','claude --resume " + s.id + "'"])
  await setStatus($, r.exitCode === 0 ? 'Opened a new terminal: claude --resume ' + s.id : 'Terminal failed: ' + r.stderr.slice(0, 200))
}

const resumeCmd = (s: SessionMeta) => (s.cwd ? 'cd "' + s.cwd + '"; ' : '') + 'claude --resume ' + s.id
const folder = (s: SessionMeta) => (s.cwd ? s.cwd.split(/[\\/]/).filter(Boolean).pop() : s.project) ?? s.project
const label = (s: SessionMeta) => (s.title || s.prompt || '(untitled)').replace(/\s+/g, ' ')
const when = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ')

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'sessions', description: 'Search Claude Code sessions on this machine; /sessions <text> searches transcripts' })
    return next(e)
  })

  on('command.run', { command: 'sessions' }, async ($, e) => {
    await $.ui.open({ id: PANE, title: 'Sessions', focus: true, closeOnEscape: true })
    if (e.args.trim()) void search($, e.args)
    else void load($)
    return { text: 'Sessions pane opened.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const [list, found, q, v, st] = await Promise.all([read($, sessions), read($, hits), read($, query), read($, view), read($, status)])

    if (v) {
      const s = list.find(x => x.id === v.id)
      if (s) {
        return (
          <Box flexDirection="column" gap={1}>
            <Box flexDirection="column">
              <Text bold wrap="truncate">{label(s)}</Text>
              <Text dimColor wrap="truncate">{(s.cwd || s.project) + ' · ' + s.id}</Text>
            </Box>
            <Box flexDirection="row" gap={1} flexWrap="wrap">
              <Button key="back" onPress={() => update($, view, () => null)}>Back</Button>
              <Button key="here" onPress={() => resumeHere($, s)}>Resume here</Button>
              <Button key="term" onPress={() => resumeInTerminal($, s)}>Resume in new terminal</Button>
              <Button key="copy" onPress={p => $.ui.copy({ text: resumeCmd(s), surface: p.surface })}>Copy command</Button>
            </Box>
            {st ? <Text dimColor>{st}</Text> : null}
            <Box flexDirection="column" overflowY="scroll">
              {v.total > v.msgs.length ? <Text dimColor>{'Last ' + v.msgs.length + ' of ' + v.total + ' messages'}</Text> : null}
              {v.msgs.map((m, i) => (
                <Box key={'m' + i} flexDirection="column" marginTop={1}>
                  <Text color={m.role === 'user' ? 'claude' : undefined} bold>{m.role === 'user' ? 'You' : 'Claude'}</Text>
                  <Text>{m.text}</Text>
                </Box>
              ))}
            </Box>
          </Box>
        )
      }
    }

    const filter = q.trim().toLowerCase()
    const byId = new Map((found ?? []).map(h => [h.id, h]))
    const rows = found
      ? list.filter(s => byId.has(s.id))
      : filter
        ? list.filter(s => [s.title, s.prompt, s.cwd, s.project, s.id].join(' ').toLowerCase().includes(filter))
        : list
    return (
      <Box flexDirection="column" gap={1}>
        <Input key="q" placeholder="Filter, or Enter to search transcripts" value={q} autoFocus submitLabel="search"
          onInput={value => { void update($, query, () => value); if (found) void update($, hits, () => null) }}
          onSubmit={value => search($, value)} />
        {st ? <Text dimColor>{st}</Text> : null}
        <Box flexDirection="column" overflowY="scroll">
          {rows.length === 0 ? <Text dimColor>{found ? 'No session contains that text.' : 'No sessions match.'}</Text> : null}
          {rows.slice(0, 200).map(s => {
            const hit = byId.get(s.id)
            return (
              <Button key={s.id} onPress={() => openSession($, s.id)}>
                <Box flexDirection="column">
                  <Text bold wrap="truncate">{label(s)}</Text>
                  <Text dimColor wrap="truncate">{folder(s) + ' · ' + when(s.mtime) + ' · ' + s.msgs + ' msgs' + (hit ? ' · ' + hit.hits + ' hits' : '')}</Text>
                  {hit ? hit.snips.map(sn => <Text dimColor wrap="truncate">{'  ' + sn.text}</Text>) : null}
                </Box>
              </Button>
            )
          })}
        </Box>
      </Box>
    )
  })
}
