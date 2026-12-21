import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'session-finder',
  component: 'Pane',
  requestId: 'session-finder',
  props: { title: 'Sessions', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

const S = (id: string, title: string) => ({
  id, project: 'p', mtime: 0, size: 1, title, prompt: '', cwd: 'C:\\work\\repo', msgs: 3, first: '',
})
const A = '11111111-1111-1111-1111-111111111111'
const B = '22222222-2222-2222-2222-222222222222'

const seed = (on: any, values: Record<string, unknown>) =>
  on('state.get', (_: unknown, e: any) => {
    const key = e.key ?? e.ref?.key
    return key in values ? { value: { value: { shape: key + '-1', value: values[key] }, version: 1 } } : { value: undefined }
  })

test('lists sessions and filters by the typed query', async ($, on) => {
  seed(on, { sessions: [S(A, 'Alpha fix'), S(B, 'Beta plan')], query: 'beta', hits: null, view: null, status: '' })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Beta plan/ }))?.text).toBe('Beta plan')
  expect(await ui.find({ type: 'Text', text: /Alpha fix/ })).toBe(undefined)
  await ui.unmount()
})

test('a full-text search shows only sessions with hits', async ($, on) => {
  seed(on, {
    sessions: [S(A, 'Alpha fix'), S(B, 'Beta plan')], query: 'needle', view: null, status: '',
    hits: [{ id: A, hits: 2, snips: [{ role: 'user', text: 'a needle here' }] }],
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Alpha fix/ }))?.text).toBe('Alpha fix')
  expect(await ui.find({ type: 'Text', text: /Beta plan/ })).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /needle here/ }))?.text).toBe('  a needle here')
  await ui.unmount()
})

test('an open session offers resume buttons and its messages', async ($, on) => {
  seed(on, {
    sessions: [S(A, 'Alpha fix')], query: '', hits: null, status: '',
    view: { id: A, total: 1, msgs: [{ role: 'user', ts: '', text: 'hello there' }] },
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Button', key: 'here' }))?.text).toBe('Resume here')
  expect((await ui.find({ type: 'Button', key: 'term' }))?.text).toBe('Resume in new terminal')
  expect((await ui.find({ type: 'Text', text: /hello there/ }))?.text).toBe('hello there')
  await ui.unmount()
})
