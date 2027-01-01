// mod-blast-radius / tests/idle.test.tsx, by v-amorim: idle timeout, waiting chip, stored answer
import { expect, mock, test } from 'claude-code/testing'
import { countdownOf, countdownParts } from '../hooks/countdown'
import { refusalOf } from '../hooks/failed'
import text from '../hooks/text'
import { THEME } from '../hooks/theme'

const PLUGIN = 'mod-blast-radius'
const bandOf = (bodyColumns = 100) =>
  ({ component: 'AbovePrompt', props: { hasSurvey: false, isCollapsed: false, isWorking: true, maxRows: 24, bodyColumns, scroll: { offset: 0, bodyRows: 6 }, view: {} } }) as const
const BAND = bandOf()
const COMMAND = 'rm -rf build'
const MINUTE = 60 * 1000
const FILES: Record<string, { kind: 'file' | 'dir'; size: number }> = {
  'C:/w/build': { kind: 'dir', size: 0 },
  'C:/w/build/a.js': { kind: 'file', size: 2048 },
  'C:/w/build/b.js': { kind: 'file', size: 1024 },
}
declare const setTimeout: (run: (value?: unknown) => void, ms: number) => unknown
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const asGiven = (path: string) => path.replace(/\\/g, '/').replace(/^.*?(?=[A-Za-z]:\/)/, '')

// Everything the engine would answer; `labels` is mod-menu's pill-label mode.
function world(on: (event: string, handler: (...args: any[]) => unknown) => void, labels?: string, verdict = 'allow', host = false, waiting?: unknown) {
  // `waiting` is the mod's own list in $.state, as a reload finds it.
  const seen = { ran: 0, argv: [] as string[], sent: [] as string[], isOsLost: false, isWaitLost: false, pauseMs: 5, waiting }
  const clock = mock.clock(on as never)
  on('prompt.submit', (_$: unknown, e: { text: string }) => {
    seen.sent.push(e.text)
    return { text: e.text }
  })
  on('session.cwd', () => ({ value: 'C:/w' }))
  on('session.surfaces', () => ({ value: ['terminal'] }))
  on('env.get', (_$: unknown, e: { name: string }) => {
    if (e.name === 'OS' && seen.isOsLost) throw new Error('env unavailable')
    return { value: e.name === 'OS' ? 'Windows_NT' : e.name === 'USERPROFILE' ? 'C:\\Users\\me' : undefined }
  })
  on('fs.stat', (_$: unknown, e: { path: string }) => {
    const node = FILES[asGiven(e.path)]
    if (!node) throw new Error('ENOENT')
    return { value: { ...node, mtimeMs: 0, isLink: false } }
  })
  on('fs.read', () => {
    throw new Error('ENOENT')
  })
  on('fs.list', (_$: unknown, e: { path: string }) => {
    const prefix = `${asGiven(e.path).replace(/\/$/, '')}/`
    const names = Object.entries(FILES).filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
    return { value: names.map(([path, node]) => ({ name: path.slice(prefix.length), kind: node.kind, size: node.size, mtimeMs: 0, isLink: false })) }
  })
  on('process.run', async (_$: unknown, e: { argv: string[] }) => {
    seen.argv.push(e.argv.join(' '))
    if (e.argv[0] === 'git') return { value: { exitCode: 128, stdout: '', stderr: 'fatal: not a git repository' } }
    await sleep(seen.pauseMs)
    if (seen.isWaitLost) throw new Error('spawn failed')
    return { value: { exitCode: 0, stdout: '', stderr: '' } }
  })
  on('ui.toast', () => ({ value: {} }))
  on('ui.panes', () => ({ value: [] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.close', () => ({ value: {} }))
  on('state.set', (_$: unknown, e: { plugin?: string; key?: string; value?: unknown }) => {
    if (e.plugin === PLUGIN && e.key === 'waiting') seen.waiting = e.value
    return { value: { isSet: true, version: 1 } }
  })
  on('state.get', (_$: unknown, e: { plugin?: string; key?: string }) => ({ value: { value: e.plugin === PLUGIN && e.key === 'waiting' ? seen.waiting : e.plugin !== 'mod-menu' ? undefined : e.key === 'labels' ? labels : e.key === 'host' ? host : undefined } }))
  on('config.list', () => ({ value: [] }))
  on('session.end', (_$: unknown, e: { sessionId: string }) => ({ sessionId: e.sessionId }))
  on('turn.start', (_$: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('tool.check', () => ({ decision: verdict, ...(verdict === 'ask' ? { reason: 'Claude Code asks' } : {}) }))
  on('tool.call', () => {
    seen.ran++
    return { result: { text: 'ran' } }
  })
  on('ui.render', ($$: any, e: any) => {
    const { Text } = $$.ui.resolve(e)
    return <Text key="base">base</Text>
  })
  return { seen, clock }
}

const click = (band: any, key: string) => band.pointer({ type: 'down', x: 1, y: 0, button: 'left', in: key })
type Drawn = { type: string; props: Record<string, any>; children?: unknown[] }
const labelNode = (node: Drawn): Drawn | undefined => {
  if (node.props?.key === 'sub-lead' || node.props?.key === 'keycap' || node.props?.key === 'badge' || node.props?.key === 'lead') return undefined
  if (node.type === 'Text') return node
  for (const child of node.children ?? []) {
    const found = child && typeof child === 'object' ? labelNode(child as Drawn) : undefined
    if (found) return found
  }
  return undefined
}
const labelOf = async (band: any, key: string): Promise<string | undefined> => labelNode(await band.drawn({ in: key }))?.children?.join('')
// Every word an entry draws, its icon first.
const words = (node: unknown): string => (typeof node === 'string' ? node : Array.isArray(node) ? node.map(words).join('') : node ? words((node as { children?: unknown }).children) : '')
const colorOfWords = (node: unknown, spoken: string): string | undefined => {
  if (!node || typeof node !== 'object') return undefined
  const found = node as Drawn
  if (found.type === 'Text' && words(found).includes(spoken)) return found.props.color
  for (const child of found.children ?? []) {
    const color = colorOfWords(child, spoken)
    if (color) return color
  }
  return undefined
}
const wordsOf = async (band: any, key: string) => words(await band.drawn({ in: key }))
const textOf = async (band: any, pattern: RegExp) => (await band.find({ type: 'Text', text: pattern }))?.text as string | undefined
// The count after the clock mark in the AFK pill: the answered commands still waiting for Claude.
const CLOCK_COUNT = new RegExp(`[${String.fromCodePoint(0xf017)}◷](\\d+)`)
const answeredCount = async (band: any) => {
  if (!(await band.find({ key: 'blast-afk' }))) return 0
  const found = (await wordsOf(band, 'blast-afk')).match(CLOCK_COUNT)
  return found ? Number(found[1]) : 0
}

const holding = async (seen: { argv: string[] }) => {
  for (let tries = 0; tries < 200 && seen.argv.length === 0; tries++) await sleep(10)
  expect(seen.argv.length).toBeGreaterThan(0)
}

// Starts a hold, lets the idle time pass, and returns the refused call's result.
async function timeOut($: any, clock: { advance: (ms: number) => Promise<void> }, seen: { argv: string[] }, command = COMMAND, minutes = 10) {
  const call = $.tool.call({ tool: 'Bash', command })
  await holding(seen)
  await clock.advance(minutes * MINUTE)
  return JSON.stringify(await call)
}

for (const onError of ['Hold', 'Run'] as const) {
  test(`a guard that fails before its verdict refuses the command, or lets it run only when On check error says so (${onError})`, { options: { recycle: true, onError } }, async ($, on) => {
    const { seen } = world(on)
    seen.isOsLost = true
    const result = JSON.stringify(await $.tool.call({ tool: 'Bash', command: COMMAND } as never))
    expect(seen.ran).toBe(onError === 'Run' ? 1 : 0)
    if (onError === 'Hold') expect(result).toContain('did not run it')
  })
}

test('a guard that fails refuses a command whose hold had no answer, says why, and leaves one that ran alone', () => {
  const failed = (called: boolean, kind: 'timeout' | 'throw' = 'timeout') => Object.assign(async () => ({ result: 'ran' }), { called, error: { kind, budget: 1000 } })
  const refuse = (next: unknown, isFailClosed: boolean, isUndecided: boolean) => refusalOf(next as never, isFailClosed, isUndecided)
  expect(refuse(failed(false), true, true)).toContain(text.refusal.timeout)
  expect(refuse(failed(false, 'throw'), true, false)).toContain(text.refusal.error)
  // Run covers a check that broke, never a hold nobody answered.
  expect(refuse(failed(false), false, true)).toContain('did not run it')
  expect(refuse(failed(false), false, false)).toBeNull()
  expect(refuse(failed(true), true, true)).toBeNull()
})

const IDLE = { options: { idle: '10 min' } }

test('with the idle timeout Off, a card waits past any time and no chip shows', { options: { idle: 'Off' } }, async ($, on) => {
  const { seen, clock } = world(on)
  let isDone = false
  const call = $.tool.call({ tool: 'Bash', command: COMMAND }).then(result => {
    isDone = true
    return result
  })
  await holding(seen)
  await clock.advance(60 * MINUTE)
  await sleep(80)
  expect(isDone).toBe(false)

  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  expect(await band.find({ key: 'blast-wait' })).toBeUndefined()
  await click(band, 'blast-run')
  await call
  await band.unmount()
  expect(seen.ran).toBe(1)
})

test('a 2 min timeout waits through 1:59 and refuses the call at 2:00', { options: { idle: '2 min' } }, async ($, on) => {
  const { seen, clock } = world(on)
  const call = $.tool.call({ tool: 'Bash', command: COMMAND })
  await holding(seen)
  await clock.advance(2 * MINUTE - 1000)
  let isDone = false
  void call.then(() => (isDone = true))
  await sleep(60)
  expect(isDone).toBe(false)
  await clock.advance(1000)
  expect(((await call) as { deny: string }).deny).toMatch(/did not answer for 2 minutes/)
  expect(seen.ran).toBe(0)
})

test('a card nobody answers for the set time refuses the call with the idle words and never runs it', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  const call = $.tool.call({ tool: 'Bash', command: COMMAND })
  await holding(seen)

  // One minute short of the limit: still waiting.
  await clock.advance(9 * MINUTE)
  await sleep(60)
  let isDone = false
  void call.then(() => (isDone = true))
  await sleep(40)
  expect(isDone).toBe(false)

  await clock.advance(MINUTE)
  const result = (await call) as { deny: string }
  expect(seen.ran).toBe(0)
  expect(result.deny).toBe(
    'Blast radius held this command and the user did not answer for 10 minutes. The command did not run. Do not rephrase it to try again: a changed command opens a new card. Carry on with any work that does not need it; if there is none, tell the user the command is waiting for them to run or cancel from the chip, and stop.',
  )
  expect(result.deny).not.toMatch(/do not retry/i)
})

test('using the card restarts the idle time', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  const call = $.tool.call({ tool: 'Bash', command: COMMAND })
  await holding(seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await clock.advance(9 * MINUTE)
  await click(band, 'blast-cancel')
  await clock.advance(9 * MINUTE)
  await sleep(80)
  let isDone = false
  void call.then(() => (isDone = true))
  await sleep(40)
  expect(isDone).toBe(false)
  await band.input({ key: 'blast-reason', text: '', kind: 'submit' })
  await call
  await band.unmount()
})

for (const [icons, glyph] of [['nerd', String.fromCodePoint(0xea6c)], ['safe', '!']] as const) {
  test(`icons=${icons}: after a timeout the chip ends the pill row with the icon and Approve 1 command`, { options: { idle: '10 min', icons } }, async ($, on) => {
    const { seen, clock } = world(on)
    await timeOut($, clock, seen)
    const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })

    expect(await wordsOf(band, 'blast-wait')).toBe(` ${glyph} Approve 1 command `)
    // Alert red icon, the words in on-surface, on a surface-3 pill.
    expect(colorOfWords(await band.drawn({ in: 'blast-wait' }), 'Approve 1 command')).toBe(THEME.onSurface)
    const tree = JSON.stringify(await band.drawn({ in: 'blast-wait' }))
    expect(tree).toContain(THEME.alert)
    expect(tree).toContain(THEME.surface3)
    expect(JSON.stringify(await band.drawn())).toContain('blast-wait-pill')
    await band.unmount()
  })
}

test('the waiting chip draws and is still', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  const tree = JSON.stringify(await band.drawn())
  expect(tree).toContain('blast-wait-pill')
  expect(tree).not.toContain('"isBusy":true')
  expect(tree).not.toContain('"spinner":true')
  await band.unmount()
})

test('a second waiting command raises the count', { options: { idle: '10 min', icons: 'safe' } }, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  seen.argv.length = 0
  await timeOut($, clock, seen, 'rm -rf build/a.js')
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  expect(await wordsOf(band, 'blast-wait')).toBe(' ! Approve 2 commands ')
  await band.unmount()
})

test('with pill labels off the chip shows only the icon and the count', { options: { idle: '10 min', icons: 'safe' } }, async ($, on) => {
  const { seen, clock } = world(on, 'never')
  await timeOut($, clock, seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  expect(await wordsOf(band, 'blast-wait')).toBe(' ! 1 ')
  expect(await textOf(band, /Approve/)).toBeUndefined()
  await band.unmount()
})

test('a row too narrow for the words cuts the chip to the icon and the count', { options: { idle: '10 min', icons: 'safe' } }, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...bandOf(12) })
  expect(await wordsOf(band, 'blast-wait')).toBe(' ! 1 ')
  expect(await textOf(band, /Approve/)).toBeUndefined()
  await band.unmount()
})

test('hovering the chip posts its tip', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await band.pointer({ type: 'enter', x: 1, y: 0, in: 'blast-wait' })
  await band.redraw()
  expect(await textOf(band, /opens the card for rm -rf build again/)).toBeDefined()
  expect(await textOf(band, /^Approve 1 command:/)).toBeDefined()
  await band.unmount()
})

test('under mod-menu the chip draws hidden for the shared row, and this mod draws no row of its own', IDLE, async ($, on) => {
  const { seen, clock } = world(on, undefined, 'allow', true)
  await timeOut($, clock, seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  const drawn = JSON.stringify(await band.drawn())
  expect(drawn).toContain('"key":"menu-readouts-hidden"')
  expect(drawn).toContain('"key":"beacon-blast-wait"')
  expect(await band.find({ key: 'blast-wait' })).toBeUndefined()
  expect(drawn).not.toContain('"key":"menu-row"')
  await band.unmount()
})

test('a click reopens the card; Run is stored and the next identical call passes with no card, then the chip is gone', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })

  await click(band, 'blast-wait')
  expect(await labelOf(band, 'blast-cancel')).toBe(' Cancel ')
  expect(await labelOf(band, 'blast-details')).toBe(' Details ')
  expect(await labelOf(band, 'blast-run')).toBe(' Delete 2 files ')
  expect(seen.ran).toBe(0)

  await click(band, 'blast-run')
  await band.redraw()
  // Answered, but not used yet: the card and the chip are gone, the AFK pill counts it.
  expect(await band.find({ key: 'blast-run' })).toBeUndefined()
  expect(await band.find({ key: 'blast-wait' })).toBeUndefined()
  expect(await answeredCount(band)).toBe(1)

  seen.argv.length = 0
  const result = await $.tool.call({ tool: 'Bash', command: COMMAND })
  expect(JSON.stringify(result)).toContain('ran')
  expect(seen.ran).toBe(1)
  // No new hold: the call never reached the preview.
  expect(seen.argv).toEqual([])
  await band.redraw()
  expect(await answeredCount(band)).toBe(0)

  // The stored answer is used up: the same command held again.
  const again = $.tool.call({ tool: 'Bash', command: COMMAND })
  await holding(seen)
  await click(band, 'blast-cancel')
  await band.input({ key: 'blast-reason', text: '', kind: 'submit' })
  await again
  await band.unmount()
})

test('a card that breaks while it waits keeps its command on the chip, names the error, and Run there lets the next call pass', IDLE, async ($, on) => {
  const { seen } = world(on)
  seen.isWaitLost = true
  const result = (await $.tool.call({ tool: 'Bash', command: COMMAND })) as { deny: string }
  expect(seen.ran).toBe(0)
  expect(result.deny).toContain('no way to wait')
  expect(result.deny).toContain('from the chip')

  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(band, 'blast-wait')
  expect(await labelOf(band, 'blast-run')).toBe(' Delete 2 files ')
  await click(band, 'blast-run')
  await $.tool.call({ tool: 'Bash', command: COMMAND })
  expect(seen.ran).toBe(1)
  await band.unmount()
})

test('a stored Cancel with a reason refuses the next identical call with that reason, then the chip is gone', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(band, 'blast-wait')
  await click(band, 'blast-cancel')
  await band.input({ key: 'blast-reason', text: 'wrong folder', kind: 'submit' })
  await band.redraw()
  expect(await band.find({ key: 'blast-wait' })).toBeUndefined()
  expect(await answeredCount(band)).toBe(1)

  seen.argv.length = 0
  const result = JSON.stringify(await $.tool.call({ tool: 'Bash', command: COMMAND }))
  expect(seen.ran).toBe(0)
  expect(result).toContain('the user cancelled and said why: \\"wrong folder\\"')
  expect(result).toContain('Reason: Recursive deletion')
  expect(seen.argv).toEqual([])
  await band.redraw()
  expect(await answeredCount(band)).toBe(0)
  await band.unmount()
})

test('a stored answer matches the exact command text only', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(band, 'blast-wait')
  await click(band, 'blast-run')

  seen.argv.length = 0
  const other = $.tool.call({ tool: 'Bash', command: 'rm -rf build/a.js' })
  await holding(seen)
  expect(seen.ran).toBe(0)
  await click(band, 'blast-cancel')
  await band.input({ key: 'blast-reason', text: '', kind: 'submit' })
  await other
  await band.redraw()
  expect(await answeredCount(band)).toBe(1)
  await band.unmount()
})

test('asked again before any click, the command gets a fresh card and the chip goes', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  seen.argv.length = 0
  const call = $.tool.call({ tool: 'Bash', command: COMMAND })
  await holding(seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  expect(await band.find({ key: 'blast-wait' })).toBeUndefined()
  expect(await labelOf(band, 'blast-run')).toBe(' Delete 2 files ')
  await click(band, 'blast-run')
  await call
  expect(seen.ran).toBe(1)
  await band.unmount()
})

// ---- an answered command: the quiet chip and the nudge ----

test('the chip counts only the unanswered commands', { options: { idle: '10 min', icons: 'safe' } }, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  seen.argv.length = 0
  await timeOut($, clock, seen, 'rm -rf build/a.js')
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  expect(await wordsOf(band, 'blast-wait')).toBe(' ! Approve 2 commands ')
  await click(band, 'blast-wait')
  await band.redraw()
  await click(band, `blast-row-run-${(await rowKeys(band))[0]}`)
  await band.redraw()
  expect(await wordsOf(band, 'blast-wait')).toBe(' ! Approve 1 command ')
  await band.unmount()
})

for (const [icons, clockGlyph] of [['nerd', String.fromCodePoint(0xf017)], ['safe', '◷']] as const) {
  test(`icons=${icons}: once every command is answered the chip goes and the AFK pill shows a clock and the count`, { options: { idle: '10 min', icons } }, async ($, on) => {
    const { seen, clock } = world(on)
    await timeOut($, clock, seen)
    const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
    await click(band, 'blast-wait')
    await click(band, 'blast-run')
    await band.unmount()
    // A fresh mount: the pointer rests nowhere, so no hover tint.
    const quiet = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
    expect(await quiet.find({ key: 'blast-wait' })).toBeUndefined()
    const pill = await wordsOf(quiet, 'blast-afk')
    expect(pill).toContain(` ${clockGlyph}1`)
    expect(pill).not.toContain('Approved')
    await quiet.unmount()
  })
}

test('several answered Runs count in the AFK pill', { options: { idle: '10 min', icons: 'safe' } }, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  seen.argv.length = 0
  await timeOut($, clock, seen, 'rm -rf build/a.js')
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(band, 'blast-wait')
  await band.redraw()
  await click(band, 'blast-all-run')
  await band.redraw()
  expect(await band.find({ key: 'blast-wait' })).toBeUndefined()
  expect(await wordsOf(band, 'blast-afk')).toContain(' ◷2')
  await band.unmount()
})

test('with one answered and one open, the Approve chip stays and the AFK pill counts the answered one', { options: { idle: '10 min', icons: 'safe' } }, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  seen.argv.length = 0
  await timeOut($, clock, seen, 'rm -rf build/a.js')
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(band, 'blast-wait')
  await band.redraw()
  await click(band, `blast-row-run-${(await rowKeys(band))[0]}`)
  await band.redraw()
  expect(await wordsOf(band, 'blast-wait')).toBe(' ! Approve 1 command ')
  expect(await wordsOf(band, 'blast-afk')).toContain(' ◷1')
  await band.unmount()
})

test('the AFK pill tip names the answered commands: "approved" with every Run, "answered" with a Cancel', { options: { idle: '10 min', icons: 'safe' } }, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(band, 'blast-wait')
  await click(band, 'blast-run')
  await band.unmount()

  const quiet = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await quiet.pointer({ type: 'enter', x: 1, y: 0, in: 'blast-afk' })
  await quiet.redraw()
  expect(await textOf(quiet, /^Approved · waiting for Claude:/)).toBeDefined()
  expect(await textOf(quiet, /Approved\. It runs when Claude asks for it again\./)).toBeDefined()
  await quiet.unmount()

  seen.argv.length = 0
  await timeOut($, clock, seen, 'rm -rf build/a.js')
  const again = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(again, 'blast-wait')
  await click(again, 'blast-cancel')
  await again.input({ key: 'blast-reason', text: '', kind: 'submit' })
  await again.redraw()
  expect(await again.find({ key: 'blast-wait' })).toBeUndefined()
  await again.pointer({ type: 'enter', x: 1, y: 0, in: 'blast-afk' })
  await again.redraw()
  expect(await textOf(again, /^2 answered · waiting for Claude:/)).toBeDefined()
  await again.unmount()
})

const nudgeFor = (command: string) =>
  `The user approved a command blast-radius held earlier. If it is still needed, run it again exactly as written below, so the stored approval applies. If it is no longer needed, because it was done another way or superseded, say so and do not run it.\n\n\`\`\`\n${command}\n\`\`\``

test('Run on a reopened card nudges the session once, with the exact command in a code block', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen, 'rm -rf   build\n')
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  expect(seen.sent).toEqual([])
  await click(band, 'blast-wait')
  expect(seen.sent).toEqual([])
  await click(band, 'blast-run')
  await sleep(20)
  expect(seen.sent).toEqual([nudgeFor('rm -rf   build')])
  await band.unmount()
})

test('Run on a reopened card mid-turn rides once on the next main-loop tool result, never on a subagent one, and sends no prompt', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen, 'rm -rf build')
  await $.turn.start({ text: '', turnId: 't1' })
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(band, 'blast-wait')
  await click(band, 'blast-run')
  await sleep(20)
  expect(seen.sent).toEqual([])
  const sub = await $.tool.call({ tool: 'Read', file_path: 'a.txt', agentId: 'sub-1' } as never)
  expect(sub.context).toBeUndefined()
  const main = await $.tool.call({ tool: 'Read', file_path: 'a.txt' } as never)
  expect(main.context).toEqual([nudgeFor('rm -rf build')])
  const later = await $.tool.call({ tool: 'Read', file_path: 'b.txt' } as never)
  expect(later.context).toBeUndefined()
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: '' } as never)
  await sleep(20)
  expect(seen.sent).toEqual([])
  await band.unmount()
})

test('a mid-turn Run that no tool call carried reaches Claude as a prompt once the turn ends', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen, 'rm -rf build')
  await $.turn.start({ text: '', turnId: 't1' })
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(band, 'blast-wait')
  await click(band, 'blast-run')
  await sleep(20)
  expect(seen.sent).toEqual([])
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: '' } as never)
  await sleep(20)
  expect(seen.sent).toEqual([nudgeFor('rm -rf build')])
  await band.unmount()
})

test('a command longer than 80 characters reaches the nudge whole, and retried from it the stored Run applies', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  const long = `rm -rf ${'build/'.repeat(20)}cache\n`
  expect(long.trimEnd().length).toBeGreaterThan(80)
  await timeOut($, clock, seen, long)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(band, 'blast-wait')
  await click(band, 'blast-run')
  await sleep(20)
  expect(seen.sent).toEqual([nudgeFor(long.trimEnd())])
  expect(seen.sent[0]).not.toMatch(/\.\.\./)
  await $.tool.call({ tool: 'Bash', command: long.trimEnd() })
  expect(seen.ran).toBe(1)
  await band.unmount()
})

test('Cancel on a reopened card sends no nudge', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(band, 'blast-wait')
  await click(band, 'blast-cancel')
  await band.input({ key: 'blast-reason', text: 'no', kind: 'submit' })
  await sleep(20)
  expect(seen.sent).toEqual([])
  await band.unmount()
})

test('the retry applies the stored Run at once and the chip is gone', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(band, 'blast-wait')
  await click(band, 'blast-run')
  await sleep(20)
  expect(seen.sent.length).toBe(1)
  await band.redraw()
  expect(await answeredCount(band)).toBe(1)
  await $.tool.call({ tool: 'Bash', command: COMMAND })
  expect(seen.ran).toBe(1)
  await band.redraw()
  expect(await answeredCount(band)).toBe(0)
  await band.unmount()
})

const rowKeys = async (band: any) => {
  const found: number[] = []
  for (let id = 1; id < 40; id++) if (await band.find({ key: `blast-row-run-${id}` })) found.push(id)
  return found
}

test('a chip click while another card is up joins both in one list; Run all runs the live one and nudges for the other', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  seen.argv.length = 0
  const call = $.tool.call({ tool: 'Bash', command: 'rm -rf build/b.js' })
  await holding(seen)
  await clock.advance(SECOND)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(band, 'blast-wait')
  await band.redraw()
  expect((await rowKeys(band)).length).toBe(2)
  // A second click on the chip adds nothing.
  await click(band, 'blast-wait')
  await band.redraw()
  expect((await rowKeys(band)).length).toBe(2)
  await click(band, 'blast-all-run')
  await call
  await sleep(20)
  expect(seen.ran).toBe(1)
  expect(seen.sent).toEqual([nudgeFor(COMMAND)])
  await band.unmount()
})

test('one chip click opens every waiting command; Run all sends one nudge with each, and each then runs once', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  const commands = [COMMAND, 'rm -rf build/a.js']
  for (const command of commands) {
    seen.argv.length = 0
    await timeOut($, clock, seen, command)
  }
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(band, 'blast-wait')
  await band.redraw()
  expect(await labelOf(band, 'blast-all-run')).toBe(' Run all 2 ')
  await click(band, 'blast-all-run')
  await sleep(20)
  expect(seen.sent.length).toBe(1)
  for (const command of commands) expect(seen.sent[0]).toContain(`\`\`\`\n${command}\n\`\`\``)
  for (const command of commands) await $.tool.call({ tool: 'Bash', command })
  expect(seen.ran).toBe(2)
  await band.unmount()
})

test('each row counts its own time, and one that runs out leaves the other', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  const first = $.tool.call({ tool: 'Bash', command: COMMAND })
  await holding(seen)
  await settle(clock, 4 * MINUTE)
  const second = $.tool.call({ tool: 'Bash', command: 'rm -rf build/a.js' })
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  for (let tries = 0; tries < 200 && (await rowKeys(band)).length < 2; tries++) {
    await sleep(10)
    await band.redraw()
  }
  const times = ((await band.findAll({ type: 'Text', text: /^(\d+ min|\d+ s)$/ })) as { text: string }[]).map(each => each.text)
  expect(times).toEqual(['6 min', '10 min'])
  await settle(clock, 6 * MINUTE)
  expect(((await first) as { deny: string }).deny).toMatch(/did not answer for 10 minutes/)
  await band.redraw()
  expect(await rowKeys(band)).toEqual([])
  await clock.advance(SECOND)
  await click(band, 'blast-run')
  await second
  expect(seen.ran).toBe(1)
  await band.unmount()
})

test('a command below the fold loses no time until it is drawn', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  // Six waits at the usual pace keep the engine too busy to finish in time.
  seen.pauseMs = 40
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  const calls: Promise<unknown>[] = []
  for (let at = 0; at < 6; at++) {
    calls.push($.tool.call({ tool: 'Bash', command: `make deploy TARGET=prod N=${at}` }))
    await sleep(30)
  }
  await band.redraw()
  expect((await rowKeys(band)).length).toBe(5)
  let isLastDone = false
  void calls[5]!.then(() => (isLastDone = true))
  await settle(clock, 9 * MINUTE)
  await settle(clock, MINUTE)
  await Promise.all(calls.slice(0, 5))
  await sleep(40)
  expect(isLastDone).toBe(false)
  await clock.advance(SECOND)
  await band.redraw()
  await click(band, 'blast-run')
  await calls[5]
  expect(seen.ran).toBe(1)
  await band.unmount()
})

test('with the idle timeout Off, a Bash permission ask stays Claude Code\'s own prompt: no card, verdict unchanged', { options: { idle: 'Off' } }, async ($, on) => {
  const { seen } = world(on, undefined, 'ask')
  const verdict = await $.tool.check({ tool: 'Bash', input: { command: 'npm publish' } })
  expect(verdict).toMatchObject({ decision: 'ask', reason: 'Claude Code asks' })
  const risky = await $.tool.check({ tool: 'Bash', input: { command: COMMAND } })
  expect(risky).toMatchObject({ decision: 'ask', reason: 'Claude Code asks' })
  expect(seen.argv).toEqual([])
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  expect(await band.find({ key: 'blast-run' })).toBeUndefined()
  await band.unmount()
})

// The approval lives only in memory: a file any tool can write must never vouch for a Run.
test('a Run pressed on the card writes no file', async ($, on) => {
  const { seen } = world(on)
  const writes: string[] = []
  on('fs.write', (_$: unknown, e: { path: string }) => {
    writes.push(asGiven(e.path))
    return { value: undefined }
  })
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  const ran = $.tool.call({ tool: 'Bash', command: COMMAND })
  await holding(seen)
  await click(band, 'blast-run')
  await ran
  await band.unmount()
  expect(writes).toEqual([])
})

// ---- the idle countdown on the card's top edge ----

const SECOND = 1000
const EDGE_TEXT = /Sets this aside in/
// The edge's three runs: the muted lead, the timed value, the muted clause.
const edgeOf = async (band: any) => {
  const lead = await band.find({ type: 'Text', text: EDGE_TEXT })
  const time = await band.find({ type: 'Text', text: /^(\d+ min|\d+ s)$/ })
  const tail = await band.find({ type: 'Text', text: /Claude keeps going/ })
  return { lead, time, tail }
}
const colorOf = (found: any): string | undefined => found?.props?.color ?? found?.color
// Lets the hold's poll see the clock move.
const settle = async (clock: { advance: (ms: number) => Promise<void> }, ms: number) => {
  await clock.advance(ms)
  await sleep(60)
}

test('countdown: whole minutes rounded up, then seconds, with the tone going warn at 2 min and alert in the last minute', () => {
  const total = 10 * MINUTE
  expect(countdownOf(10 * MINUTE, total)).toEqual({ time: '10 min', color: THEME.onSurface })
  expect(countdownOf(9.5 * MINUTE, total)).toEqual({ time: '10 min', color: THEME.onSurface })
  expect(countdownOf(2 * MINUTE + 1, total)).toEqual({ time: '3 min', color: THEME.onSurface })
  expect(countdownOf(2 * MINUTE, total)).toEqual({ time: '2 min', color: THEME.warn })
  expect(countdownOf(MINUTE + 59 * SECOND, total)).toEqual({ time: '2 min', color: THEME.warn })
  expect(countdownOf(MINUTE, total)).toEqual({ time: '1 min', color: THEME.warn })
  expect(countdownOf(42 * SECOND, total)).toEqual({ time: '42 s', color: THEME.alert })
  expect(countdownOf(41.2 * SECOND, total)).toEqual({ time: '42 s', color: THEME.alert })
  expect(countdownOf(-5, total)).toEqual({ time: '0 s', color: THEME.alert })
})

test('countdown: a short timeout scales its thresholds, so a 2 min one starts calm, warns at half and alerts in the last quarter', () => {
  const total = 2 * MINUTE
  expect(countdownOf(2 * MINUTE, total)).toEqual({ time: '2 min', color: THEME.onSurface })
  expect(countdownOf(61 * SECOND, total)).toEqual({ time: '2 min', color: THEME.onSurface })
  expect(countdownOf(MINUTE, total)).toEqual({ time: '1 min', color: THEME.warn })
  expect(countdownOf(30 * SECOND, total)).toEqual({ time: '30 s', color: THEME.warn })
  expect(countdownOf(29 * SECOND, total)).toEqual({ time: '29 s', color: THEME.alert })
  // 5 min and longer keep the picked 2 min and 1 min marks.
  expect(countdownOf(2 * MINUTE, 5 * MINUTE).color).toBe(THEME.warn)
  expect(countdownOf(59 * SECOND, 5 * MINUTE).color).toBe(THEME.alert)
})

test('countdown: the whole sentence when it fits, then without its clause, then nothing', () => {
  const full = 'Sets this aside in 10 min, Claude keeps going'
  const total = 10 * MINUTE
  expect(countdownParts(10 * MINUTE, full.length + 2, total)).toMatchObject({ lead: 'Sets this aside in ', time: '10 min', tail: ', Claude keeps going' })
  expect(countdownParts(10 * MINUTE, full.length + 1, total)).toMatchObject({ tail: '' })
  expect(countdownParts(10 * MINUTE, 'Sets this aside in 10 min'.length + 2, total)).toMatchObject({ tail: '' })
  expect(countdownParts(10 * MINUTE, 'Sets this aside in 10 min'.length + 1, total)).toBeNull()
})

test('countdown: the card draws it at 9:30 left as 10 min, muted words and an on-surface time', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  const call = $.tool.call({ tool: 'Bash', command: COMMAND })
  await holding(seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await settle(clock, 30 * SECOND)
  await band.redraw()
  const { lead, time, tail } = await edgeOf(band)
  expect(lead.text).toBe(' Sets this aside in ')
  expect(time.text).toBe('10 min')
  expect(tail.text).toBe(', Claude keeps going ')
  expect([colorOf(lead), colorOf(time), colorOf(tail)]).toEqual([THEME.muted, THEME.onSurface, THEME.muted])
  await click(band, 'blast-run')
  await call
  await band.unmount()
})

test('countdown: 1:59 left reads 2 min in warn, and 0:42 left reads 42 s in alert, the words staying muted', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  const call = $.tool.call({ tool: 'Bash', command: COMMAND })
  await holding(seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await settle(clock, 8 * MINUTE + 1 * SECOND)
  await band.redraw()
  let edge = await edgeOf(band)
  expect([edge.time.text, colorOf(edge.time), colorOf(edge.lead)]).toEqual(['2 min', THEME.warn, THEME.muted])
  await settle(clock, 77 * SECOND)
  await band.redraw()
  edge = await edgeOf(band)
  expect([edge.time.text, colorOf(edge.time), colorOf(edge.lead), colorOf(edge.tail)]).toEqual(['42 s', THEME.alert, THEME.muted, THEME.muted])
  await click(band, 'blast-run')
  await call
  await band.unmount()
})

test('countdown: with the idle timeout Off the edge draws nothing', { options: { idle: 'Off' } }, async ($, on) => {
  const { seen } = world(on)
  const call = $.tool.call({ tool: 'Bash', command: COMMAND })
  await holding(seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  expect(await band.find({ type: 'Text', text: EDGE_TEXT })).toBeUndefined()
  await click(band, 'blast-run')
  await call
  await band.unmount()
})

test('countdown: using the card sets it back to the full time', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  const call = $.tool.call({ tool: 'Bash', command: COMMAND })
  await holding(seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await settle(clock, 9 * MINUTE)
  await band.redraw()
  expect((await edgeOf(band)).time.text).toBe('1 min')
  await click(band, 'blast-cancel')
  await band.redraw()
  const edge = await edgeOf(band)
  expect([edge.time.text, colorOf(edge.time)]).toEqual(['10 min', THEME.onSurface])
  await band.input({ key: 'blast-reason', text: '', kind: 'submit' })
  await call
  await band.unmount()
})

test('countdown: a narrow card drops the clause first, then the whole countdown, and the title stays', IDLE, async ($, on) => {
  const { seen } = world(on)
  const call = $.tool.call({ tool: 'Bash', command: COMMAND })
  await holding(seen)
  let band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...bandOf(60) })
  let edge = await edgeOf(band)
  expect([edge.lead.text, edge.time.text, edge.tail]).toEqual([' Sets this aside in ', '10 min', undefined])
  expect(await band.find({ type: 'Text', text: text.card.title })).toBeDefined()
  await band.unmount()
  band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...bandOf(40) })
  edge = await edgeOf(band)
  expect([edge.lead, edge.time, edge.tail]).toEqual([undefined, undefined, undefined])
  expect(await band.find({ type: 'Text', text: text.card.title })).toBeDefined()
  await click(band, 'blast-run')
  await call
  await band.unmount()
})

test('countdown: redraws once a minute, then once a second in the last minute, and not between', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  let draws = 0
  on('ui.invalidate', () => {
    draws++
    return { value: undefined }
  })
  const call = $.tool.call({ tool: 'Bash', command: COMMAND })
  await holding(seen)
  const drawsAfter = async (ms: number) => {
    const before = draws
    await settle(clock, ms)
    return draws - before
  }
  // 10 min shows until 9:00 left: half a minute changes nothing, the next half minute shows 9 min.
  expect(await drawsAfter(30 * SECOND)).toBe(0)
  expect(await drawsAfter(30 * SECOND)).toBe(1)
  // Down to 2 min left, one redraw per minute and none between.
  for (let minute = 0; minute < 7; minute++) {
    expect(await drawsAfter(30 * SECOND)).toBe(0)
    expect(await drawsAfter(30 * SECOND)).toBe(1)
  }
  // 2 min shows until 1:00 left.
  expect(await drawsAfter(59 * SECOND)).toBe(0)
  expect(await drawsAfter(1 * SECOND)).toBe(1)
  // Inside the last minute each second is a redraw.
  expect(await drawsAfter(1 * SECOND)).toBe(1)
  expect(await drawsAfter(1 * SECOND)).toBe(1)
  expect(await drawsAfter(0)).toBe(0)
  await clock.advance(MINUTE)
  await call
})

// ---- a reload: the module starts empty and reads the list back from $.state ----

// One entry exactly as the mod saves it: the first test below checks that the shape still matches.
const KEPT = {
  held: {
    command: COMMAND,
    risk: { kind: 'rm', label: 'rm', reason: 'Recursive deletion (rm -r/rm -rf)', targets: ['build'], args: [], dir: null },
    report: { summary: '2 files', groups: [], note: '' },
    plain: { verb: 'Delete 2 files', run: 'Delete 2 files', does: 'Removes the folder.', undo: 'No undo.' },
    decision: 'idle',
  },
  answer: null as { decision: 'run' | 'cancel' } | null,
}

test('a command that falls to the chip is saved with its card, its answer too, and leaves the list once used', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  const saved = () => seen.waiting as (typeof KEPT)[]
  expect(saved()).toHaveLength(1)
  expect(saved()[0]!.answer).toBeNull()
  for (const part of ['risk', 'report', 'plain'] as const) expect(Object.keys(saved()[0]!.held[part])).toEqual(expect.arrayContaining(Object.keys(KEPT.held[part])))

  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(band, 'blast-wait')
  await click(band, 'blast-run')
  expect(saved()[0]!.answer).toEqual({ decision: 'run' })

  await $.tool.call({ tool: 'Bash', command: COMMAND })
  expect(seen.ran).toBe(1)
  expect(saved()).toEqual([])
  await band.unmount()
})

test('after a reload the chip still lists the command, and Run there lets the next call pass', IDLE, async ($, on) => {
  const { seen } = world(on, undefined, 'allow', false, [KEPT])
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  await click(band, 'blast-wait')
  expect(await labelOf(band, 'blast-run')).toBe(' Delete 2 files ')
  await click(band, 'blast-run')
  await $.tool.call({ tool: 'Bash', command: COMMAND })
  expect(seen.ran).toBe(1)
  await band.unmount()
})

test('an answer given before the reload applies to the very first call after it, once', IDLE, async ($, on) => {
  const { seen } = world(on, undefined, 'allow', false, [{ ...KEPT, answer: { decision: 'run' } }])
  await $.tool.call({ tool: 'Bash', command: COMMAND })
  expect(seen.ran).toBe(1)
  expect(seen.argv).toEqual([])
  expect(seen.waiting).toEqual([])
})

test('a saved entry with no card to draw is dropped, and never counts as an answer', IDLE, async ($, on) => {
  const { seen, clock } = world(on, undefined, 'allow', false, [{ held: { command: COMMAND }, answer: { decision: 'run' } }, 'junk', null])
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  expect(await band.find({ key: 'blast-wait' })).toBeUndefined()
  await timeOut($, clock, seen)
  expect(seen.ran).toBe(0)
  await band.unmount()
})

for (const [reason, left] of [['clear', 0], ['unload', 1]] as const) {
  test(`session.end with ${reason} leaves ${left} saved`, IDLE, async ($, on) => {
    const { seen, clock } = world(on)
    await timeOut($, clock, seen)
    await $.session.end({ reason, sessionId: 's1', resume: {} } as never)
    expect(seen.waiting).toHaveLength(left)
  })
}

test('the chip goes when the session ends', IDLE, async ($, on) => {
  const { seen, clock } = world(on)
  await timeOut($, clock, seen)
  const band = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
  expect(await band.find({ key: 'blast-wait' })).toBeDefined()
  await $.session.end({ reason: 'other', sessionId: 's1', resume: {} } as never)
  await band.redraw()
  expect(await band.find({ key: 'blast-wait' })).toBeUndefined()
  await band.unmount()
})
