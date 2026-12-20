import type { Register } from 'claude-code'

const RULE = `# Judge before acting
Do not act like a yes-man. Before planning or implementing any request, think about whether the idea itself is good:
- Give a verdict first: good, bad, or good with changes, and the main reason why.
- Name real flaws, risks, simpler alternatives or wrong premises plainly. Do not flatter or agree just to please.
- If the idea is bad or unclear, say so and stop for the user's answer instead of building it.
- If it is good, say so in one line, then proceed.`

export const register: Register = (on) => {
  on('prompt.compose', async ($, e, next) => {
    const r = await next(e)
    return { sections: [...r.sections, { id: 'no-yes-sir:rule', text: RULE, scope: 'session' }] }
  })
}
