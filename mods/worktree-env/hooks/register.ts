import type { Register } from 'claude-code'

// .env, .env.local, .env.test …; never the committed *.example templates
const isEnv = (name: string) => /^\.env(\..+)?$/.test(name) && !name.endsWith('.example')

// $.fs has no copy or mkdir, so node does it; force:false keeps an existing target
async function cp($: any, from: string, to: string) {
  const r = await $.process.run(['node', '-e', 'require("fs").cpSync(process.argv[1], process.argv[2], { recursive: true, force: false })', from, to])
  if (r.exitCode !== 0) throw new Error(`copy ${from} failed: ${r.stderr || r.stdout}`)
}

// Copies main-checkout env files + <folder>/security/ (dev HTTPS cert) into one worktree; never overwrites.
async function copyInto($: any, main: string, top: string): Promise<string> {
  const copied: string[] = []
  const skipped: string[] = []
  // repo root + each top-level package folder (client/, server/, …)
  const dirs = ['', ...(await $.fs.list(main))
    .filter((d: { kind: string; name: string }) => d.kind === 'dir' && !d.name.startsWith('.') && d.name !== 'node_modules')
    .map((d: { name: string }) => d.name)]
  for (const dir of dirs) {
    const rel = (name: string) => (dir ? `${dir}/${name}` : name)
    if (dir && !(await $.fs.exists(`${top}/${dir}`))) continue
    for (const { name, kind } of await $.fs.list(dir ? `${main}/${dir}` : main)) {
      if (kind !== 'file' || !isEnv(name)) continue
      const to = `${top}/${rel(name)}`
      if (await $.fs.exists(to)) { skipped.push(rel(name)); continue }
      await cp($, `${main}/${rel(name)}`, to)
      copied.push(rel(name))
    }
    // git-ignored dev cert folder (podsv6 server/security/); whole folder or nothing
    const sec = rel('security')
    if (dir && (await $.fs.exists(`${main}/${sec}`))) {
      if (await $.fs.exists(`${top}/${sec}`)) skipped.push(sec + '/')
      else { await cp($, `${main}/${sec}`, `${top}/${sec}`); copied.push(sec + '/') }
    }
  }
  return `env → ${top}: copied [${copied.join(', ') || 'none'}]` + (skipped.length ? `, kept existing [${skipped.join(', ')}]` : '')
}

// Every linked worktree of the session's repo, whether the session runs in one or in the main checkout.
// quiet: drop worktrees where nothing was copied (hook runs after every worktree-ish tool call)
async function copyEnv($: any, quiet = false): Promise<string> {
  const root = await $.session.root()
  const git = await $.process.run(['git', 'worktree', 'list', '--porcelain'], { cwd: root })
  if (git.exitCode !== 0) return 'not in a git repo: nothing copied'
  // first entry = main checkout; skip bare/prunable entries whose folder is gone
  const [main, ...wts] = git.stdout.split(/\r?\n/).filter((l: string) => l.startsWith('worktree ')).map((l: string) => l.slice(9))
  const msgs: string[] = []
  for (const top of wts) {
    if (!(await $.fs.exists(top))) continue
    const msg = await copyInto($, main, top)
    if (!quiet || !msg.includes('copied [none]')) msgs.push(msg)
  }
  return msgs.length ? msgs.join('\n') : quiet ? '' : 'no worktrees: nothing copied'
}

// a tool call that may have made a worktree: EnterWorktree, or a shell running `git worktree add`
const makesWorktree = (e: any) =>
  e.tool === 'EnterWorktree' || (['Bash', 'PowerShell'].includes(e.tool) && /worktree\s+add/.test(String(e.command ?? '')))

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'copy-env', description: 'Copy .env files (repo root + top-level folders) and <folder>/security/ certs from the main checkout into every worktree' })
    try {
      const msg = await copyEnv($, true)
      if (msg) $.ui.toast(msg)
    } catch (err) {
      $.ui.toast(`worktree-env failed: ${String(err)}`)
    }
    return next(e)
  })
  // runs after the tool; a copy failure toasts, never fails the tool call
  on('tool.call', async ($, e, next) => {
    const out = await next(e)
    if (makesWorktree(e)) {
      try { const msg = await copyEnv($, true); if (msg) $.ui.toast(msg) }
      catch (err) { $.ui.toast(`worktree-env failed: ${String(err)}`) }
    }
    return out
  }).catch(($, e, next) => next(e))
  on('command.run', { command: 'copy-env' }, async $ => {
    try { return { text: await copyEnv($) } }
    catch (err) { return { text: `worktree-env failed: ${String(err)}` } }
  })
}
