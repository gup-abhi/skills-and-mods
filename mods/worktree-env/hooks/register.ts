import type { Register } from 'claude-code'

// .env, .env.local, .env.test …; never the committed *.example templates
const isEnv = (name: string) => /^\.env(\..+)?$/.test(name) && !name.endsWith('.example')

// Copies main-checkout env files into the session's worktree; never overwrites.
async function copyEnv($: any): Promise<string> {
  const root = await $.session.root()
  // $.vcs.detect has no mainRoot for plain `git worktree add` copies, so ask git
  const git = await $.process.run(['git', 'rev-parse', '--path-format=absolute', '--git-common-dir', '--show-toplevel'], { cwd: root })
  if (git.exitCode !== 0) return 'not in a git repo: nothing copied'
  const [common, top] = git.stdout.trim().split(/\r?\n/)
  const main = common.replace(/[\\/]\.git$/, '')
  if (main === top) return 'not in a worktree: nothing copied'
  const copy = { root: top }
  const copied: string[] = []
  const skipped: string[] = []
  // repo root + each top-level package folder (client/, server/, …)
  const dirs = ['', ...(await $.fs.list(main))
    .filter((d: { kind: string; name: string }) => d.kind === 'dir' && !d.name.startsWith('.') && d.name !== 'node_modules')
    .map((d: { name: string }) => d.name)]
  for (const dir of dirs) {
    const rel = (name: string) => (dir ? `${dir}/${name}` : name)
    if (dir && !(await $.fs.exists(`${copy.root}/${dir}`))) continue
    for (const { name, kind } of await $.fs.list(dir ? `${main}/${dir}` : main)) {
      if (kind !== 'file' || !isEnv(name)) continue
      const to = `${copy.root}/${rel(name)}`
      if (await $.fs.exists(to)) { skipped.push(rel(name)); continue }
      await $.fs.copy(`${main}/${rel(name)}`, to)
      copied.push(rel(name))
    }
  }
  return `env → ${copy.root}: copied [${copied.join(', ') || 'none'}]` + (skipped.length ? `, kept existing [${skipped.join(', ')}]` : '')
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'copy-env', description: 'Copy .env files (repo root + top-level folders) from the main checkout into this worktree' })
    try {
      const msg = await copyEnv($)
      if (!msg.startsWith('not in')) $.ui.toast(msg)
    } catch (err) {
      $.ui.toast(`worktree-env failed: ${String(err)}`)
    }
    return next(e)
  })
  on('command.run', { command: 'copy-env' }, async $ => {
    try { return { text: await copyEnv($) } }
    catch (err) { return { text: `worktree-env failed: ${String(err)}` } }
  })
}
