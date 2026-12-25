// mod-transcript / tests/sessions.test.tsx, by v-amorim
// Tests that each session draws its own turns across /resume, /clear, fork, rewritten files and large transcripts.
import { expect, mock, test } from 'claude-code/testing'

import { mix, THEME } from '../hooks/theme'
import { TurnLog } from '../hooks/turns'
import { reading, sessionStarted } from './bridge-feed'

// The kit's types declare no timer globals, yet the runtime has them.
declare const setTimeout: (handler: (value: unknown) => void, ms: number) => unknown

const ID = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`
const row = (n: number, type: string, extra: object, parent: string | null = ID(n - 1)) => JSON.stringify({ type, uuid: ID(n), parentUuid: parent, ...extra })
const asked = (n: number, text: string, parent: string | null = ID(n - 1)) => row(n, 'user', { message: { role: 'user', content: text } }, parent)
const said = (n: number, content: unknown[]) => row(n, 'assistant', { message: { role: 'assistant', content } })
const answered = (n: number, id: string) => row(n, 'user', { message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } })
const took = (n: number) => row(n, 'system', { subtype: 'turn_duration', durationMs: 1000 })
const file = (rows: string[]) => rows.join('\n') + '\n'

// Session A: two prompts, the second with one edit.
const A = file([
  asked(101, 'alpha one', null),
  said(102, [{ type: 'text', text: 'A one.' }]),
  took(103),
  asked(104, 'alpha two'),
  said(105, [{ type: 'tool_use', id: 'toolu_a', name: 'Edit', input: { file_path: '/repo/a.ts' } }]),
  answered(106, 'toolu_a'),
  said(107, [{ type: 'text', text: 'A two.' }]),
  took(108),
])

// Session B: three prompts, the second with two calls.
const B = file([
  asked(201, 'beta one', null),
  said(202, [{ type: 'text', text: 'B one.' }]),
  took(203),
  asked(204, 'beta two'),
  said(205, [{ type: 'tool_use', id: 'toolu_b1', name: 'Bash', input: { command: 'ls' } }]),
  answered(206, 'toolu_b1'),
  said(207, [{ type: 'tool_use', id: 'toolu_b2', name: 'Read', input: { file_path: '/repo/b.ts' } }]),
  answered(208, 'toolu_b2'),
  said(209, [{ type: 'text', text: 'B two.' }]),
  took(210),
  asked(211, 'beta three'),
  said(212, [{ type: 'text', text: 'B three.' }]),
  took(213),
])

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const base64 = (bytes: Uint8Array) => {
  let out = ''
  for (let at = 0; at < bytes.length; at += 3) {
    const [a, b = 0, c = 0] = [bytes[at]!, bytes[at + 1], bytes[at + 2]]
    const n = (a << 16) | (b << 8) | c
    out += DIGITS[n >> 18]! + DIGITS[(n >> 12) & 63]! + (at + 1 < bytes.length ? DIGITS[(n >> 6) & 63]! : '=') + (at + 2 < bytes.length ? DIGITS[n & 63]! : '=')
  }
  return out
}
const byteLength = (text: string) => new TextEncoder().encode(text).length

// held: a read of that path waits until the promise settles. endTakes: how long, in real milliseconds, the rest of the session.end chain takes. state: plugin state that keeps each write, for a test that reads one back.
type World = { files: Record<string, string>; store: Map<string, unknown>; session: string; readFails?: boolean; storeFails?: boolean; now?: number; spawned?: string[][]; ranged?: number[]; configDir?: string; held?: { path: string; until: Promise<void> }; endTakes?: number; state?: Map<string, { value: unknown; version: number }> }

// One process that can switch sessions; files and the store are shared, as two windows share them.
function world($: any, on: any, init: Partial<World> = {}) {
  const w: World = { files: { '/t/a.jsonl': A, '/t/b.jsonl': B }, store: new Map(), session: 'a', spawned: [], ranged: [], ...init }
  // The host hands the mocks absolute native paths, so `/t/a.jsonl` arrives as `C:\t\a.jsonl` on Windows.
  const plain = (path: string) => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')
  const fileAt = (path: string) => w.files[plain(path)]
  on('session.id', () => ({ value: w.session }))
  on('store.get', (_$: unknown, e: { key: string }) => ({ value: w.store.get(e.key) }))
  on('store.set', (_$: unknown, e: { key: string; value: unknown }) => {
    if (w.storeFails) throw new Error('store unavailable')
    w.store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...w.store.keys()] }))
  on('store.delete', (_$: unknown, e: { key: string }) => {
    w.store.delete(e.key)
    return { value: undefined }
  })
  on('fs.stat', (_$: unknown, e: { path: string }) => {
    const text = fileAt(e.path)
    if (text === undefined) throw new Error('ENOENT')
    return { value: { kind: 'file', size: text.length, mtimeMs: 0, isLink: false } }
  })
  on('fs.read', reading(async (_$: unknown, e: { path: string; offset?: number; length?: number }) => {
    const text = fileAt(e.path) ?? ''
    if (e.length !== undefined) {
      const from = e.offset ?? 0
      w.ranged!.push(from)
      return { value: { base64: base64(new TextEncoder().encode(text).subarray(from, from + e.length)) } }
    }
    // The host rejects a whole read over 4 MiB.
    if (w.readFails || text.length > 4 * 1024 * 1024) throw new Error('too big')
    if (w.held && plain(e.path) === w.held.path) await w.held.until
    return { value: text }
  }))
  on('process.spawn', async function* (_$: unknown, e: { argv: string[] }) {
    w.spawned!.push([...e.argv])
    yield { stream: 'stdout', text: fileAt(e.argv[e.argv.length - 1]!) ?? '' }
    return { value: { code: 0, signal: null } }
  })
  on('env.get', (_$: unknown, e: { name: string }) => ({ value: e.name === 'USERPROFILE' ? '/home' : e.name === 'CLAUDE_CONFIG_DIR' ? w.configDir : undefined }))
  on('fs.list', (_$: unknown, e: { path: string }) => ({ value: plain(e.path) === `${w.configDir?.replace(/\/$/, '') ?? '/home/.claude'}/projects` ? [{ name: 'proj', kind: 'dir' }] : [] }))
  on('fs.exists', (_$: unknown, e: { path: string }) => ({ value: fileAt(e.path) !== undefined }))
  on('session.messages', () => ({ value: [] }))
  on('session.start', () => ({ cwd: '/w' }))
  on('command.register', () => ({ value: undefined }))
  on('ui.panes', () => ({ value: [] }))
  on('turn.complete', () => ({ text: '' }))
  on('session.end', async (_$: unknown, e: { sessionId: string }) => {
    const { endTakes } = w
    if (endTakes) await new Promise(resolve => setTimeout(resolve, endTakes))
    return { sessionId: e.sessionId }
  })
  const state = w.state
  if (state) {
    on('state.get', (_$: unknown, e: any) => ({ value: state.get(`${e.plugin}.${e.key}`) ?? { value: undefined, version: 0 } }))
    on('state.set', (_$: unknown, e: any) => {
      const version = (state.get(`${e.plugin}.${e.key}`)?.version ?? 0) + 1
      state.set(`${e.plugin}.${e.key}`, { value: e.value, version })
      return { value: { isSet: true, version } }
    })
  } else on('state.set', () => ({ value: { isSet: true, version: 1 } }))
  on('ui.render', ($$: any, e: any) => {
    const { Text } = $$.ui.resolve(e)
    return <Text>{`base ${e.component}`}</Text>
  })
  const clock = w.now === undefined ? mock.clock(on) : mock.clock(on, { now: w.now })
  // A row drawn again replaces its earlier instance, as a redraw does.
  const mounted = new Map<string, any>()
  // A /resume or /clear replaces the whole message list, so the old session's rows unmount.
  const switchTo = async (session: string, isEnded = true, reason = 'resume') => {
    if (session === w.session) return
    if (isEnded) await $.session.end({ reason, sessionId: w.session, resume: {} } as never)
    for (const ui of mounted.values()) await ui.unmount()
    mounted.clear()
    w.session = session
  }
  const start = async (session: string, path: string, source: string) => {
    await switchTo(session, true, source === 'clear' ? 'clear' : 'resume')
    await sessionStarted($, clock, session, path, source)
  }
  const mount = async (component: string, requestId: string, props: object) => {
    await mounted.get(requestId)?.unmount()
    const ui = await $.ui.mount({ plugin: 'mod-transcript', surface: 'terminal', component, requestId, viewport: { columns: 120, rows: 40 }, props } as never)
    mounted.set(requestId, ui)
    return ui
  }
  const prompt = (n: number, text: string) => mount('UserMessage', ID(n), { text, origin: { kind: 'composer' }, isExpanded: false })
  const reply = (n: number, text: string) => mount('AssistantMessage', ID(n), { text })
  return { w, clock, start, switchTo, mount, prompt, reply }
}

const numberOf = async (ui: any) => JSON.stringify(await ui.drawn({ in: 'toggle-prompt-number' })).match(/" ?#(\d+) ?"/)?.[1]

test('a resume to another session and back draws the shown session\'s own numbers, card and reply', async ($, on) => {
  const { start, prompt, reply } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  expect(await numberOf(await prompt(104, 'alpha two'))).toBe('2')

  await start('b', '/t/b.jsonl', 'resume')
  expect(await numberOf(await prompt(211, 'beta three'))).toBe('3')

  await start('a', '/t/a.jsonl', 'resume')
  // The next prompt sent in A is A's third, not B's fourth.
  expect(await numberOf(await prompt(109, 'alpha three'))).toBe('3')
  const head = await prompt(104, 'alpha two')
  expect(await numberOf(head)).toBe('2')
  // A's one edit, not B's two calls.
  expect(JSON.stringify(await head.drawn({ in: 'toggle-turn-colored' }))).toMatch(/1 tool · Edit/)
  expect(await (await reply(107, 'A two.')).find({ type: 'Text', text: 'base AssistantMessage' })).toBeDefined()
})

test('rows drawn before the new session\'s SessionStart never join the old log, and a missing SessionStart still reads the new transcript', async ($, on) => {
  const { w, clock, start, switchTo, prompt } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  w.store.set('transcript:b', '/t/b.jsonl')
  // The resumed session's rows draw first; its SessionStart never comes.
  await switchTo('b')
  await prompt(211, 'beta three')
  await clock.settle()
  expect(await numberOf(await prompt(211, 'beta three'))).toBe('3')
  expect(await numberOf(await prompt(201, 'beta one'))).toBe('1')

  // Back in A, B's rows are gone from the log.
  await switchTo('a')
  await prompt(104, 'alpha two')
  await clock.settle()
  expect(await numberOf(await prompt(104, 'alpha two'))).toBe('2')
  expect(await numberOf(await prompt(109, 'alpha three'))).toBe('3')
})

test('a read still running when the session switches is dropped, never fed into the new session\'s log', async ($, on) => {
  const { w, start, prompt } = world($, on)
  // A longer than B, so a stale read of A would feed A's tail past what B fed.
  const more = Array.from({ length: 12 }, (_, k) => [asked(130 + 2 * k, `alpha more ${k}`), said(131 + 2 * k, [{ type: 'text', text: 'More.' }])]).flat()
  w.files['/t/a.jsonl'] = A + file(more) + '{"torn'
  await start('a', '/t/a.jsonl', 'startup')
  let release = () => {}
  w.held = { path: '/t/a.jsonl', until: new Promise<void>(resolve => (release = resolve)) }
  // The turn's end reads A again for its unfinished line, and that read is slow.
  const ending = $.turn.complete({ turnId: 't1', answer: '', durationMs: 1, isAborted: false } as never)
  const switching = start('b', '/t/b.jsonl', 'resume')
  release()
  await Promise.all([ending, switching])
  expect(await numberOf(await prompt(211, 'beta three'))).toBe('3')
  expect(await numberOf(await prompt(214, 'beta four'))).toBe('4')
})

test('with no session.end, a row still notices a new session id within the check interval', async ($, on) => {
  const { w, clock, start, switchTo, prompt } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  w.store.set('transcript:b', '/t/b.jsonl')
  await prompt(104, 'alpha two')
  await switchTo('b', false)
  await new Promise(resolve => setTimeout(resolve, 600))
  await prompt(211, 'beta three')
  await clock.settle()
  expect(await numberOf(await prompt(211, 'beta three'))).toBe('3')
})

test('/clear starts an empty log: the first prompt is #1 and no old turn folds under it', async ($, on) => {
  const { start, prompt, mount } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  await prompt(104, 'alpha two')
  await start('c', '/t/c.jsonl', 'clear')
  const first = await prompt(301, 'gamma one')
  expect(await numberOf(first)).toBe('1')
  // A tool row of the new session joins its turn and draws live, not under an A head.
  const tool = await mount('ToolUse', 'toolu_c', { tool_use_id: 'toolu_c', tool: 'Bash', input: { command: 'ls' }, isRunning: false, isErrored: false, isInterrupted: false, output: {} })
  expect(await tool.find({ key: 'bash-row' })).toBeDefined()
})

// A stand-in mod-wrap-up writes its own handoff flag, since a test's $ cannot write another plugin's state.
const WRAP_UP = {
  plugins: [{
    name: 'mod-wrap-up',
    register: (on: any) => {
      on('command.run', { command: 'handoff-flag' }, async ($: any, e: { args: string }) => {
        await $.state.set({ plugin: 'mod-wrap-up', key: 'handoff' }, { from: e.args, at: 1 })
        return { text: '' }
      })
    },
  }],
}
const handoff = async ($: any, from: string) => {
  await $.command.run({ command: 'handoff-flag', args: from })
}
const drawnText = async (ui: any) => JSON.stringify(await ui.drawn({}))

test('after a handoff\'s /clear, the chat it left draws dimmed in a card above the first new prompt', WRAP_UP, async ($, on) => {
  const { start, prompt } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  await handoff($,'a')
  await start('c', '/t/c.jsonl', 'clear')
  const first = await prompt(301, 'gamma one')

  expect(await first.find({ type: 'Text', text: 'previous chat · 2 exchanges' })).toBeDefined()
  const drawn = await drawnText(first)
  for (const said of ['alpha one', 'A one.', 'alpha two', '1 tool · Edit', 'A two.']) expect(drawn).toContain(said)
  // The test host draws the new prompt's own text as its placeholder, so its row stands for it.
  expect(drawn.indexOf('A two.')).toBeLessThan(drawn.indexOf('toggle-prompt-row'))
  // Only the first prompt carries it.
  expect(await drawnText(await prompt(302, 'gamma two'))).not.toContain('previous chat')
})

test('the flag may land after the new session started; the card still draws', WRAP_UP, async ($, on) => {
  const { start, prompt } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  await start('c', '/t/c.jsonl', 'clear')
  await handoff($,'a')
  expect(await drawnText(await prompt(301, 'gamma one'))).toContain('previous chat · 2 exchanges')
})

test('a finished turn keeps its fold line whoever sent its prompt, so its folded rows can always be opened', async ($, on) => {
  const { start, mount } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  // The next prompt ends the turn above it.
  await mount('UserMessage', ID(109), { text: 'alpha three', origin: { kind: 'composer' }, isExpanded: false })
  for (const kind of ['composer', 'bridge', 'plugin', 'scheduled-trigger', 'channel', 'unclassified']) {
    const head = await mount('UserMessage', ID(104), { text: 'alpha two', origin: { kind }, isExpanded: false })
    expect(JSON.stringify(await head.drawn({ in: 'toggle-turn-colored' }))).toMatch(/1 tool · Edit/)
  }
})

test('a read of the left chat that outlasts session.end\'s time limit still ends in the card', WRAP_UP, async ($, on) => {
  const { w, clock, start, prompt } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  await handoff($, 'a')
  let release = () => {}
  w.held = { path: '/t/a.jsonl', until: new Promise<void>(resolve => (release = resolve)) }
  w.endTakes = 1800
  await start('c', '/t/c.jsonl', 'clear')
  release()
  await prompt(301, 'gamma one')
  await clock.settle()
  expect(await drawnText(await prompt(301, 'gamma one'))).toContain('previous chat · 2 exchanges')
})

test('a read of the left chat that failed once is tried again when the first prompt draws', WRAP_UP, async ($, on) => {
  const { w, clock, start, prompt } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  await handoff($, 'a')
  delete w.files['/t/a.jsonl']
  await start('c', '/t/c.jsonl', 'clear')
  await clock.settle()
  w.files['/t/a.jsonl'] = A
  await prompt(301, 'gamma one')
  await clock.settle()
  expect(await drawnText(await prompt(301, 'gamma one'))).toContain('previous chat · 2 exchanges')
})

test('a subagent report that opens the new session leaves the card to the first prompt', WRAP_UP, async ($, on) => {
  const { start, mount, prompt } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  await handoff($, 'a')
  await start('c', '/t/c.jsonl', 'clear')
  await mount('UserMessage', ID(300), { text: 'Checked the build.', origin: { kind: 'peer' }, isExpanded: false, from: { name: 'reviewer' } })
  expect(await drawnText(await prompt(301, 'gamma one'))).toContain('previous chat · 2 exchanges')
})

test('a prompt drawn after the /clear but before the new id is known never joins the previous chat', WRAP_UP, async ($, on) => {
  const { w, clock, start, prompt } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  await handoff($, 'a')
  await $.session.end({ reason: 'clear', sessionId: 'a', resume: {} } as never)
  await prompt(301, 'gamma one')
  w.session = 'c'
  await sessionStarted($, clock, 'c', '/t/c.jsonl', 'clear')
  const drawn = await drawnText(await prompt(301, 'gamma one'))
  expect(drawn).toContain('previous chat · 2 exchanges')
  expect(drawn).not.toContain('gamma one')
})

test('a prompt queued across the /clear draws in the old session before session.end, yet never joins the previous chat', WRAP_UP, async ($, on) => {
  const { w, clock, start, prompt } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  await handoff($, 'a')
  // Claude Code draws the queued prompt under a short-lived id while the old session still holds the screen.
  await prompt(299, 'gamma one')
  await $.session.end({ reason: 'clear', sessionId: 'a', resume: {} } as never)
  w.session = 'c'
  await sessionStarted($, clock, 'c', '/t/c.jsonl', 'clear')
  const drawn = await drawnText(await prompt(301, 'gamma one'))
  expect(drawn).toContain('previous chat · 2 exchanges')
  expect(drawn).not.toContain('gamma one')
})

test('a hop that began empty and was typed live still shows its chat after the next handoff', WRAP_UP, async ($, on) => {
  const { w, clock, start, prompt } = world($, on, { files: { '/t/a.jsonl': A, '/t/c.jsonl': '' } })
  await start('a', '/t/a.jsonl', 'startup')
  await start('c', '/t/c.jsonl', 'clear')
  await clock.settle()
  await prompt(301, 'gamma one')
  // The file holds the turn once it ends, yet a loaded log never reads it again.
  w.files['/t/c.jsonl'] = file([asked(301, 'gamma one', null), said(302, [{ type: 'text', text: 'C one.' }]), took(303)])
  await $.turn.complete({ turnId: 't1', answer: '', durationMs: 1, isAborted: false } as never)
  await handoff($, 'c')
  await start('d', '/t/d.jsonl', 'clear')
  await clock.settle()
  const drawn = await drawnText(await prompt(401, 'delta one'))
  expect(drawn).toContain('previous chat · 1 exchange')
  expect(drawn).toContain('C one.')
})

test('the card draws the bare words of a plugin\'s prompt, not the frame the file adds for the model', WRAP_UP, async ($, on) => {
  const origin = { kind: 'plugin', name: 'mod-wrap-up' }
  const p = file([row(501, 'user', { message: { role: 'user', content: 'The mod-wrap-up plugin sent a message:\npapa one' }, origin, pluginPrompt: { name: 'mod-wrap-up', text: 'papa one' } }, null), said(502, [{ type: 'text', text: 'P one.' }]), took(503)])
  const { clock, start, prompt } = world($, on, { files: { '/t/p.jsonl': p } })
  await start('p', '/t/p.jsonl', 'startup')
  await handoff($, 'p')
  await start('c', '/t/c.jsonl', 'clear')
  await clock.settle()
  const drawn = await drawnText(await prompt(301, 'gamma one'))
  expect(drawn).toContain('"papa one"')
  expect(drawn).not.toContain('plugin sent a message')
})

test('a plugin\'s handoff prompt drawn first under a temporary id stays #1 and keeps the card once its stored row lands', WRAP_UP, async ($, on) => {
  const origin = { kind: 'plugin', name: 'mod-wrap-up' }
  // The /rename that follows the clear is in the file before the prompt draws, so the new log is already read.
  const renamed = file([row(300, 'system', { subtype: 'local_command', content: '/rename demo #2' }, null)])
  const { w, clock, start, mount } = world($, on, { files: { '/t/a.jsonl': A, '/t/c.jsonl': renamed } })
  await start('a', '/t/a.jsonl', 'startup')
  await handoff($, 'a')
  await start('c', '/t/c.jsonl', 'clear')
  await clock.settle()
  await mount('UserMessage', 'temp-plugin-row', { text: 'papa one', origin, isExpanded: false })
  w.files['/t/c.jsonl'] = renamed + file([row(301, 'user', { message: { role: 'user', content: 'The mod-wrap-up plugin sent a message:\npapa one' }, origin, pluginPrompt: { name: 'mod-wrap-up', text: 'papa one' } }, null), said(302, [{ type: 'text', text: 'P one.' }]), took(303)])
  await $.turn.complete({ turnId: 't1', answer: '', durationMs: 1, isAborted: false } as never)
  await clock.settle()
  const stored = await mount('UserMessage', ID(301), { text: 'papa one', origin, isExpanded: false })
  expect(await numberOf(stored)).toBe('1')
  expect(await drawnText(stored)).toContain('previous chat · 2 exchanges')
})

test('a command turn opened live after the clear, as mod-wrap-up\'s /rename, leaves the card on the first prompt', WRAP_UP, async ($, on) => {
  on('turn.start', (_$: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  const { clock, start, prompt } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  await handoff($, 'a')
  await start('c', '/t/c.jsonl', 'clear')
  await clock.settle()
  await $.turn.start({ turnId: 'r', text: '<command-message>rename</command-message>\n<command-name>/rename</command-name>\n<command-args>demo #2</command-args>' } as never)
  expect(await drawnText(await prompt(301, 'gamma one'))).toContain('previous chat · 2 exchanges')
})

test('a /clear with no handoff, or a flag for another session, draws no previous chat', WRAP_UP, async ($, on) => {
  const { start, prompt } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  await start('c', '/t/c.jsonl', 'clear')
  expect(await drawnText(await prompt(301, 'gamma one'))).not.toContain('previous chat')

  await handoff($,'b')
  expect(await drawnText(await prompt(301, 'gamma one'))).not.toContain('previous chat')
})

test('a /resume after the handoff shows each session on its own, with no previous chat card', WRAP_UP, async ($, on) => {
  const { start, prompt } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  await handoff($,'a')
  await start('b', '/t/b.jsonl', 'resume')
  expect(await drawnText(await prompt(201, 'beta one'))).not.toContain('previous chat')
})

test('an old reply with a table draws the mod\'s own table in the card, and a turn with no reply draws too', WRAP_UP, async ($, on) => {
  const table = '| Step | Status |\n| --- | --- |\n| build | PASS |'
  const t = file([asked(501, 'tango one'), asked(502, 'tango two', ID(501)), said(503, [{ type: 'text', text: table }])])
  const { start, prompt } = world($, on, { files: { '/t/t.jsonl': t } })
  await start('t', '/t/t.jsonl', 'startup')
  await handoff($, 't')
  await start('c', '/t/c.jsonl', 'clear')
  const first = await prompt(301, 'gamma one')
  expect(await first.find({ key: 'toggle-table-0' })).toBeDefined()
  expect(await first.find({ type: 'Markdown', text: table })).toBeUndefined()
})

// A click on an old turn's head line, which posts the fold the hooks module answers.
const clickHead = (ui: any, n: number) => ui.pointer({ in: `previous-${n}-head-label`, type: 'down', button: 'left', x: 1, y: 0 })

test('only the newest old exchange stays open; an older one folds to its reply\'s first line, and a click on any head folds or unfolds it', WRAP_UP, async ($, on) => {
  const t = file([asked(501, 'tango one'), said(502, [{ type: 'text', text: '| Step | Status |\n| --- | --- |\n| build | PASS |\n\nAll green.' }]), took(503), asked(504, 'tango two', ID(503)), said(505, [{ type: 'text', text: 'First line.\n\nSecond line.' }]), took(506)])
  // The folds are kept in plugin state, so it must hold each click for the next one to build on.
  const { start, prompt } = world($, on, { files: { '/t/t.jsonl': t }, state: new Map() })
  await start('t', '/t/t.jsonl', 'startup')
  await handoff($, 't')
  await start('c', '/t/c.jsonl', 'clear')
  const first = await prompt(301, 'gamma one')
  let drawn = await drawnText(first)
  expect(drawn).toContain('Step · Status')
  expect(drawn).not.toContain('All green.')
  expect(drawn).toContain('Second line.')

  await clickHead(first, 0)
  await clickHead(first, 1)
  drawn = await drawnText(first)
  expect(drawn).toContain('All green.')
  expect(drawn).not.toContain('Second line.')
  expect(drawn).toContain('First line.')

  await clickHead(first, 1)
  expect(await drawnText(first)).toContain('Second line.')
})

test('an open old exchange lists its calls as live turns do: a chip opens its calls, and a click on a call shows its output', WRAP_UP, async ($, on) => {
  const content = ['out 0', 'out 1'].join('\n')
  const t = file([
    asked(501, 'tango one'),
    said(502, [{ type: 'tool_use', id: 'toolu_w', name: 'Write', input: { file_path: '/repo/a.txt', content } }]),
    row(503, 'user', { message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_w', content: 'ok' }] }, toolUseResult: {} }),
    said(504, [{ type: 'text', text: 'Done.' }]),
    took(505),
  ])
  const { start, prompt } = world($, on, { files: { '/t/t.jsonl': t }, state: new Map() })
  await start('t', '/t/t.jsonl', 'startup')
  await handoff($, 't')
  await start('c', '/t/c.jsonl', 'clear')
  const first = await prompt(301, 'gamma one')
  expect(await first.find({ key: 'previous-0-toggle-chips-line' })).toBeDefined()

  await first.pointer({ in: 'previous-0-toggle-chips-line', type: 'down', button: 'left', x: 1, y: 0 })
  expect(await first.find({ key: 'previous-0-toggle-call-0-colored' })).toBeDefined()
  await first.pointer({ in: 'previous-0-toggle-call-0-colored', type: 'down', button: 'left', x: 1, y: 0 })
  expect(await drawnText(first)).toContain('out 1')

  await clickHead(first, 0)
  expect(await first.find({ key: 'previous-0-toggle-chips-line' })).toBeUndefined()
})

test('an old exchange draws its chips and an open file card faded, like the rest of the card', WRAP_UP, async ($, on) => {
  const content = ['out 0', 'out 1'].join('\n')
  const t = file([
    asked(501, 'tango one'),
    said(502, [{ type: 'tool_use', id: 'toolu_w', name: 'Write', input: { file_path: '/repo/a.txt', content } }]),
    row(503, 'user', { message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_w', content: 'ok' }] }, toolUseResult: { type: 'create', filePath: '/repo/a.txt', content } }),
    said(504, [{ type: 'text', text: 'Done.' }]),
    took(505),
  ])
  const { start, prompt } = world($, on, { files: { '/t/t.jsonl': t }, state: new Map() })
  await start('t', '/t/t.jsonl', 'startup')
  await handoff($, 't')
  await start('c', '/t/c.jsonl', 'clear')
  const first = await prompt(301, 'gamma one')
  expect((await first.find({ type: 'Client', key: 'previous-0-toggle-chips-line' }))?.props.props.fade).toBe(0.25)

  await first.pointer({ in: 'previous-0-toggle-chips-line', type: 'down', button: 'left', x: 1, y: 0 })
  await first.pointer({ in: 'previous-0-toggle-call-0-colored', type: 'down', button: 'left', x: 1, y: 0 })
  expect((await first.find({ type: 'Text', text: /^╰─/ }))?.props.color).toBe(mix(THEME.border, THEME.bg, 0.25))
  expect((await first.find({ key: 'previous-0-toggle-call-card-row-0-0-in' }))?.props.backgroundColor).toBe(mix(mix(THEME.surface1, THEME.good, 0.16), THEME.bg, 0.25))
})

// Claude Code refuses a whole row whose tree holds two Clients under one key, and draws it plain.
const clientKeys = (node: any): string[] => {
  if (!node || typeof node !== 'object') return []
  const own = node.type === 'Client' ? [String(node.key ?? node.props?.key)] : []
  return [...own, ...Object.values(node).flatMap(clientKeys)]
}

test('two open old exchanges with tools draw their chips under keys of their own', WRAP_UP, async ($, on) => {
  const tool = (at: number, id: string) => [
    said(at, [{ type: 'tool_use', id, name: 'Write', input: { file_path: `/repo/${id}.txt`, content: 'x' } }]),
    row(at + 1, 'user', { message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] }, toolUseResult: {} }),
  ]
  const t = file([asked(501, 'tango one'), ...tool(502, 'toolu_a'), said(504, [{ type: 'text', text: 'One.' }]), took(505), asked(506, 'tango two', ID(505)), ...tool(507, 'toolu_b'), said(509, [{ type: 'text', text: 'Two.' }]), took(510)])
  const { start, prompt } = world($, on, { files: { '/t/t.jsonl': t }, state: new Map() })
  await start('t', '/t/t.jsonl', 'startup')
  await handoff($, 't')
  await start('c', '/t/c.jsonl', 'clear')
  const first = await prompt(301, 'gamma one')
  await clickHead(first, 0)

  const keys = clientKeys(await first.drawn({}))
  expect(keys.filter(key => key.endsWith('chips-line'))).toHaveLength(2)
  expect(keys.filter((key, at) => keys.indexOf(key) !== at)).toEqual([])
})

test('a long previous chat shows its last 5 exchanges, and Show more brings the rest', WRAP_UP, async ($, on) => {
  // Session L: 8 one-line exchanges, three rows each.
  const long = file(Array.from({ length: 8 }, (_, n) => [asked(401 + 3 * n, `lima ${n + 1}`, n ? ID(400 + 3 * n) : null), said(402 + 3 * n, [{ type: 'text', text: `L ${n + 1}.` }]), took(403 + 3 * n)]).flat())
  const { start, prompt } = world($, on, { files: { '/t/l.jsonl': long } })
  await start('l', '/t/l.jsonl', 'startup')
  await handoff($, 'l')
  await start('c', '/t/c.jsonl', 'clear')
  const first = await prompt(301, 'gamma one')

  let drawn = await drawnText(first)
  expect(drawn).toContain('previous chat · 5 exchanges')
  expect(drawn).toContain('"lima 4"')
  expect(drawn).not.toContain('"lima 3"')
  expect(drawn).toContain('Show 3 more')
  expect(drawn.indexOf('Show 3 more')).toBeLessThan(drawn.indexOf('"lima 4"'))

  await first.press({ key: 'previous-more' })
  drawn = await drawnText(first)
  expect(drawn).toContain('previous chat · 8 exchanges')
  expect(drawn).toContain('"lima 1"')
  expect(drawn).not.toContain('Show ')
})

test('a fork reads its new transcript whole, copied rows included', async ($, on) => {
  const { w, start, prompt } = world($, on)
  await start('a', '/t/a.jsonl', 'startup')
  w.files['/t/f.jsonl'] = A + file([asked(120, 'forked one', ID(108)), said(121, [{ type: 'text', text: 'F.' }])])
  await start('f', '/t/f.jsonl', 'fork')
  expect(await numberOf(await prompt(104, 'alpha two'))).toBe('2')
  expect(await numberOf(await prompt(120, 'forked one'))).toBe('3')
})

test('a transcript that shrank since the last read is read again from its start', async ($, on) => {
  const { w, start, prompt } = world($, on)
  // An unfinished last line makes the next turn read the file again.
  w.files['/t/a.jsonl'] = B + '{"torn'
  await start('a', '/t/a.jsonl', 'startup')
  expect(await numberOf(await prompt(211, 'beta three'))).toBe('3')
  w.files['/t/a.jsonl'] = A
  await $.turn.complete({ turnId: 't1', answer: '', durationMs: 1, isAborted: false } as never)
  // Fed on top of B, A's second prompt would have been claimed as B's fourth.
  expect(await numberOf(await prompt(104, 'alpha two'))).toBe('2')
})

test('a transcript too big for one read comes through the process fallback and still builds turns', async ($, on) => {
  const { w, start, prompt } = world($, on, { readFails: true })
  await start('a', '/t/a.jsonl', 'startup')
  expect(w.spawned).toEqual([['cat', '/t/a.jsonl']])
  expect(await numberOf(await prompt(104, 'alpha two'))).toBe('2')
})

test('a long session\'s file is streamed once, and a later read takes only the bytes after what was fed', async ($, on) => {
  const { w, start, prompt } = world($, on)
  // A filler row past one fs.read's 4 MiB, with a character that takes two bytes, so bytes and characters part ways.
  const filler = JSON.stringify({ type: 'cost-state', note: 'é'.repeat(10) + 'x'.repeat(4.5 * 1024 * 1024) })
  w.files['/t/a.jsonl'] = filler + '\n' + A + '{"torn'
  await start('a', '/t/a.jsonl', 'startup')
  expect(w.spawned).toEqual([['cat', '/t/a.jsonl']])
  expect(await numberOf(await prompt(104, 'alpha two'))).toBe('2')
  w.files['/t/a.jsonl'] = filler + '\n' + A + file([asked(109, 'alpha three'), said(110, [{ type: 'text', text: 'A three.' }])])
  await $.turn.complete({ turnId: 't1', answer: '', durationMs: 1, isAborted: false } as never)
  const fed = byteLength(filler + '\n' + A)
  expect(w.spawned).toEqual([['cat', '/t/a.jsonl']])
  expect(w.ranged).toEqual([fed])
  expect(await numberOf(await prompt(109, 'alpha three'))).toBe('3')
  expect(await numberOf(await prompt(104, 'alpha two'))).toBe('2')
})

test('an interrupted turn keeps its calls, and the interruption takes no number', () => {
  const log = new TurnLog()
  for (const line of [
    asked(1, 'run it', null),
    said(2, [{ type: 'tool_use', id: 'toolu_i', name: 'Bash', input: { command: 'sleep 9' } }]),
    row(3, 'user', { message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_i', content: 'interrupted', is_error: true }] } }),
    asked(4, '[Request interrupted by user for tool use]'),
    asked(5, 'try again'),
  ]) log.feed(line)
  expect(log.turns.map(turn => log.numberOf(turn))).toEqual([1, 2])
  expect(log.turns[0]!.tools.map(call => call.id)).toEqual(['toolu_i'])
})

test('another session\'s stored transcript never draws here: a reload finds this session\'s own file by its id', async ($, on) => {
  const { w, clock, prompt } = world($, on, { files: { '/home/.claude/projects/proj/a.jsonl': A, '/t/b.jsonl': B } })
  // Another window stored its own session's path.
  w.store.set('transcript:b', '/t/b.jsonl')
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)
  await clock.settle()
  expect(await numberOf(await prompt(104, 'alpha two'))).toBe('2')
  expect(await numberOf(await prompt(109, 'alpha three'))).toBe('3')
})

// The test above is the unset case: with no CLAUDE_CONFIG_DIR the file is found under ~/.claude.
test('a set CLAUDE_CONFIG_DIR is where a reload finds this session\'s file', async ($, on) => {
  const { clock, prompt } = world($, on, { configDir: '/cfg/', files: { '/cfg/projects/proj/a.jsonl': A, '/home/.claude/projects/proj/a.jsonl': B } })
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)
  await clock.settle()
  expect(await numberOf(await prompt(104, 'alpha two'))).toBe('2')
})

test('a store that fails on the transcript path still lets the session load its numbers', async ($, on) => {
  const { w, start, prompt } = world($, on)
  w.storeFails = true
  await start('a', '/t/a.jsonl', 'startup')
  expect(await numberOf(await prompt(104, 'alpha two'))).toBe('2')
})

test('transcript paths untouched for 30 days are deleted at session start at most once a day, a bare path from an older version gets an age', async ($, on) => {
  const now = Date.UTC(2026, 9, 5, 16, 52)
  const day = 24 * 60 * 60 * 1000
  const store = new Map<string, unknown>([
    ['transcript:stale', { path: '/t/old.jsonl', at: now - 31 * day }],
    ['transcript:fresh', { path: '/t/new.jsonl', at: now - 29 * day }],
    ['transcript:bare', '/t/bare.jsonl'],
    ['other', 'kept'],
  ])
  world($, on, { store, now })
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)
  expect(store.has('transcript:stale')).toBe(false)
  expect(store.get('transcript:fresh')).toEqual({ path: '/t/new.jsonl', at: now - 29 * day })
  expect(store.get('transcript:bare')).toEqual({ path: '/t/bare.jsonl', at: expect.any(Number) })
  expect(store.get('other')).toBe('kept')

  store.set('transcript:stale', { path: '/t/old.jsonl', at: now - 31 * day })
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)
  expect(store.has('transcript:stale')).toBe(true)
  store.set('pruned-at', now - day)
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)
  expect(store.has('transcript:stale')).toBe(false)
})
