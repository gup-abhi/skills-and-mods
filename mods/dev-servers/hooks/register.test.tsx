import { expect, test } from 'claude-code/testing'
import { findServers } from './scan'
import type { Proc } from './scan'

const MAIN = 'C:/code/app'
const WT = 'C:/code/app-T-1'
const node = (pid: number, ppid: number, cmd: string, started = pid): Proc => ({ pid, ppid, name: 'node.exe', cmd, started })
const cmd = (pid: number, ppid: number, line: string): Proc => ({ pid, ppid, name: 'cmd.exe', cmd: 'C:\\Windows\\system32\\cmd.exe /d /s /c ' + line, started: pid })
const NPM = 'node.exe C:\\nodejs/node_modules/npm/bin/npm-cli.js run server'
const bin = (root: string, pkg: string, js: string) => '"node" "' + root.replace(/\//g, '\\') + '\\' + pkg + '\\node_modules\\.bin\\\\..\\' + js + '"'

const SERVER = [
  { pid: 1, ppid: 0, name: 'powershell.exe', cmd: 'powershell.exe', started: 1 },
  node(10, 1, NPM), cmd(11, 10, 'nodemon src/index.js'),
  node(12, 11, bin(WT, 'server', 'nodemon\\bin\\nodemon.js') + ' src/index.js'), cmd(13, 12, 'babel-node src/index.js'),
  node(14, 13, bin(WT, 'server', '@babel\\node\\bin\\babel-node.js') + ' src/index.js'),
]
const CLIENT = [node(20, 1, NPM), cmd(21, 20, 'vite'), node(22, 21, bin(MAIN, 'client', 'vite\\bin\\vite.js') + ' ')]

test('one row per tree, topped by npm, in the right worktree', () => {
  const rows = findServers([MAIN, WT], { procs: [...SERVER, ...CLIENT], ports: [{ pid: 14, port: 8080 }, { pid: 22, port: 3000 }] })
  expect(rows).toEqual([
    { pid: 20, started: 20, worktree: MAIN, folder: 'client', ports: [3000], isTest: false, pids: [20, 21, 22] },
    { pid: 10, started: 10, worktree: WT, folder: 'server', ports: [8080], isTest: false, pids: [10, 11, 12, 13, 14] },
  ])
})

test('a crashed nodemon still shows, with no port', () => {
  expect(findServers([WT], { procs: SERVER.slice(0, 4), ports: [] }).map(s => [s.pid, s.ports])).toEqual([[10, []]])
})

test('builds, test runners and other repos are left out', () => {
  const procs = [
    node(30, 1, bin(MAIN, 'client', 'vite\\bin\\vite.js') + ' build'),
    node(31, 1, bin(MAIN, 'server', 'vitest\\vitest.mjs')),
    node(32, 1, bin('C:/code/other', 'client', 'vite\\bin\\vite.js')),
  ]
  expect(findServers([MAIN], { procs, ports: [{ pid: 31, port: 5000 }] })).toEqual([])
})

test('a server started by an e2e run stops alone, not the run', () => {
  const procs = [
    node(40, 1, bin(MAIN, 'e2e', '@playwright\\test\\cli.js') + ' test'), cmd(41, 40, '"npx babel-node src/index.js"'),
    node(42, 41, bin(MAIN, 'server', '@babel\\node\\bin\\babel-node.js')),
  ]
  const rows = findServers([MAIN], { procs, ports: [{ pid: 42, port: 8081 }] })
  expect(rows.map(s => [s.pid, s.isTest, s.pids])).toEqual([[41, true, [41, 42]]])
})

test('a reused parent pid is not climbed into', () => {
  const procs = [node(20, 1, NPM, 900), node(22, 20, bin(MAIN, 'client', 'vite\\bin\\vite.js'))]
  expect(findServers([MAIN], { procs, ports: [] }).map(s => s.pids)).toEqual([[22]])
})

const PANE = {
  plugin: 'dev-servers', component: 'Pane', requestId: 'dev-servers',
  props: { title: 'Servers', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

test('Stop kills only that tree and the row goes', async ($, on) => {
  let procs = [...SERVER, ...CLIENT]
  const kills: string[][] = []
  on('session.root', () => ({ value: MAIN }))
  on('process.run', (_, e) => {
    const argv = [...e.argv]
    let stdout = ''
    if (argv[0] === 'git') stdout = 'worktree ' + MAIN + '\nbranch refs/heads/develop\n\nworktree ' + WT + '\nbranch refs/heads/T-1\n'
    else if (argv[0] === 'taskkill.exe') {
      kills.push(argv)
      procs = procs.filter(p => !argv.includes(String(p.pid)))
    } else stdout = JSON.stringify({ procs, ports: [] })
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  // The presses return before the work ends, so wait for what it draws.
  const until = async (text: RegExp) => {
    for (let i = 0; i < 2000 && !(await ui.find({ type: 'Text', text })); i++);
  }
  await ui.press({ key: 'refresh' })
  await until(/^2 running$/)
  expect((await ui.find({ type: 'Text', text: /running/ }))?.text).toBe('2 running')
  await ui.press({ key: 'stop10' })
  await until(/^Stopped/)
  expect(kills).toEqual([['taskkill.exe', '/F', '/T', '/PID', '10', '/PID', '11', '/PID', '12', '/PID', '13', '/PID', '14']])
  expect(await ui.find({ key: 'stop10' })).toBeUndefined()
  expect(await ui.find({ key: 'stop20' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Stopped app-T-1 server$/ })).toBeDefined()
  await ui.unmount()
})
