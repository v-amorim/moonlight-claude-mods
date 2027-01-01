// mod-blast-radius / hooks/register.tsx, by v-amorim
// Wires the mod into the engine: holds risky Bash commands, draws the card, pane and settings.
import type { ConfigValue, EngineInterface, Register, RenderElement, SessionMessage } from 'claude-code'

import { cardFill, cardGap, detectNerd, FOOTER_ROWS, lookFor, paneFooter, section, titleEdge, type IconMode, type Look, withMark } from './look'
import { entryCells, isTipMessage, tipText, type EntryMessage, type EntryProps, type Tip, type TipMessage } from './entry'
import { hiddenReadouts, labelsOf, pill, pillRow, splitRow, tabRow, tipLine, type LabelsMode } from './pills'
import { PACE_MS, paced } from './pace'
import { relayedTo } from './relay'
import { TOAST_MS, ToastList, toastCards } from './toasts'
import { ACTION_EXTRA, ACTION_GAP, actionLabels, canOpenDoes, cardRows, cutEnd, HOTKEY, midCut, plainFor, segmentsOf, stepsView, whyOf, type Plain } from './explain'
import { DESCRIBED_SCHEMA, describePrompt, parseDescribed, recentPrompts, SYSTEM, verdictOf, type Described } from './haiku'
import { colorLines, colorStep, LEGEND, wrapSpans, type Role, type Span } from './syntax'
import { measure, tilde, type Io, type Report } from './preview'
import { afkFloor, CHECKS, compileRules, errorRisk, evaluate, type Risk, type Session, type UserRule } from './risk'
import { choiceCells, type ChoiceProps } from './choice'
import { countdownOf, countdownParts } from './countdown'
import { refusalOf } from './failed'
import { outsideTargets, planRecycle, sessionRoot } from './recycle'
import { approvalKey, approveOutside, birthArgv, compileKeep, parseBirths, type Keep, type OutsideFs } from './outside'
import { native } from './paths'
import { actionReveals, openSetting, settingChoice, settingsBody, type Action, type Previews } from './settings'
import { recordSpend } from './spend'
import style from './style'
import text from './text'
import { decodeAll, fill, MARK, mix, SYNTAX, THEME, WASH } from './theme'
import { SHELL_TOOLS, familyOf, isRefusal, settle, summarize, tally, upsert, verdictOfCheck, type Check, type Counts, type Verdict } from './checks'
import marks from './marks'

const SETTINGS_PANE = 'blast-radius-settings'
const LIST_PANE = 'blast-radius-list'
const DETAILS_TAB = 'mod-blast-radius-details-tab'
const SETTINGS_TAB = 'mod-blast-radius-settings-tab'
const RULES_FILE = '.claude/mods-data/mod-blast-radius/rules.json'
const KEEP_FILE = 'mods-data/mod-blast-radius/keep.json'
const BUILT_IN = [...new Set(CHECKS.map(check => check.reason))]

type Unit = { one: string; many: string }
const plural = (count: number, unit: Unit) => fill(count === 1 ? unit.one : unit.many, { n: count })

type Decision = 'run' | 'cancel' | 'interrupted' | 'error' | 'idle'
// isDescribing: Haiku is still writing the card's words.
// isFull: the Details pane shows the whole command, not its first rows; isDoesOpen: the card shows its whole sentence, not two rows.
// joinedAt: when it came on screen; isQuiet: another card of the same batch toasts for it.
type Held = { id: number; joinedAt: number; isQuiet?: boolean; command: string; risk: Risk; report: Report | null; plain: Plain | null; decision: Decision | null; described?: Described; isDescribing?: boolean; isFull?: boolean; isDoesOpen?: boolean; isAsking?: boolean; isStored?: boolean; touchedAt?: number; leftMs?: number; limitMs?: number; draft?: string; reason?: string }

// Commands whose card timed out, by exact text: the chip lists them and a stored answer waits for the next identical call.
type Waiting = { held: Held; answer: { decision: 'run' | 'cancel'; reason?: string } | null }
const waiting = new Map<string, Waiting>()
// Trailing whitespace is dropped from the key: a command retried from the nudge's code block loses its final newline.
const keyOf = (command: string) => command.trimEnd()
// One read shared by every caller: a call that did not wait for it could miss an answer already given.
let waitingLoad: Promise<void> | null = null

const isWaiting = (each: any): each is Waiting =>
  typeof each?.held?.command === 'string' && Boolean(each.held.risk && each.held.report && each.held.plain) && (each.answer === null || each.answer?.decision === 'run' || each.answer?.decision === 'cancel')

// $.state keeps the list across a reload, which clears the map.
function loadWaiting($: EngineInterface) {
  waitingLoad ??= (async () => {
    try {
      const kept: unknown = (await $.state.get({ plugin: 'mod-blast-radius', key: 'waiting' }))?.value
      for (const each of Array.isArray(kept) ? kept.filter(isWaiting) : []) if (!waiting.has(keyOf(each.held.command))) waiting.set(keyOf(each.held.command), each)
    } catch {
      // Nothing kept: no command is waiting.
    }
  })()
  return waitingLoad
}

async function keepWaiting($: EngineInterface) {
  try {
    await $.state.set({ plugin: 'mod-blast-radius', key: 'waiting' }, JSON.parse(JSON.stringify([...waiting.values()])))
  } catch {
    // The chip still works from the map; only a reload would lose it.
  }
}
const WAIT_CHIP = 'blast-wait'

// The AFK pass ends at afkUntil (Infinity: never, 0: off); afkRan holds what ran with no card during it.
const AFK_CHIP = 'blast-afk'
const AFK_MINUTES = [15, 30, 60]
const AFK_RAN_MAX = 50
// During a pass, how long a command that always waits keeps its card up before it falls to the chip.
const AFK_CARD_MS = 60000
const AFK_OFF_COLOR = THEME.muted
let afkUntil = 0
let afkTotal = 0
let afkRan: string[] = []
let afkTick = 0
let isAfkLoaded = false
// $.state is per session, so a /clear leaves the pass saved under the old one until the next turn saves it again.
let isAfkCleared = false

const MORE = 'blast-more'
const DOES_MORE = 'blast-does-more'
const REASON_FIELD = 'blast-reason'
const REASON_SEND = 'blast-reason-send'
const REASON_BACK = 'blast-reason-back'
// The list's controls; all but More and Back carry the ids they were drawn with, as in `blast-all-run:3,4`, so a click answers only those.
const LIST_OPEN = 'blast-open'
const LIST_RUN = 'blast-row-run'
const LIST_CANCEL = 'blast-row-cancel'
const LIST_RUN_ALL = 'blast-all-run'
const LIST_CANCEL_ALL = 'blast-all-cancel'
const LIST_MORE = 'blast-list-more'
const LIST_BACK = 'blast-back'
// Rows drawn before "more" is pressed.
const LIST_ROWS = 5
const TIME_CELLS = 6
// Wider than any row, so the place comes whole and is cut once.
const PLACE_WIDTH = 200
// A click this soon after the list changed was aimed at what stood there before.
const SETTLE_MS = 400
// Claude reads the reason in one line, so a long one is cut here.
const REASON_MAX = 300
const DESCRIBE_CAP = 500
// The Details pane's full command: this many rows closed, and at most this many opened.
const FULL_ROWS = 12
const FULL_ROWS_OPEN = 400

// The person's settings (userConfig), fixed per activation: a change reloads the mod.
let isEnabled = true
// Opt-in, off by default: no held command is sent to Haiku: the card keeps the rule's words and the preview.
let isExplaining = false
// Opt-in: ms a card waits with no answer before its call is refused; 0 never.
let idleMs = 0
// On check error: Hold (the default) holds a command whose check failed; Run lets it through.
let isFailClosed = true
// Opt-in: a plain rm inside the session folder goes to the OS bin, with no card.
let isBinning = false
// Opt-in: a risky command measured harmless still shows the card.
let isAlwaysCard = false
let iconMode: IconMode = 'auto'
let look: Look = lookFor(false)

// Every measured command with no answer yet, in the order it came: subagents' calls overlap, and the chip reopens older ones.
let queue: Held[] = []
let lastId = 0
// The one drawn as a full card; null while the list draws.
let held: Held | null = null
// The one the person opened from the list or started to use; it stays in full when others join. Ends when it is answered or on Back.
let opened: Held | null = null
// The list's reason field: whom it cancels and what is typed so far.
let asking: { ids: number[]; draft: string } | null = null
// The person pressed "4 more"; ends when the list does.
let isListOpen = false
// What the last redraw left out: a command nobody could see loses no time.
let undrawn = new Set<number>()
// When a command last joined or left others on screen, which moves the buttons under the pointer.
let shiftedAt = Number.NEGATIVE_INFINITY

function refocus() {
  const isQueued = (id: number) => queue.some(card => card.id === id)
  if (asking) asking.ids = asking.ids.filter(isQueued)
  if (asking?.ids.length === 0) asking = null
  if (opened && !isQueued(opened.id)) opened = null
  if (queue.length < 2) isListOpen = false
  held = opened ?? (queue.length === 1 && !asking ? queue[0]! : null)
}
let note = ''
let working = false
// The control under the pointer, from its tip post: the card's tip row and the Details footer show it.
let hovered: TipMessage | null = null

const hoveredTip = (): Tip | null => (hovered?.id && hovered.label ? { glyph: hovered.glyph ?? '', label: hovered.label, text: hovered.text ?? '' } : null)

// A band redraw can replace a hovered entry, whose leave and quiet timer then never come, so a band tip ends on its own.
const BAND_TIP_MS = 5000
let bandTipAt = 0
// The tip the band stopped showing; the Details footer keeps its own.
let bandExpired: TipMessage | null = null

function expireBandTip($: EngineInterface) {
  const at = ++bandTipAt
  $.clock.after(BAND_TIP_MS, () => {
    if (at !== bandTipAt || !hovered?.id) return
    bandExpired = hovered
    $.ui.invalidate('ui.render')
  })
}

function hover($: EngineInterface, tip: TipMessage) {
  hovered = tip
  if (tip.id) expireBandTip($)
  $.ui.invalidate('ui.render')
}
let actions: Action[] = []
let previews: Previews | undefined

// A repo's own config can run code (fsmonitor, hooks), and the preview runs before the person answers; git reads /dev/null as NUL on Windows.
const GIT_SAFETY = ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null']

const ioOf = ($: EngineInterface): Io => ({
  cwd: () => $.session.cwd(),
  home: async () => (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '',
  run: (argv, cwd) => $.process.run(argv[0] === 'git' ? ['git', ...GIT_SAFETY, ...argv.slice(1)] : argv, { cwd, timeoutMs: 15000 }),
  list: path => $.fs.list(path),
  stat: path => $.fs.stat(path),
  env: name => folderVar($, name),
})

// The validator wants literal names, and only folder variables are ever read: see FOLDER_VARS in preview.ts.
async function folderVar($: EngineInterface, name: string) {
  switch (name.toUpperCase()) {
    case 'TEMP': return $.env.get('TEMP')
    case 'TMP': return $.env.get('TMP')
    case 'TMPDIR': return $.env.get('TMPDIR')
    case 'HOME': return (await $.env.get('HOME')) ?? $.env.get('USERPROFILE')
    case 'USERPROFILE': return $.env.get('USERPROFILE')
    case 'APPDATA': return $.env.get('APPDATA')
    case 'LOCALAPPDATA': return $.env.get('LOCALAPPDATA')
    default: return undefined
  }
}

// Nerd glyphs when the setting asks for them, or on auto when the terminal's font is a Nerd Font.
async function detectLook($: EngineInterface) {
  if (iconMode !== 'auto') return lookFor(iconMode === 'nerd')
  const env = {
    WT_SESSION: await $.env.get('WT_SESSION'),
    TERM_PROGRAM: await $.env.get('TERM_PROGRAM'),
    ITERM_PROFILE: await $.env.get('ITERM_PROFILE'),
    KITTY_WINDOW_ID: await $.env.get('KITTY_WINDOW_ID'),
    ALACRITTY_WINDOW_ID: await $.env.get('ALACRITTY_WINDOW_ID'),
    GNOME_TERMINAL_SCREEN: await $.env.get('GNOME_TERMINAL_SCREEN'),
    KONSOLE_VERSION: await $.env.get('KONSOLE_VERSION'),
  }
  const host = {
    localAppData: ((await $.env.get('LOCALAPPDATA')) ?? '').replace(/\\/g, '/'),
    home: ((await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '').replace(/\\/g, '/'),
    read: (path: string) => $.fs.read(path).then(String),
    run: async (argv: string[]) => {
      const result = await $.process.run(argv, { timeoutMs: 5000 })
      if (result.exitCode !== 0) throw new Error(result.stderr)
      return result.stdout
    },
  }
  return lookFor(await detectNerd(env, host))
}

// Reading the terminal's settings takes a while, so on auto the last answer, kept in this mod's store, draws until it returns.
async function savedLook($: EngineInterface) {
  if (iconMode !== 'auto') return look
  try {
    const nerd = await $.store.get('look-nerd')
    return typeof nerd === 'boolean' ? lookFor(nerd) : look
  } catch {
    return look
  }
}

async function saveLook($: EngineInterface) {
  try {
    await $.store.set('look-nerd', look.nerd)
  } catch {
    // Without a store the mod still draws; it only starts from safe again next time.
  }
}

// Hooks of one event run in turn, so the slow font check runs beside them instead of holding up every mod after this one.
let lookLoad: Promise<void> | null = null

function loadLook($: EngineInterface) {
  lookLoad ??= (async () => {
    look = await savedLook($)
    void detectLook($).then(async found => {
      const isChanged = found.nerd !== look.nerd
      look = found
      await saveLook($)
      if (isChanged) $.ui.invalidate('ui.render')
    }).catch(() => {
      // A failed check keeps the icons drawn now.
    })
  })()
  return lookLoad
}

// error: the file as a whole could not be used, so the person's rules are missing from every verdict.
type Rules = { path: string; mtimeMs: number; rules: UserRule[]; notes: string[]; error?: string }
let rulesCache: Rules | null = null

// Claude's config folder: CLAUDE_CONFIG_DIR when set, else ~/.claude. The literal name is for the host's static scan.
async function configDir($: EngineInterface) {
  const custom = ((await $.env.get('CLAUDE_CONFIG_DIR')) ?? '').trim()
  const dir = custom || `${(await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? ''}/.claude`
  return dir.replace(/\\/g, '/').replace(/\/+$/, '')
}

// rules.json, re-read only when its mtime moves; a missing or broken file never disables the built-in checks.
async function loadRules($: EngineInterface): Promise<Rules> {
  const path = `${await configDir($)}/${RULES_FILE.replace('.claude/', '')}`
  try {
    const stat = await $.fs.stat(path).catch(() => null)
    if (!stat) return (rulesCache = { path, mtimeMs: -1, rules: [], notes: [] })
    if (rulesCache?.path === path && rulesCache.mtimeMs === stat.mtimeMs) return rulesCache
    const { rules, notes, isBroken } = compileRules(String(await $.fs.read(path)))
    return (rulesCache = { path, mtimeMs: stat.mtimeMs, rules, notes, ...(isBroken ? { error: notes[0]! } : {}) })
  } catch (error) {
    const note = fill(text.rulesNotes.unreadable, { why: String((error as Error)?.message ?? error).slice(0, 60) })
    return { path, mtimeMs: -1, rules: [], notes: [note], error: note }
  }
}

// keep.json, re-read only when its mtime moves. A missing file keeps nothing; a broken or unreadable one is null, which keeps everything outside the session folder.
let keepCache: { path: string; mtimeMs: number; keep: Keep } | null = null

async function loadKeep($: EngineInterface, home: string, isWindows: boolean): Promise<Keep | null> {
  try {
    const path = `${await configDir($)}/${KEEP_FILE}`
    const stat = await $.fs.stat(path).catch(() => null)
    if (!stat) return { entries: [] }
    if (keepCache?.path === path && keepCache.mtimeMs === stat.mtimeMs) return keepCache.keep
    const keep = compileKeep(String(await $.fs.read(path)), home, isWindows)
    keepCache = { path, mtimeMs: stat.mtimeMs, keep }
    return keep
  } catch {
    return null
  }
}

// When this mod first saw the session; a /clear or a resume is a new session id, so it starts a new time. Null when it cannot be known.
let seenSession: { id: string; at: number } | null = null

async function noteSession($: EngineInterface): Promise<number | null> {
  try {
    const id = String(await $.session.id())
    if (seenSession?.id === id) return seenSession.at
    const saved = (await $.store.get('session-start').catch(() => undefined)) as { id?: unknown; at?: unknown } | undefined
    const isSaved = saved?.id === id && typeof saved.at === 'number'
    const at = isSaved ? (saved.at as number) : await $.clock.now()
    seenSession = { id, at }
    if (!isSaved) await $.store.set('session-start', { id, at }).catch(() => undefined)
    return at
  } catch {
    return null
  }
}

// The delete targets outside the session folder that may go to the bin with no card (see outside.ts); a check that throws approves nothing.
async function approveTargets($: EngineInterface, targets: string[], session: Session, isWindows: boolean) {
  try {
    const root = sessionRoot(session, isWindows)
    if (root === null) return new Set<string>()
    const pending = (await $.state.get({ plugin: 'mod-wrap-up', key: 'pending' })).value
    const io: OutsideFs = {
      stat: async path => {
        const stat = await $.fs.stat(path)
        return { kind: stat.kind, isLink: stat.isLink }
      },
      exists: path => $.fs.stat(path).then(() => true, () => false),
      list: async path => (await $.fs.list(path)).map(entry => ({ name: entry.name, kind: entry.kind, isLink: entry.isLink })),
      births: async paths => {
        const ran = await $.process.run(birthArgv(paths, isWindows), { timeoutMs: 15000 })
        return ran.exitCode === 0 ? parseBirths(ran.stdout, paths.length) : paths.map(() => null)
      },
    }
    const standing = { startedAt: await noteSession($), keep: await loadKeep($, session.home, isWindows), pending: Array.isArray(pending) ? pending.filter(item => typeof item === 'string') : undefined, isWindows, home: native(session.home, isWindows), root }
    return await approveOutside(targets, standing, io)
  } catch {
    return new Set<string>()
  }
}

async function sessionOf($: EngineInterface): Promise<Session> {
  const cwd = String((await $.session.cwd().catch(() => '')) ?? '')
  return { cwd: cwd || null, home: (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '' }
}

// failed: why the check could not finish; isPartial: only rules.json was lost, so the built-in checks still ran.
type Judged = { risk: Risk | null; command: string; session?: Session; rules?: UserRule[]; failed?: string; isPartial?: true }

const failure = (why: unknown) => fill(text.reasons.checkFailed, { why: String((why as Error)?.message ?? why).slice(0, 80) })

async function judge($: EngineInterface, value: unknown): Promise<Judged> {
  const session = await sessionOf($)
  const { rules, error } = await loadRules($)
  return { ...evaluate(value, rules, session), session, rules, ...(error ? { failed: failure(error), isPartial: true as const } : {}) }
}

// A judge that throws is a failed check, never an exception.
async function judgeSafely($: EngineInterface, value: unknown): Promise<Judged> {
  try {
    return await judge($, value)
  } catch (error) {
    return { risk: null, command: typeof value === 'string' ? value : String(value ?? ''), failed: failure(error) }
  }
}

// The check could not tell: it threw, or the matcher itself failed. A lost rules.json alone is not this, since the built-in checks held.
const isCheckBroken = (judged: Judged) => (judged.failed !== undefined && !judged.isPartial) || judged.risk?.isError === true

// On check error: Hold keeps a failed check on the card, Run lets the command through.
function applyOnError(judged: Judged): Judged {
  if (isFailClosed) return judged.failed === undefined ? judged : { ...judged, risk: judged.risk ?? errorRisk(judged.failed) }
  return isCheckBroken(judged) ? { ...judged, risk: null } : judged
}

// Haiku rewrites the card's words once per command; the rule's own text shows until it answers, and stays when it fails.
const describedCache = new Map<string, Described>()

async function describe($: EngineInterface, mine: Held) {
  if (!isExplaining) return
  const { rules } = await loadRules($)
  const risky = segmentsOf(mine.command, rules).filter(step => step.risk)
  let found = describedCache.get(mine.command)
  if (!found) {
    mine.isDescribing = true
    let reply: Awaited<ReturnType<typeof $.model.complete>> | null = null
    try {
      $.ui.invalidate('ui.render')
      const found = await $.session.messages().catch(() => [])
      const messages = (Array.isArray(found) ? found : []) as SessionMessage[]
      const prompt = describePrompt(mine.command, mine.risk.reason, mine.report?.summary ?? '', risky.map(step => step.text), recentPrompts(messages))
      reply = await $.model.complete({ model: 'haiku', system: SYSTEM, prompt, schema: DESCRIBED_SCHEMA, maxTokens: DESCRIBE_CAP, timeoutMs: 15000 }).catch(() => null)
      recordSpend($, 'haiku', reply, DESCRIBE_CAP, true)
    } finally {
      mine.isDescribing = false
      $.ui.invalidate('ui.render')
    }
    found = reply?.isAnswered ? parseDescribed(reply.text, risky.length) ?? undefined : undefined
    // No answer still gets a verdict line: with nothing to go on, it points to Details.
    if (!found) {
      if (mine.decision === null && mine.plain) mine.plain = { ...mine.plain, verdict: { isOk: false, why: text.verdict.noAnswer } }
      $.ui.invalidate('ui.render')
      return
    }
    describedCache.set(mine.command, found)
  }
  const cwd = String((await $.session.cwd().catch(() => '')) ?? '')
  if (mine.decision !== null || !mine.plain) return
  mine.described = found
  mine.plain = { ...mine.plain, verb: found.verb, subject: undefined, does: found.does, undo: found.undo, targets: found.targets, verdict: verdictOf(found, mine.report, cwd) }
  $.ui.invalidate('ui.render')
}

// VS Code chat, -p and SDK sessions list no surface that draws a pane or a band.
async function canDraw($: EngineInterface) {
  const surfaces = await $.session.surfaces().catch(() => ['terminal' as const])
  return surfaces.some(surface => surface === 'terminal' || surface === 'desktop')
}

const isPaneOpen = async ($: EngineInterface, id: string) => (await $.ui.panes()).some(pane => pane.id === id && pane.isPlaced)

// One of this mod's panels at a time; `pane` tells other mods that a panel of this one is open.
async function closePanes($: EngineInterface, except = '') {
  for (const id of [SETTINGS_PANE, LIST_PANE]) {
    if (id !== except && (await isPaneOpen($, id))) await $.ui.close({ id })
  }
}

async function closeDetails($: EngineInterface) {
  if (!(await isPaneOpen($, LIST_PANE).catch(() => false))) return
  await $.ui.close({ id: LIST_PANE }).catch(() => undefined)
  await $.state.set({ plugin: 'mod-blast-radius', key: 'pane' }, false).catch(() => undefined)
}

// The Details entry on the card: a read-only pane with everything about the held command.
async function toggleList($: EngineInterface) {
  if (await isPaneOpen($, LIST_PANE)) {
    await $.ui.close({ id: LIST_PANE })
    await $.state.set({ plugin: 'mod-blast-radius', key: 'pane' }, false)
    return
  }
  if (!held?.report) {
    toast($, queue.length > 0 ? text.list.pickOne : text.ui.nothingHeld)
    return
  }
  await closePanes($, LIST_PANE)
  const opened = await $.ui.open({ id: LIST_PANE, title: text.card.details, closeOnEscape: true })
  if (!opened.isPlaced) toast($, fill(text.ui.listWaiting, { reason: opened.reason }))
  await $.state.set({ plugin: 'mod-blast-radius', key: 'pane' }, opened.isPlaced)
}

// A hook's own time is 10 s, but time inside a `$` call is free, so the hold waits on a short child process.
const PAUSES = {
  windows: [['sleep', '1'], ['powershell', '-NoProfile', '-NonInteractive', '-Command', 'Start-Sleep -Milliseconds 1000'], ['ping', '-n', '1', '-w', '1000', '192.0.2.1']],
  other: [['sleep', '1'], ['perl', '-e', 'select(undef,undef,undef,1)']],
}
let pauseAt = 0
let isWindows: boolean | undefined

async function isWindowsHost($: EngineInterface) {
  isWindows ??= (await $.env.get('OS')) === 'Windows_NT'
  return isWindows
}

// The helper that sends paths to this machine's bin, or null where there is none; settled once per activation.
let binScript: Promise<string | null> | null = null

function prepareBin($: EngineInterface) {
  binScript ??= (async () => {
    try {
      const run = async (argv: string[]) => (await $.process.run(argv, { timeoutMs: 15000 })).exitCode === 0
      const hasBin = (await isWindowsHost($))
        ? await run(['powershell', '-NoProfile', '-NonInteractive', '-Command', 'Add-Type -AssemblyName Microsoft.VisualBasic'])
        : await run(['sh', '-c', (await $.process.run(['uname', '-s'], { timeoutMs: 5000 })).stdout.trim() === 'Darwin' ? 'command -v trash || command -v osascript' : 'command -v gio'])
      return hasBin ? `${$.plugin.root.replace(/\\/g, '/').replace(/\/+$/, '')}/bin/recycle.sh` : null
    } catch {
      return null
    }
  })()
  return binScript
}

async function pause($: EngineInterface) {
  const choices = (await isWindowsHost($)) ? PAUSES.windows : PAUSES.other
  // The last waiter that worked goes first, yet every one is tried before giving up, so one slow run never sticks.
  for (let tried = 0; tried < choices.length; tried++) {
    const at = (pauseAt + tried) % choices.length
    try {
      const waited = await $.process.run(choices[at]!, { timeoutMs: 5000 })
      // Nothing answers ping's reserved address, so its exit 1 is the wait it was asked for.
      if (waited.exitCode === 0 || (choices[at]![0] === 'ping' && waited.exitCode === 1)) {
        pauseAt = at
        return
      }
    } catch {
      // that waiter is not installed or timed out; try the next one
    }
  }
  throw new Error('no way to wait')
}

const sleepers = new Set<() => void>()
// Ends every running wait: the card was answered, interrupted or taken down.
const wake = () => {
  for (const rise of sleepers) rise()
}

// A pause that wake() cuts short, since starting and ending its process is slow on a loaded machine.
async function pauseOrWake($: EngineInterface) {
  let rise = () => {}
  const woken = new Promise<void>(resolve => {
    rise = resolve
    sleepers.add(rise)
  })
  try {
    await Promise.race([pause($), woken])
  } finally {
    sleepers.delete(rise)
  }
}

// Both panes' title line: Details and Settings as tabs, the shown one open.
const tabs = (isSettings: boolean) => [
  { id: DETAILS_TAB, label: text.card.details, icon: look.glyph.mark.shell ?? '', isOpen: !isSettings, tip: { glyph: look.glyph.mark.shell ?? '', label: text.card.details, text: text.tipTabDetails } },
  { id: SETTINGS_TAB, label: text.ui.settings, icon: look.glyph.gear, isOpen: isSettings, tip: { glyph: look.glyph.gear, label: text.ui.settings, text: text.tipTabSettings } },
]

const isSettingsOpen = async ($: EngineInterface) => (await $.ui.panes()).some(pane => pane.id === SETTINGS_PANE && pane.isPlaced)

// `/mod-blast-radius settings` toggles the panel; an unplaced pane is waiting, not open.
async function toggleSettings($: EngineInterface) {
  if (await isSettingsOpen($)) {
    await $.ui.close({ id: SETTINGS_PANE })
    await $.state.set({ plugin: 'mod-blast-radius', key: 'pane' }, false)
    return
  }
  await closePanes($, SETTINGS_PANE)
  note = ''
  const showcase = await $.fs.read(`${$.plugin.root}/showcase.json`).then(file => JSON.parse(String(file))).catch(() => null)
  previews = showcase?.previews
  actions = (Array.isArray(showcase?.actions) ? showcase.actions : []).map((action: Action) => ({ ...action, isLocal: action.command === 'mod-blast-radius' }))
  const opened = await $.ui.open({ id: SETTINGS_PANE, title: text.ui.paneName, closeOnEscape: true })
  if (!opened.isPlaced) toast($, fill(text.ui.settingsWaiting, { reason: opened.reason }))
  await $.state.set({ plugin: 'mod-blast-radius', key: 'pane' }, opened.isPlaced)
}

// What `/mod-blast-radius <args>` does; the panel calls it directly (with isPerson), since $.command.run skips the calling plugin.
async function answer($: EngineInterface, args: string, isPerson = false) {
  const [verb, word = '30'] = args.trim().split(/\s+/)
  if (verb === 'settings') {
    await toggleSettings($)
    return ''
  }
  if (verb === 'pass') return afkCommand($, word.toLowerCase(), isPerson)
  const { rules, notes } = await loadRules($)
  const mine = rules.length ? fill(text.ui.mine, { n: rules.length }) : ''
  const bad = notes.length ? fill(text.ui.bad, { n: notes.length }) : ''
  await loadAfk($)
  const now = await $.clock.now()
  const away = isAfkOn(now) ? fill(text.afk.isOn, { left: afkUntil === Infinity ? text.afk.forever : countdownOf(afkUntil - now, afkTotal).time }) : ''
  return isEnabled ? `${fill(text.ui.isOn, { builtIn: BUILT_IN.length, mine, bad })}${away}` : text.ui.isOff
}

// A control glyph without the brackets and padding it has as a standalone button, for the tip row.
const bare = (glyph: string) => glyph.replace(/[[\]\s]/g, '')

const oneLine = (command: string) => {
  const line = command.replace(/\s+/g, " ").trim()
  return line.length > 80 ? `${line.slice(0, 77)}...` : line
}

const refusal = (decision: Decision | null) => (text.refusal as Record<string, string | undefined>)[decision ?? 'error'] ?? text.refusal.none

// What the person typed as one quoted line: flat, no control characters, cut, and its quotes escaped.
const cleanReason = (raw: string) => {
  const flat = raw.replace(/\s+/g, ' ').replace(/\p{Cc}/gu, '').trim()
  const cut = [...flat].length > REASON_MAX ? `${[...flat].slice(0, REASON_MAX).join('').trimEnd()}...` : flat
  return cut.replace(/"/g, '\\"')
}

type Elements = { Box: (props: any) => RenderElement; Client: (props: any) => RenderElement; Text: (props: any) => RenderElement }

// The session's permission checks, newest last; the module copy is the one every hook reads and writes, and $.state keeps it across a reload.
let checks: Check[] = []
// One read shared by every caller: a check noted before it ends would replace the kept list.
let checksLoad: Promise<void> | null = null

function loadChecks($: EngineInterface) {
  checksLoad ??= (async () => {
    try {
      const kept: unknown = (await $.state.get({ plugin: 'mod-blast-radius', key: 'checks' }))?.value
      if (Array.isArray(kept) && checks.length === 0) checks = kept as Check[]
    } catch {
      // Nothing kept yet: the list starts empty.
    }
  })()
  return checksLoad
}

const savedChecks = paced()

async function saveChecks($: EngineInterface) {
  if (queue.length > 0) $.ui.invalidate('ui.render')
  await $.state.set({ plugin: 'mod-blast-radius', key: 'checks' }, JSON.parse(JSON.stringify(checks)))
}

function keepChecks($: EngineInterface, next: Check[]) {
  checks = next
  void savedChecks.call(() => saveChecks($), then => $.clock.after(PACE_MS, then))
}

type Seen = { tool: string; input?: unknown; tool_use_id?: string; agentId?: string }

// Watching must never touch a verdict or a call: a failure here is dropped.
async function noteCheck($: EngineInterface, seen: Seen, verdict: Verdict) {
  if (!seen.tool_use_id) return
  try {
    await loadChecks($)
    keepChecks($, upsert(checks, { id: seen.tool_use_id, tool: seen.tool, family: familyOf(seen.tool), summary: summarize(seen.tool, seen.input), verdict, isAgent: Boolean(seen.agentId), at: Date.now() }))
  } catch {
    // The list stays as it was.
  }
}

// The ask a person or the classifier answered: it ran (asked) or it was refused (denied).
async function settleCheck($: EngineInterface, call: Seen, result: unknown) {
  if (!call.tool_use_id) return
  try {
    await loadChecks($)
    const refused = isRefusal(result)
    if (checks.some(check => check.id === call.tool_use_id)) keepChecks($, settle(checks, call.tool_use_id, refused ? 'denied' : 'asked'))
    else if (refused) await noteCheck($, call, 'denied')
  } catch {
    // The list stays as it was.
  }
}

const CHECK_HUE: Record<Verdict, string> = { allowed: THEME.ok, asked: THEME.accent, denied: THEME.alert, waiting: THEME.warn }
const cellHue = (check: Check) => (check.isAgent && check.verdict !== 'denied' ? THEME.lifted : CHECK_HUE[check.verdict])

// The hold card's count: nothing until a check has been seen.
function sessionCount(list: Check[]) {
  const counts = tally(list)
  return counts.total === 0 ? '' : fill(text.checks.count, { checks: plural(counts.total, text.checks.check), denied: counts.denied })
}

// The Details pane's last section: one cell per check in time order, a legend with counts, and the counts per family.
function checksSection({ Box, Text }: Pick<Elements, 'Box' | 'Text'>, list: Check[], columns: number) {
  const own = decodeAll(marks.glyphs)[look.nerd ? 'nerd' : 'safe']
  const counts: Counts = tally(list)
  const perRow = Math.max(8, columns - 6)
  const cells: unknown[] = []
  for (let from = 0; from < list.length; from += perRow) {
    cells.push(
      <Box key={`checks-row-${from}`} flexDirection="row">
        {list.slice(from, from + perRow).map((check, at) => <Text key={`checks-cell-${from + at}`} color={cellHue(check)}>{check.verdict === 'denied' ? own.cross : own.cell}</Text>)}
      </Box>,
    )
  }
  const parts: { glyph: string; hue: string; label: string }[] = [
    ...(counts.allowed ? [{ glyph: own.cell, hue: THEME.ok, label: `${counts.allowed} ${text.checks.allowed}` }] : []),
    ...(counts.asked ? [{ glyph: own.cell, hue: THEME.accent, label: `${counts.asked} ${text.checks.asked}` }] : []),
    { glyph: own.cross, hue: THEME.alert, label: `${counts.denied} ${text.checks.denied}` },
    ...(counts.waiting ? [{ glyph: own.cell, hue: THEME.warn, label: `${counts.waiting} ${text.checks.waiting}` }] : []),
    ...(counts.agent ? [{ glyph: own.cell, hue: THEME.lifted, label: text.checks.agent }] : []),
  ]
  const legend = parts.flatMap((part, at) => [
    <Text key={`checks-gap-${at}`}>{at === 0 ? '' : '  '}</Text>,
    <Text key={`checks-mark-${at}`} color={part.hue}>{part.glyph}</Text>,
    <Text key={`checks-label-${at}`} color={THEME.muted}>{` ${part.label}`}</Text>,
  ])
  return section(
    { Box, Text },
    look,
    'checks',
    'tool',
    text.checks.sectionTitle,
    [
      ...cells,
      <Box key="checks-legend"><Text wrap="wrap">{legend}</Text></Box>,
      <Box key="checks-families"><Text color={THEME.muted} wrap="wrap">{fill(text.checks.families, { file: counts.file, shell: counts.shell, other: counts.other, sep: MARK.sep })}</Text></Box>,
    ],
    THEME.accent,
    { hint: `${MARK.sep} ${plural(counts.total, text.checks.permissionCheck)}` },
  )
}

// Counts and sizes in a line are muted: they are figures, not a status.
const FIGURE = /(\d[\d.,]*\s(?:[KMGT]?B|files?|folders?|commits?|paths?|entr(?:y|ies)|branch(?:es)?|statements?)\b)/
const NOT_LOST = [text.preview.searchesUnder, text.preview.reaches, text.preview.statements]

function figures(Text: Elements['Text'], text: string, key: string) {
  return text.split(FIGURE).map((part, index) => (index % 2 ? <Text key={`${key}-${index}`} color={THEME.muted}>{part}</Text> : part))
}

// Moonlight syntax roles for a shell command; the risky part reads as risk.
const roleProps = (role: Role) => {
  if (role === 'command') return { color: SYNTAX.command, bold: true }
  if (role === 'option') return { color: SYNTAX.option }
  if (role === 'text') return { color: SYNTAX.text }
  if (role === 'variable') return { color: SYNTAX.variable }
  if (role === 'number') return { color: SYNTAX.number }
  if (role === 'operator') return { color: SYNTAX.operator }
  if (role === 'risk') return { color: THEME.alert, bold: true }
  if (role === 'muted') return { color: THEME.muted }
  return { color: THEME.onSurface }
}

// One row of colored spans; a row of a single color is one plain Text.
function spansText(Text: Elements['Text'], spans: Span[], key: string) {
  if (spans.length === 1) return <Text key={key} wrap="wrap" {...roleProps(spans[0]!.role)}>{spans[0]!.text}</Text>
  return <Text key={key} wrap="wrap">{spans.map((span, index) => <Text key={`${key}-${index}`} {...roleProps(span.role)}>{span.text}</Text>)}</Text>
}

type CardElements = Elements & { Button: (props: any) => RenderElement; Input: (props: any) => RenderElement }
type Handlers = { onKey: (id: string) => unknown; onInput: (value: string) => unknown; onSubmit: (value: string) => unknown }

// The controls the full card and the list share, drawn on the card's fill.
function cardControls({ Box, Button, Client, Input, Text }: CardElements, bg: string, { onKey, onInput, onSubmit }: Handlers) {
  // A Button nobody sees carries the digit: only a Button takes a hotkey, and a visible one inverts under the pointer.
  const entry = (id: string, label: string, tipBody: string, tipGlyph: string, { hotkey, color, key = id }: { hotkey?: string; color?: string; key?: string } = {}) => (
    <Box key={`${key}-pad`} flexDirection="row" flexShrink={0}>
      {pill({ Box, Text }, look.nerd, THEME.surface3, <Client key={key} module="./entry.tsx" height={1} props={{ id, label, isOpen: true, bg: THEME.surface3, ...(hotkey ? { keycap: hotkey } : {}), nerd: look.nerd, tip: { glyph: tipGlyph, label, text: tipBody }, ...(color ? { color } : {}), still }} />, `${key}-pill`, bg)}
      {hotkey ? (
        <Box key={`${key}-key`} width={0} height={0} overflow="hidden">
          <Button key={`${key}-hotkey`} label={label} hotkey={hotkey} plain onPress={() => onKey(id)} />
        </Box>
      ) : null}
    </Box>
  )
  const hint = (id: string, key: string, label: string, tipBody: string) => {
    const props = { id, label, isOpen: false, bg, keycap: key, idle: THEME.muted, still, nerd: look.nerd, tip: { glyph: key, label, text: tipBody } } satisfies EntryProps
    return <Client key={id} module="./entry.tsx" width={entryCells(props)} height={1} props={props} />
  }
  // `question` stands at the field's right end.
  const reasonRows = (draft = '', question = '') => {
    const isEmpty = draft.trim() === ''
    const sendLabel = isEmpty ? text.reason.skip : text.reason.send
    const field = <Input key={REASON_FIELD} placeholder={text.reason.placeholder} value={draft} submitLabel={sendLabel} autoFocus onInput={onInput} onSubmit={onSubmit} />
    return (
      <Box key="hold-reason" flexDirection="column">
        <Box key="hold-reason-field" flexDirection="row" backgroundColor={THEME.surface3} paddingX={1}>
          <Box key="hold-reason-input" flexGrow={1} flexShrink={1}>{field}</Box>
          {question ? <Box key="hold-reason-question" flexShrink={0} marginLeft={2}><Text color={THEME.muted}>{question}</Text></Box> : null}
        </Box>
        <Box key="hold-reason-hint" flexDirection="row" columnGap={1}>
          {hint(REASON_SEND, text.reason.enter, sendLabel, isEmpty ? text.tips.reasonSkip : text.tips.reasonSend)}
          <Text key="hold-reason-sep" color={style.colors.pills.separator}>{MARK.sep}</Text>
          {hint(REASON_BACK, text.reason.esc, text.reason.back, text.tips.reasonBack)}
        </Box>
      </Box>
    )
  }
  return { entry, hint, reasonRows }
}

type Fit = { shown: number; hasGaps: boolean; hasHead: boolean; hasMore: boolean }

// How the list fits the band: the blank rows go first, then rows of the list, and the heading last.
function listFit(count: number, maxRows: number): Fit {
  const bodyRows = maxRows - 2 - 3 - (asking ? 1 : 0)
  const wanted = isListOpen ? count : Math.min(LIST_ROWS, count)
  // A list that is cut keeps one row for "more".
  const shownIn = (room: number) => Math.min(wanted, room >= count ? count : room - 1)
  if (shownIn(bodyRows - 3) === wanted) return { shown: wanted, hasGaps: true, hasHead: true, hasMore: wanted < count }
  const shown = shownIn(bodyRows - 1)
  if (shown > 0) return { shown, hasGaps: false, hasHead: true, hasMore: shown < count }
  return { shown: 1, hasGaps: false, hasHead: false, hasMore: count > 1 && bodyRows > 1 }
}

// What a row says beside its verb: the path or the line the full card shows, else what the command does.
function placeOf(card: Held, room: number) {
  const found = cardRows(card.plain!, card.report!, PLACE_WIDTH, PLACE_WIDTH).find(row => row.kind === 'path' || row.kind === 'line')
  if (found?.kind === 'path') return midCut(found.text, room)
  return cutEnd((found?.text ?? card.plain!.does).trim(), room)
}

// Several held commands as one list: each row has its own Cancel and Run, and the bottom buttons answer all of them.
function holdList(elements: CardElements, cards: Held[], fit: Fit, columns: number, handlers: Handlers) {
  const { Box, Client, Text } = elements
  const width = Math.max(20, columns - 4)
  const bg = cardFill(THEME.alert)
  const edge = mix(THEME.bg, THEME.alert, 0.33)
  const { entry, reasonRows } = cardControls(elements, bg, handlers)
  const shown = cards.slice(0, fit.shown)
  const more = cards.length - shown.length
  const listId = (action: string, of: Held[]) => `${action}:${of.map(card => card.id).join(',')}`

  const buttonCells = asking ? 0 : text.list.cancel.length + text.list.run.length + 2 * 4 + ACTION_GAP
  const times = shown.map(card => {
    const limitMs = card.limitMs ?? idleMs
    return !asking && limitMs > 0 && card.leftMs !== undefined && !card.isStored ? countdownOf(card.leftMs, limitMs) : null
  })
  const timeCells = times.some(Boolean) ? TIME_CELLS + ACTION_GAP : 0
  const room = Math.max(8, width - buttonCells - timeCells - (asking ? 0 : ACTION_GAP))
  const longest = Math.max(...shown.map(card => [...card.plain!.verb].length))
  // The verbs share a column; where the places would get too little room, only the verbs show.
  const verbColumn = Math.min(longest + 2, Math.ceil(room * 0.6))
  const hasPlace = room - verbColumn >= 8
  const verbCells = hasPlace ? verbColumn - 2 : room

  const rows = shown.map((card, index) => {
    const verb = cutEnd(card.plain!.verb, verbCells)
    const place = hasPlace ? placeOf(card, room - verbColumn) : ''
    const rowBg = asking?.ids.length === 1 && asking.ids[0] === card.id ? THEME.surface2 : bg
    const words = (part: string, label: string, idle: string) => {
      if (asking) return <Text key={part} color={idle}>{label}</Text>
      const props = { id: listId(LIST_OPEN, [card]), label, isOpen: false, bg: rowBg, idle, tight: true, still, nerd: look.nerd, tip: { glyph: bare(look.glyph.warn), label: cutEnd(card.plain!.verb, 40), text: text.list.tipOpen } } satisfies EntryProps
      return <Client key={`${LIST_OPEN}-${part}-${card.id}`} module="./entry.tsx" width={entryCells(props)} height={1} props={props} />
    }
    const time = times[index]
    return (
      <Box key={`list-row-${card.id}`} flexDirection="row" width={width} height={1} backgroundColor={rowBg}>
        <Box key="verb" width={hasPlace ? verbColumn : room} flexShrink={0}>{words('verb', verb, THEME.alert)}</Box>
        {hasPlace ? words('place', place, THEME.muted) : null}
        <Box key="gap" flexGrow={1} />
        {timeCells > 0 ? <Box key="time" width={TIME_CELLS} flexShrink={0} marginRight={ACTION_GAP} justifyContent="flex-end"><Text key={`list-time-${card.id}`} color={time?.color ?? THEME.muted}>{time?.time ?? ''}</Text></Box> : null}
        {asking ? null : (
          <Box key="actions" flexDirection="row" flexShrink={0} columnGap={ACTION_GAP}>
            {entry(listId(LIST_CANCEL, [card]), text.list.cancel, text.list.tipCancel, bare(look.glyph.close), { key: `${LIST_CANCEL}-${card.id}` })}
            {entry(listId(LIST_RUN, [card]), text.list.run, text.list.tipRun, bare(look.glyph.go), { key: `${LIST_RUN}-${card.id}`, color: THEME.alert })}
          </Box>
        )}
      </Box>
    )
  })

  const runAll = more === 0 ? fill(text.list.runAll, { n: shown.length }) : shown.length === 1 ? text.list.run : fill(text.list.runShown, { n: shown.length })
  const asked = asking ? cards.filter(card => asking!.ids.includes(card.id)) : []
  const question = asked.length === 1 ? fill(text.list.whyOne, { what: cutEnd(asked[0]!.plain!.verb, Math.max(8, Math.floor(width / 3))) }) : fill(text.list.whyAll, { n: asked.length })
  const moreLabel = fill(text.list.more, { n: more })
  return (
    <Box key="blast-card" flexDirection="column">
      <Box key="blast-card-box" flexDirection="column" borderStyle="round" borderColor={edge} backgroundColor={bg} paddingX={1}>
        {fit.hasHead ? <Text key="list-head" color={THEME.alert} bold>{`${look.glyph.warn} ${plural(cards.length, text.list.head)}`}</Text> : null}
        {fit.hasGaps ? <Text key="list-gap-top"> </Text> : null}
        {rows}
        {/* Once opened, what still does not fit has nowhere to go, so the count is plain words. */}
        {fit.hasMore ? <Box key="list-more" flexDirection="row" height={1}>{isListOpen || asking ? <Text color={THEME.muted}>{moreLabel}</Text> : entry(LIST_MORE, moreLabel, text.list.tipMore, look.glyph.more)}</Box> : null}
        {fit.hasGaps ? <Text key="list-gap-bottom"> </Text> : null}
        {asking ? reasonRows(asking.draft, question) : (
          <Box key="hold-actions" flexDirection="row" columnGap={ACTION_GAP}>
            {entry(listId(LIST_CANCEL_ALL, cards), text.list.cancelAll, text.list.tipCancelAll, bare(look.glyph.close), { key: LIST_CANCEL_ALL, hotkey: HOTKEY.cancel })}
            {entry(listId(LIST_RUN_ALL, shown), runAll, text.list.tipRunAll, bare(look.glyph.go), { key: LIST_RUN_ALL, hotkey: HOTKEY.run, color: THEME.alert })}
          </Box>
        )}
      </Box>
      {titleEdge({ Box, Text }, look, 'blast-card', '', text.card.title, text.card.titleHint, 0, edge)}
    </Box>
  )
}

// The held command as a card above the pills: what happens in plain words, what it touches, then Cancel, Details and the consequence. Every row fits the band.
function holdCard(elements: CardElements, state: Held, columns: number, maxRows: number, handlers: Handlers, sessionNote = '', waitingCount = 1) {
  const { Box, Client, Text } = elements
  const width = Math.max(20, columns - 4)
  // The run label says what the command does, so the way back gives up its words first.
  const backGlyph = marks.glyphs[look.nerd ? 'nerd' : 'safe'].back
  const backCellsOf = (label: string) => label.length + 4 + ACTION_GAP
  const backFull = `${backGlyph} ${fill(text.list.back, { n: waitingCount })}`
  const actionsNeed = text.card.cancel.length + text.card.details.length + state.plain!.run.length + 3 * ACTION_EXTRA + 2 * ACTION_GAP
  const backLabel = width - backCellsOf(backFull) >= actionsNeed ? backFull : `${backGlyph} ${waitingCount}`
  const actWidth = waitingCount > 1 ? width - backCellsOf(backLabel) : width
  // The card's rows are what is left after its border, its action row and the pill row below.
  const isAsking = state.isAsking === true
  // While the person types a reason, the field and its hint replace the action row, one row more.
  const bodyRows = Math.max(1, maxRows - 2 - 3 - (isAsking ? 1 : 0))
  const isOpen = state.isDoesOpen === true
  // The expand standard: arrow, then a muted label, bottom right on the action row; with no room beside the actions it takes a row of its own below them.
  const moreLabel = isOpen ? text.card.showLess : text.card.showAll
  const moreWidth = [...moreLabel].length + 4
  const reserve = moreWidth + ACTION_GAP
  const fitsBeside = (labels: ReturnType<typeof actionLabels>) => labels.cancel.length + labels.details.length + labels.run.length + 3 * ACTION_EXTRA + 2 * ACTION_GAP + reserve <= actWidth
  // The run label says what the command does, so the control never shortens it: it sits beside the actions only where they keep their full labels.
  const beside = actionLabels(state.plain!, actWidth)
  const isBeside = fitsBeside(beside)
  const ownRowBody = Math.max(1, bodyRows - 1)
  const hasControl = !isAsking && canOpenDoes(state.plain!, state.report!, width, isBeside ? bodyRows : ownRowBody)
  const rows = cardRows(state.plain!, state.report!, width, hasControl && !isBeside ? ownRowBody : bodyRows, isOpen)
  const labels = beside
  const actionsWidth = labels.cancel.length + labels.details.length + labels.run.length + 3 * ACTION_EXTRA + 2 * ACTION_GAP
  const isShimmering = state.isDescribing === true && !hasControl && actionsWidth + ACTION_GAP + text.card.explaining.length + 4 <= actWidth
  // The session count comes last on the row and is the first thing dropped: the actions and the toggle keep their room.
  const countWidth = [...sessionNote].length
  const showCount = sessionNote !== '' && !isShimmering && actionsWidth + (hasControl && isBeside ? moreWidth + ACTION_GAP : 0) + ACTION_GAP + countWidth <= actWidth
  const body = rows.map((row, index) => {
    const key = `hold-row-${index}`
    if (row.kind === 'head') return <Text key={key} color={THEME.alert} bold>{`${look.glyph.warn} ${row.text}`}</Text>
    if (row.kind === 'does') return <Text key={key} color={THEME.onSurface}>{row.text}</Text>
    if (row.kind === 'path') {
      return (
        <Text key={key}>
          <Text key={`${key}-path`} color={THEME.alert}>{row.text}</Text>
          <Text key={`${key}-gap`} color={THEME.onSurface}>{'   '}</Text>
          {figures(Text, row.stats ?? '', key)}
        </Text>
      )
    }
    if (row.kind === 'verdict' && row.isOk) {
      return (
        <Text key={key}>
          <Text key={`${key}-mark`} color={THEME.good}>{MARK.ok}</Text>
          <Text key={`${key}-text`} color={THEME.onSurface}>{` ${row.text}`}</Text>
        </Text>
      )
    }
    if (row.kind === 'verdict') {
      return (
        <Text key={key}>
          <Text key={`${key}-mark`} color={THEME.alert} bold>{MARK.warn}</Text>
          <Text key={`${key}-text`} color={THEME.muted}>{` ${row.text}`}</Text>
        </Text>
      )
    }
    if (row.kind === 'line') return <Text key={key} color={THEME.alert}>{figures(Text, row.text, key)}</Text>
    return <Text key={key} color={THEME.muted}>{row.text}</Text>
  })
  const bg = cardFill(THEME.alert)
  const { entry, reasonRows } = cardControls(elements, bg, handlers)
  // The one card that holds a risky command keeps an alert-tinted edge, the user's pick over the standard's neutral border.
  const edge = mix(THEME.bg, THEME.alert, 0.33)
  const moreGlyph = isOpen ? look.glyph.less : look.glyph.more
  const moreControl = (
    <Client key={DOES_MORE} module="./entry.tsx" width={moreWidth} height={1} props={{ id: DOES_MORE, label: moreLabel, lead: moreGlyph, leadColor: THEME.accent, isOpen: false, bg, idle: THEME.muted, still, nerd: look.nerd, tip: { glyph: moreGlyph, label: moreLabel, text: isOpen ? text.tips.showLess : text.tips.showAll } } satisfies EntryProps} />
  )
  const card = isAsking ? (
    <Box key="blast-card-box" flexDirection="column" borderStyle="round" borderColor={edge} backgroundColor={bg} paddingX={1}>
      {body}
      {reasonRows(state.draft)}
    </Box>
  ) : (
    <Box key="blast-card-box" flexDirection="column" borderStyle="round" borderColor={edge} backgroundColor={bg} paddingX={1}>
      {body}
      <Box key="hold-actions" flexDirection="row" columnGap={ACTION_GAP}>
        {waitingCount > 1 ? entry(LIST_BACK, backLabel, text.list.tipBack, backGlyph) : null}
        {entry('blast-cancel', labels.cancel, text.tips.cancel, bare(look.glyph.close), { hotkey: HOTKEY.cancel })}
        {entry('blast-details', labels.details, text.tips.details, bare(look.glyph.mark.shell ?? ''), { hotkey: HOTKEY.details })}
        {entry('blast-run', labels.run, text.tips.run, bare(look.glyph.go), { hotkey: HOTKEY.run, color: THEME.alert })}
        {(hasControl && isBeside) || showCount ? (
          <Box key="hold-more-row" flexGrow={1} flexDirection="row" justifyContent="flex-end" columnGap={ACTION_GAP}>
            {hasControl && isBeside ? moreControl : null}
            {showCount ? <Box key="hold-count-box" flexShrink={0}><Text key="hold-count" color={THEME.muted}>{sessionNote}</Text></Box> : null}
          </Box>
        ) : null}
        {/* While Haiku writes the plain words, a shimmer on the right says they are coming; only where the row has room. */}
        {isShimmering ? (
          <Box key="hold-explaining-row" flexGrow={1} justifyContent="flex-end">
            <Client key="hold-explaining" module="./entry.tsx" height={1} props={{ id: 'hold-explaining', label: text.card.explaining, isOpen: false, bg, isBusy: true, spinner: true, still }} />
          </Box>
        ) : null}
      </Box>
      {hasControl && !isBeside ? (
        <Box key="hold-more-own-row" flexDirection="row" justifyContent="flex-end">
          {moreControl}
        </Box>
      ) : null}
    </Box>
  )
  // The idle countdown sits at the top edge's right end, across from the title; it never takes the title's room.
  const titleUsed = 1 + 2 + [...text.card.title].length + (text.card.titleHint ? 1 + [...text.card.titleHint].length : 0) + 1
  const limitMs = state.limitMs ?? idleMs
  const parts = limitMs > 0 && state.leftMs !== undefined && !state.isStored ? countdownParts(state.leftMs, columns - 1 - titleUsed - 1 - 1, limitMs) : null
  const countdown = parts ? (
    <Box key="blast-card-edge-right" position="absolute" top={0} right={1} flexDirection="row" height={1} backgroundColor={THEME.bg}>
      <Text key="blast-idle-lead" color={THEME.muted}>{` ${parts.lead}`}</Text>
      <Text key="blast-idle-time" color={parts.color}>{parts.time}</Text>
      <Text key="blast-idle-tail" color={THEME.muted}>{`${parts.tail} `}</Text>
    </Box>
  ) : null
  return (
    <Box key="blast-card" flexDirection="column">
      {card}
      {titleEdge({ Box, Text }, look, 'blast-card', '', text.card.title, text.card.titleHint, 0, edge)}
      {countdown}
    </Box>
  )
}

// With every answer a Run the answered commands read "approved"; a Cancel among them makes it "answered", which stays true.
const isAllRun = (chips: Waiting[]) => chips.every(each => each.answer?.decision === 'run')
const quietWords = (chips: Waiting[]) => (isAllRun(chips) ? text.waiting.approved : text.waiting.answered)
const quietNote = (chips: Waiting[]) => (isAllRun(chips) ? text.waiting.approvedNote : text.waiting.answeredNote)

// The chip at the right end of the pill row for unanswered commands: an alert icon, the words in on-surface, on surface-3. `count` shows only the icon and the number.
function waitChip({ Box, Client, Text }: Pick<Elements, 'Box' | 'Client' | 'Text'>, mode: 'full' | 'count', open: Waiting[]) {
  const count = open.length
  const label = fill(count === 1 ? text.waiting.approve.one : text.waiting.approve.many, { n: count })
  const tip = { glyph: bare(look.glyph.warn), label, text: count === 1 ? fill(text.waiting.tip, { command: oneLine(open[0]!.held.command) }) : fill(text.waiting.tipMany, { n: count }) }
  const tone = { color: THEME.onSurface, lead: look.glyph.warn, leadColor: THEME.alert }
  const props = { id: WAIT_CHIP, label: mode === 'full' ? label : String(count), isOpen: true, bg: THEME.surface3, ...tone, nerd: look.nerd, still, tip, ...(mode === 'full' ? { compact: false } : {}) } satisfies EntryProps
  return pill({ Box, Text }, look.nerd, THEME.surface3, <Client key={WAIT_CHIP} module="./entry.tsx" height={1} props={props} />, `${WAIT_CHIP}-pill`)
}

// True when the pill row cut the chip to its icon because the row did not fit.
const isChipCut = (node: unknown): boolean => {
  if (Array.isArray(node)) return node.some(isChipCut)
  if (!node || typeof node !== 'object') return false
  const found = node as { type?: string; props?: { props?: { id?: string; compact?: boolean } }; children?: unknown[] }
  if (found.type === 'Client' && found.props?.props?.id === WAIT_CHIP) return found.props.props.compact === true
  return (found.children ?? []).some(isChipCut)
}

// Using the card restarts the idle time, and its countdown with it.
function touch(card: Held, now: number) {
  card.touchedAt = now
  const limitMs = card.limitMs ?? idleMs
  if (limitMs > 0) card.leftMs = limitMs
}

// True while a command of a running call is in the queue.
let isSignalled = false
function signalLive($: EngineInterface) {
  const isLive = queue.some(card => !card.isStored)
  if (isLive === isSignalled) return
  isSignalled = isLive
  signalHolding($, isLive)
}

// Takes commands off the screen, and the Details pane with the one it describes.
async function leave($: EngineInterface, cards: Held[]) {
  if (!cards.some(card => queue.includes(card))) return
  const was = held
  queue = queue.filter(card => !cards.includes(card))
  refocus()
  hovered = null
  signalLive($)
  wake()
  $.ui.invalidate('ui.render')
  if (queue.length > 0) shiftedAt = await $.clock.now()
  if (was !== held) await closeDetails($)
}

// One answer for every card given: a live one ends its hold, a stored one keeps it for Claude's next identical call.
async function settleCards($: EngineInterface, cards: Held[], decision: 'run' | 'cancel', reason = '') {
  const due = cards.filter(card => card.decision === null && queue.includes(card))
  const live = due.filter(card => !card.isStored)
  const approved: string[] = []
  for (const card of due) {
    card.decision = decision
    card.isQuiet = card !== live[0]
    if (reason) card.reason = reason
    const entry = card.isStored ? waiting.get(keyOf(card.command)) : undefined
    if (!entry) continue
    entry.answer = { decision, ...(reason ? { reason } : {}) }
    if (decision === 'run') approved.push(card.command.trimEnd())
  }
  // The answers are stored before the cards leave: a call that waits for one reads it at once.
  const kept = due.length > live.length ? keepWaiting($) : undefined
  await leave($, due)
  await kept
  // The full commands, because a stored answer matches only that exact text.
  if (approved.length === 1) tell($, fill(text.waiting.nudge, { command: approved[0]! }))
  if (approved.length > 1) tell($, fill(text.waiting.nudgeMany, { n: approved.length, commands: approved.map(command => `\`\`\`\n${command}\n\`\`\``).join('\n\n') }))
}

// A control of the list: it acts only on the commands it was drawn with that still wait.
async function chooseFromList($: EngineInterface, action: string, ids: string, now: number) {
  const drawn = ids.split(',').map(Number)
  const cards = queue.filter(card => drawn.includes(card.id))
  if (held || asking || cards.length === 0) return
  if (action === LIST_OPEN) {
    opened = cards[0]!
    touch(opened, now)
    refocus()
  }
  if (action === LIST_CANCEL || action === LIST_CANCEL_ALL) {
    asking = { ids: cards.map(card => card.id), draft: '' }
    for (const card of cards) touch(card, now)
  }
  if (action === LIST_RUN && now - shiftedAt >= SETTLE_MS) await settleCards($, cards, 'run')
  if (action === LIST_RUN_ALL) await settleCards($, cards.filter(card => now - card.joinedAt >= SETTLE_MS), 'run')
  $.ui.invalidate('ui.render')
}

// A card action, from a click on its entry or its digit typed into the empty prompt.
async function choose($: EngineInterface, id: string) {
  const now = await $.clock.now()
  const [action = '', ids = ''] = id.split(':')
  if (ids) return chooseFromList($, action, ids, now)
  if (asking) {
    if (id === REASON_SEND) await sendReason($, asking.draft)
    if (id === REASON_BACK) {
      asking = null
      refocus()
    }
    $.ui.invalidate('ui.render')
    return
  }
  if (id === LIST_MORE && !held) isListOpen = true
  if (!held || held.decision !== null) {
    $.ui.invalidate('ui.render')
    return
  }
  touch(held, now)
  if (held.isAsking) {
    if (id === REASON_SEND) await sendReason($, held.draft ?? '')
    if (id === REASON_BACK) {
      held.isAsking = false
      held.draft = undefined
    }
    $.ui.invalidate('ui.render')
    return
  }
  if (id === LIST_BACK) {
    opened = null
    refocus()
    await closeDetails($)
  }
  if (id === 'blast-run' && now - shiftedAt >= SETTLE_MS) await settleCards($, [held!], 'run')
  // Cancel asks why first; Enter on the field, empty or not, ends the hold.
  if (id === 'blast-cancel') {
    opened = held
    held!.isAsking = true
  }
  if (id === 'blast-details') {
    opened = held
    await toggleList($)
  }
  $.ui.invalidate('ui.render')
}

// A plugin's prompt waits for the session to be idle, so during a main turn the text rides on its next tool result instead; a turn that ends first sends it as a prompt.
let toTell: string[] = []
function tell($: EngineInterface, message: string) {
  if (working) toTell = [...toTell, message]
  else void Promise.resolve().then(() => $.prompt.submit({ text: message })).catch(() => undefined)
}

async function sendReason($: EngineInterface, value: string) {
  if (asking) {
    const { ids } = asking
    asking = null
    await settleCards($, queue.filter(card => ids.includes(card.id)), 'cancel', cleanReason(value))
  } else if (held?.isAsking) await settleCards($, [held], 'cancel', cleanReason(value))
}

async function typeReason($: EngineInterface, value: string) {
  const now = await $.clock.now()
  if (asking) {
    for (const card of queue) if (asking.ids.includes(card.id)) touch(card, now)
    asking.draft = value
  } else if (held?.isAsking) {
    touch(held, now)
    held.draft = value
  } else return
  $.ui.invalidate('ui.render')
}

const toasts = new ToastList('blast')
// Texts this mod raised and has not yet drawn: the ui.toast handler draws these, and passes every other mod's toast on.
const ownToasts: string[] = []
function toast($: EngineInterface, message: string) {
  ownToasts.push(message)
  $.ui.toast(message)
}
// The animations setting, fixed per activation: off, every entry draws still.
let still = false

// A settings card's click: its row, saved through /config; a saved change reloads this mod.
async function saveSetting($: EngineInterface, key: string, value: ConfigValue) {
  const row = (await $.config.list()).find(each => each.key === key)
  if (!row) return
  const result = await $.config.set({ key: row.key, value })
  note = 'deny' in result && result.deny ? `${MARK.warn} ${result.deny}` : `${MARK.ok} ${fill(text.ui.settingSaved, { label: row.label })}`
  $.ui.invalidate('ui.render')
}

// The setting's choice as ms: "Off" or anything without a number is never.
const idleOf = (value: unknown) => {
  const minutes = Number(/^\d+/.exec(String(value ?? ''))?.[0])
  return minutes > 0 ? minutes * 60000 : 0
}

// Other band mods can read this to step aside while the card is up. Sent in order and never awaited: a mod may start a process on it, which would hold back the card or the answer.
let lastSignal: Promise<unknown> = Promise.resolve()
function signalHolding($: EngineInterface, isHolding: boolean) {
  lastSignal = lastSignal.then(() => $.state.set({ plugin: 'mod-blast-radius', key: 'holding' }, isHolding)).catch(() => undefined)
}

// Judged risky: everything from here to the verdict fails closed. Returns 'run' or a deny. `limitMs` and `idleDeny` replace the Idle timeout setting and its deny.
async function holdRisky($: EngineInterface, next:{ signal: AbortSignal }, risk: Risk, command: string, limitMs = idleMs, idleDeny = fill(text.deny.idle, { minutes: idleMs / 60000 })): Promise<'run' | { deny: string }> {
  // Without a surface that draws, nothing could answer a hold: tool.check puts the call to the permission system instead.
  if (!(await canDraw($))) return 'run'

  const mine: Held = { id: ++lastId, joinedAt: 0, command, risk, report: null, plain: null, decision: null, limitMs }
  pauseAt = 0
  let isSilent = false
  let failure = ''
  try {
    next.signal.addEventListener('abort', wake, { once: true })
    mine.report = await measure(ioOf($), risk)
    mine.plain = plainFor(risk, mine.report)
    if (mine.report.isHarmless && !isAlwaysCard) {
      isSilent = true
      mine.decision = 'run'
    } else {
      if (limitMs > 0) mine.leftMs = limitMs
      mine.joinedAt = await $.clock.now()
      if (queue.length > 0) shiftedAt = mine.joinedAt
      queue = [...queue, mine]
      refocus()
      $.ui.invalidate('ui.render')
      signalLive($)
      $.clock.after(0, () => describe($, mine).catch(() => undefined))
      // Fire and forget: a refused notification must never touch the hold.
      void Promise.resolve().then(() => $.ui.notify(fill(text.ui.notifyHeld, { command: oneLine(command) }), { title: text.ui.notifyTitle })).catch(() => undefined)
      // The hold stays until the person answers or the turn is interrupted; with an idle timeout set, it also ends once nobody used the card for that long.
      while (mine.decision === null) {
        const at = await $.clock.now()
        if (undrawn.has(mine.id)) touch(mine, at)
        const left = limitMs - (at - (mine.touchedAt ?? mine.joinedAt))
        if (next.signal.aborted) mine.decision = 'interrupted'
        else if (limitMs > 0 && left <= 0) mine.decision = 'idle'
        else {
          // Redraw only when the shown time or its tone changes; a scaled threshold can fall inside a minute.
          const [now, was] = [countdownOf(left, limitMs), countdownOf(mine.leftMs ?? left, limitMs)]
          if (limitMs > 0 && (now.time !== was.time || now.color !== was.color)) {
            mine.leftMs = left
            $.ui.invalidate('ui.render')
          }
          await pauseOrWake($)
        }
      }
    }
  } catch (error) {
    mine.decision = 'error'
    failure = error instanceof Error ? error.message : String(error)
  } finally {
    await leave($, [mine]).catch(() => undefined)
  }

  if (mine.decision === 'run') {
    if (!isSilent && !mine.isQuiet) toast($, text.ui.running)
    return 'run'
  }
  if (mine.decision === 'idle') {
    waiting.set(keyOf(command), { held: mine, answer: null })
    await keepWaiting($)
    return { deny: idleDeny }
  }
  // The card broke, not the command: the chip keeps it. Without a report the card could not be drawn again.
  if (mine.decision === 'error' && mine.report) {
    waiting.set(keyOf(command), { held: mine, answer: null })
    await keepWaiting($)
    return { deny: fill(text.deny.broken, { error: failure }) }
  }
  const why = mine.decision === 'cancel' && mine.reason ? fill(text.refusal.cancelWhy, { said: mine.reason }) : refusal(mine.decision)
  return { deny: fill(text.deny.heldWhy, { why, reason: mine.risk.reason, summary: mine.report?.summary ?? mine.risk.label }) }
}

// Claude asks again for a command whose card timed out: the answer stored for that exact text applies, once. No answer means a fresh card.
async function useStored($: EngineInterface, next: { signal: AbortSignal }, command: string): Promise<'run' | { deny: string } | null> {
  while (queue.some(card => card.isStored && keyOf(card.command) === keyOf(command))) {
    if (next.signal.aborted) return { deny: fill(text.deny.held, { why: refusal('interrupted') }) }
    try {
      await pauseOrWake($)
    } catch {
      return { deny: fill(text.deny.held, { why: refusal('error') }) }
    }
  }
  await loadWaiting($)
  const entry = waiting.get(keyOf(command))
  if (!entry) return null
  waiting.delete(keyOf(command))
  // Saved before the command runs, so a reload cannot bring a used answer back.
  await keepWaiting($)
  $.ui.invalidate('ui.render')
  if (!entry.answer) return null
  if (entry.answer.decision === 'run') {
    toast($, text.ui.running)
    return 'run'
  }
  const why = entry.answer.reason ? fill(text.refusal.cancelWhy, { said: entry.answer.reason }) : refusal('cancel')
  return { deny: fill(text.deny.heldWhy, { why, reason: entry.held.risk.reason, summary: entry.held.report?.summary ?? entry.held.risk.label }) }
}

// Brings every unanswered command back beside the live ones; its controls work as on a live hold, and the answer is kept for Claude's next identical call.
async function reopenWaiting($: EngineInterface) {
  const now = await $.clock.now()
  await loadWaiting($)
  const unanswered = [...waiting.values()].filter(each => !each.answer)
  if (unanswered.length === 0) {
    if (waiting.size > 0) toast($, quietNote([...waiting.values()]))
    return
  }
  for (const entry of unanswered) {
    if (queue.some(card => card.isStored && keyOf(card.command) === keyOf(entry.held.command))) continue
    const { isAsking, draft, reason, ...rest } = entry.held
    queue = [...queue, { ...rest, id: ++lastId, joinedAt: Number.NEGATIVE_INFINITY, decision: null, isStored: true, isDescribing: false, touchedAt: now }]
  }
  // The chip opens the list, unless a reason is being typed on the full card.
  if (!held?.isAsking) opened = null
  const was = held
  refocus()
  $.ui.invalidate('ui.render')
  if (was !== held) await closeDetails($)
}

// Checks that failed, by message: a burst of commands toasts each distinct failure once.
const warned = new Set<string>()
function warnOnce($: EngineInterface, error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  if (warned.has(message)) return
  warned.add(message)
  void Promise.resolve().then(() => toast($, text.ui.checkFailed)).catch(() => undefined)
}

const MINUTE = 60000

const isAfkOn = (now: number) => afkUntil === Infinity || afkUntil > now

// $.state keeps the pass across a reload; JSON has no Infinity, so -1 stands for a pass with no end.
function keepAfk($: EngineInterface) {
  const kept = { until: afkUntil === Infinity ? -1 : afkUntil, total: afkTotal, ran: afkRan }
  void Promise.resolve($.state.set({ plugin: 'mod-blast-radius', key: 'afk' }, kept)).catch(() => undefined)
}

async function loadAfk($: EngineInterface) {
  if (isAfkLoaded) return
  isAfkLoaded = true
  try {
    const kept = (await $.state.get({ plugin: 'mod-blast-radius', key: 'afk' }))?.value as { until?: unknown; total?: unknown; ran?: unknown } | undefined
    if (typeof kept?.until !== 'number') return
    afkUntil = kept.until === -1 ? Infinity : kept.until
    afkTotal = typeof kept.total === 'number' ? kept.total : 0
    afkRan = Array.isArray(kept.ran) ? kept.ran.filter((each): each is string => typeof each === 'string') : []
    if (afkUntil !== 0) scheduleAfk($)
  } catch {
    // Nothing kept: the pass is off.
  }
}

// One wake per change of the shown time, each minute and then each second of the last one; the last wake ends the pass.
function scheduleAfk($: EngineInterface) {
  const token = ++afkTick
  const step = async () => {
    if (token !== afkTick || afkUntil === Infinity) return
    const left = afkUntil - (await $.clock.now())
    if (left <= 0) {
      endAfk($)
      toast($, text.afk.ended)
      return
    }
    $.ui.invalidate('ui.render')
    $.clock.after(left > MINUTE ? left % MINUTE || MINUTE : left % 1000 || 1000, () => void step().catch(() => undefined))
  }
  void step().catch(() => undefined)
}

// minutes null: a pass with no end. Starting from off clears the last pass's list.
async function startAfk($: EngineInterface, minutes: number | null) {
  await loadAfk($)
  const now = await $.clock.now()
  if (!isAfkOn(now)) afkRan = []
  afkUntil = minutes === null ? Infinity : now + minutes * MINUTE
  afkTotal = minutes === null ? 0 : minutes * MINUTE
  keepAfk($)
  scheduleAfk($)
  $.ui.invalidate('ui.render')
  return minutes === null ? text.afk.startedForever : fill(text.afk.started, { time: fill(text.card.idleMin, { n: minutes }) })
}

function endAfk($: EngineInterface) {
  afkUntil = 0
  afkTotal = 0
  afkTick++
  keepAfk($)
  $.ui.invalidate('ui.render')
}

// Anyone may end the pass; only the person starts it, so Claude cannot lift its own holds.
async function afkCommand($: EngineInterface, word: string, isPerson: boolean) {
  if (word === 'off') {
    await loadAfk($)
    if (afkUntil !== 0) endAfk($)
    return text.afk.ended
  }
  if (!isPerson) return text.afk.onlyTyped
  if (word === 'inf' || word === text.afk.forever) return startAfk($, null)
  const minutes = Number(word)
  return AFK_MINUTES.includes(minutes) ? startAfk($, minutes) : text.afk.usage
}

// A click on the AFK pill or the ran chip; false when the id is neither.
async function heardAfk($: EngineInterface, id: string) {
  if (!id.startsWith(`${AFK_CHIP}-`)) return id === AFK_CHIP
  const word = id.slice(AFK_CHIP.length + 1)
  if (word === 'clear') {
    afkRan = []
    keepAfk($)
    $.ui.invalidate('ui.render')
    return true
  }
  if (word !== 'open') toast($, await afkCommand($, word, true))
  return true
}

// During an AFK pass: a held command runs with no card, unless it is on the floor: its card shows for a minute, in case the person is at the screen, then falls to the chip.
async function passAway($: EngineInterface, next: { signal: AbortSignal }, risk: Risk, command: string, rules: UserRule[], session: Session | undefined): Promise<'run' | { deny: string }> {
  const floor = risk.isError ? risk : afkFloor(command, rules, session)
  if (!floor) {
    afkRan = [...afkRan, command].slice(-AFK_RAN_MAX)
    keepAfk($)
    $.ui.invalidate('ui.render')
    return 'run'
  }
  const deny = fill(text.deny.afk, { reason: floor.reason })
  if (await canDraw($)) return holdRisky($, next, floor, command, AFK_CARD_MS, deny)
  try {
    const report = await measure(ioOf($), floor)
    waiting.set(keyOf(command), { held: { id: ++lastId, joinedAt: 0, command, risk: floor, report, plain: plainFor(floor, report), decision: 'idle' }, answer: null })
    await keepWaiting($)
  } catch {
    // With no report the card could not draw, so the command is only refused.
  }
  $.ui.invalidate('ui.render')
  return { deny }
}

const clockGlyph = () => (look.nerd ? String.fromCodePoint(0xf017) : '◷')
const countCells = (counts: NonNullable<ChoiceProps['counts']>) => counts.reduce((sum, count) => sum + 1 + [...count.glyph].length + count.text.length, 0)

// The AFK pill also carries the answered commands Claude has not asked for again, so they take no chip of their own.
function afkReadouts({ Box, Client, Text }: Pick<Elements, 'Box' | 'Client' | 'Text'>, now: number, labels: LabelsMode, answered: Waiting[]): unknown[] {
  const lead = bare(look.glyph.warn)
  const pillOf = (props: ChoiceProps) => <Box key={`${AFK_CHIP}-pill`} flexDirection="row"><Client key={AFK_CHIP} module="./choice.tsx" height={1} props={props} /></Box>
  const waitCount = answered.length === 0 ? [] : [{ glyph: clockGlyph(), glyphColor: THEME.accent, text: String(answered.length) }]
  const words = answered.length === 0 ? null : quietWords(answered)
  const headTip = (label: string, tipText: string) =>
    words ? { glyph: clockGlyph(), label: fill(answered.length === 1 ? words.one : words.many, { n: answered.length }), text: `${quietNote(answered)} ${tipText}` } : { glyph: lead, label, text: tipText }
  if (isAfkOn(now)) {
    const fold = labels === 'never' ? { compact: true } : labels === 'auto' ? { compact: false } : {}
    const forever = afkUntil === Infinity
    const label = fill(text.afk.label, { time: forever ? text.afk.forever : countdownOf(afkUntil - now, afkTotal).time })
    const lengths = AFK_MINUTES.map(n => ({ id: `${AFK_CHIP}-${n}`, label: fill(text.afk.minutes, { n }), isOn: !forever && afkTotal === n * MINUTE }))
    const options = [...lengths, { id: `${AFK_CHIP}-inf`, label: text.afk.forever, isOn: forever }, { id: `${AFK_CHIP}-off`, label: text.afk.off }]
    const tips = [
      headTip(label, text.afk.tipHead),
      ...lengths.map(each => ({ glyph: lead, label: each.label, text: fill(text.afk.tipLength, { time: each.label }) })),
      { glyph: lead, label: text.afk.forever, text: text.afk.tipForever },
      { glyph: lead, label: text.afk.off, text: text.afk.tipOff },
    ]
    // The lead takes a space and its glyph before the label.
    return [pillOf({ id: AFK_CHIP, label, options, mode: null, bg: THEME.surface3, nerd: look.nerd, isIdle: true, still, tips, lead, leadColor: THEME.alert, icon: lead, cells: 2 + choiceCells(label, look.nerd) + countCells(waitCount), counts: waitCount, ...fold })]
  }
  const lengths = AFK_MINUTES.map(n => ({ id: `${AFK_CHIP}-${n}`, label: fill(text.afk.minutes, { n }) }))
  const ran = afkRan.length
  const clear = ran === 0 ? [] : [{ id: `${AFK_CHIP}-clear`, label: fill(ran === 1 ? text.afk.clear.one : text.afk.clear.many, { n: ran }) }]
  const head = ran === 0 ? text.afk.tipOffHead : fill(text.afk.ranTip, { n: ran, command: oneLine(afkRan[ran - 1]!) })
  const tips = [
    headTip(text.afk.offLabel, head),
    ...lengths.map(each => ({ glyph: lead, label: each.label, text: fill(text.afk.tipStart, { time: each.label }) })),
    { glyph: lead, label: text.afk.forever, text: text.afk.tipStartForever },
    ...clear.map(each => ({ glyph: lead, label: each.label, text: fill(text.afk.tipClear, { n: ran }) })),
  ]
  const counts = [...(ran === 0 ? [] : [{ glyph: bare(look.glyph.ok), glyphColor: THEME.good, text: String(ran) }]), ...waitCount]
  // The caps on Nerd, a space and the glyph, then each count's space, glyph and digits, then the head's one trailing space.
  const cells = (look.nerd ? 2 : 0) + 3 + countCells(counts)
  return [pillOf({ id: AFK_CHIP, label: '', options: [...lengths, { id: `${AFK_CHIP}-inf`, label: text.afk.forever }, ...clear], mode: null, bg: THEME.surface3, nerd: look.nerd, isIdle: true, still, tips, lead, leadColor: AFK_OFF_COLOR, cells, counts })]
}

// PowerShell and Monitor run shell commands too, so they pass the same checks; only Bash's rm is rewritten to the bin.
async function guardShell($: EngineInterface, e: any, next: any) {
  if (!isEnabled) return next(e)
  const command = String(e.command ?? '')
  if (e.tool === 'Monitor' && command === '') return next(e)
  const seen = await judgeSafely($, command)
  // With On check error set to Run, a check that failed lets the command through and says so once.
  if (!isFailClosed && isCheckBroken(seen)) warnOnce($, seen.failed ?? seen.risk?.reason)
  const judged = applyOnError(seen)
  // A plain rm inside the session folder goes to the bin, with no card; the person's passed rules and holds are no reason to delete for good.
  if (isBinning && e.tool === 'Bash' && judged.failed === undefined) {
    const recycling = { session: judged.session!, isWindows: await isWindowsHost($), rules: judged.rules! }
    let plan = planRecycle(command, recycling)
    // Outside that folder only a target this session made, that nothing keeps and the ledger does not name, goes with no card.
    const outside = plan ? [] : outsideTargets(command, recycling)
    if (outside.length > 0) {
      const approved = await approveTargets($, outside, recycling.session, recycling.isWindows)
      plan = planRecycle(command, { ...recycling, outside: path => approved.has(approvalKey(path, recycling.isWindows)) })
    }
    const script = plan ? await prepareBin($) : null
    if (plan && script) return next({ ...e, command: plan(script) })
  }
  if (!judged.risk) return next(e)
  let outcome: 'run' | { deny: string }
  undecided.add(command)
  try {
    await loadAfk($)
    const isAway = isAfkOn(await $.clock.now())
    // A failed check, even a lost rules.json, could hide a hold the floor keeps, so the pass refuses it.
    const awayRisk = judged.failed === undefined ? judged.risk : errorRisk(judged.failed)
    outcome = (await useStored($, next, judged.command)) ?? (isAway ? await passAway($, next, awayRisk, judged.command, judged.rules ?? [], judged.session) : await holdRisky($, next, judged.risk, judged.command))
  } catch {
    outcome = { deny: 'Blast radius hit an error while checking this command and did not run it. Do not retry it unless the user asks you to.' }
  }
  undecided.delete(command)
  // next runs outside the try, so an error from the command itself passes through unchanged.
  if (outcome === 'run') return next(e)
  // A held command that was refused never reaches the permission check, so its denial is noted here.
  await noteCheck($, e, 'denied')
  return outcome
}

// Risky commands whose verdict has not come: a guard that fails on one of them refuses it whatever On check error says.
const undecided = new Set<string>()

// Claude Code runs the command when its guard fails, and it fails any guard that waits 20 minutes, so the failure is answered here.
function guardFailed($: EngineInterface, e: any, next: any) {
  const command = String(e.command ?? '')
  const deny = refusalOf(next, isFailClosed, undecided.delete(command))
  if (deny === null) return next(e)
  // The hold may never wake to take its card down, and a click on it would answer nothing.
  const mine = queue.find(card => !card.isStored && keyOf(card.command) === keyOf(command))
  // Not awaited: this handler has a second to answer, or the command runs after all.
  if (mine) {
    mine.decision = 'interrupted'
    void leave($, [mine]).catch(() => undefined)
  }
  void noteCheck($, e, 'denied')
  return { deny }
}

export const register: Register = (on, options) => {
  still = options.animations === false
  toasts.isStill = still
  // This mod's toasts draw as cards in the band; Claude Code's own box is narrow and cuts them.
  on('ui.toast', async ($, e, next) => {
    const own = ownToasts.indexOf(e.text)
    if (own >= 0) ownToasts.splice(own, 1)
    // Another mod's toast stays its own to draw, unless the hold card is covering the band where it would show.
    const isCardUp = queue.length > 0
    if (own < 0 && !isCardUp) return next(e)
    const id = toasts.add(e.text)
    $.ui.invalidate('ui.render')
    $.clock.after(e.timeoutMs ?? TOAST_MS, () => {
      toasts.drop(id)
      $.ui.invalidate('ui.render')
    })
    return { value: undefined }
  })

  checks = []
  checksLoad = null
  isEnabled = options.enabled !== false
  isExplaining = options.explain === true
  idleMs = idleOf(options.idle)
  isFailClosed = options.onError !== 'Run'
  isBinning = options.recycle === true
  isAlwaysCard = options.alwaysCard === true
  binScript = null
  waiting.clear()
  waitingLoad = null
  iconMode = (options.icons as IconMode | undefined) ?? 'auto'
  // A forced mode needs no detection; auto loads the saved answer, then checks the terminal font beside the hooks.
  look = lookFor(iconMode === 'nerd')

  on('session.start', async ($, e, next) => {
    await loadLook($)
    await $.command.register({
      name: 'mod-blast-radius',
      description: text.ui.commandDescription,
      argumentHint: '[settings]',
    })
    await $.state.set({ plugin: 'mod-blast-radius', key: 'pane' }, await isSettingsOpen($))
    if (isBinning) await noteSession($)
    $.ui.invalidate('ui.render')

    return next(e)
  })

  on('tool.call', { tool: 'Bash' }, guardShell).catch(guardFailed)
  on('tool.call', { tool: 'PowerShell' }, guardShell).catch(guardFailed)
  on('tool.call', { tool: 'Monitor' }, guardShell).catch(guardFailed)

  // Every tool call passes here once: a check that asked is settled by what became of the call. A main-loop result also carries what tell() saved.
  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    await settleCheck($, e, result)
    if (e.agentId !== undefined || toTell.length === 0 || result.deny !== undefined) return result
    const context = [...(result.context ?? []), ...toTell]
    toTell = []
    return { ...result, context }
  })

  // Watches every permission check of the session; the verdict it returns is the one beneath, except where no surface can answer a hold, so the permission system asks.
  on('tool.check', async ($, e, next) => {
    let verdict = await next(e)
    if (SHELL_TOOLS.has(e.tool) && isEnabled && verdict.decision !== 'deny' && !(await canDraw($))) {
      const { risk } = applyOnError(await judgeSafely($, (e.input as { command?: unknown } | null)?.command))
      if (risk) verdict = { decision: 'ask', reason: fill(text.ui.askReason, { reason: risk.reason }) }
    }
    await noteCheck($, e, verdictOfCheck(verdict.decision))
    return verdict
  })

  // /clear ends the session and starts no new one, so the count starts again here.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      keepChecks($, [])
      isAfkCleared = true
    }
    await savedChecks.flush(() => saveChecks($))
    waiting.clear()
    waitingLoad = Promise.resolve()
    // Unload is this mod alone going off: the session goes on, and its list with it.
    if (e.reason !== 'unload') await keepWaiting($)
    toTell = []
    queue = queue.filter(card => !card.isStored)
    refocus()
    $.ui.invalidate('ui.render')
    return next(e)
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === SETTINGS_PANE || e.id === LIST_PANE) await $.state.set({ plugin: 'mod-blast-radius', key: 'pane' }, false)

    return next(e)
  })

  // One panel at a time: another mod's pane opening closes this mod's panels, deferred past that plugin's dispatch.
  on('state.set', async ($, e, next) => {
    if (e.key === 'pane' && e.plugin !== 'mod-blast-radius' && e.value === true) {
      $.clock.after(0, async () => {
        await closePanes($)
        await $.state.set({ plugin: 'mod-blast-radius', key: 'pane' }, false)
      })
    }

    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (!(e as { agentId?: string }).agentId) {
      working = true
      // session.start does not fire again after /clear, so each turn start settles the new session's time before its tools run.
      if (isBinning) await noteSession($)
      if (isAfkCleared) {
        isAfkCleared = false
        await loadAfk($)
        if (afkUntil !== 0) keepAfk($)
      }
      $.ui.invalidate('ui.render')
    }

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (!e.agentId) {
      working = false
      const left = toTell
      toTell = []
      for (const message of left) tell($, message)
      $.ui.invalidate('ui.render')
    }

    return next(e)
  })

  on('command.run', { command: 'mod-blast-radius' }, async ($, e) => ({ text: await answer($, e.args, e.origin?.kind === 'composer') }))

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    await loadLook($)
    // @ts-expect-error The host's types omit Client from a Pane's elements, yet a Pane draws it.
    const { Box, Button, Client, Text } = $.ui.resolve(e)

    if (e.requestId === LIST_PANE) {
      if (!held?.report || !held.plain) return next(e)
      const { report, plain, risk, command } = held
      const { source } = whyOf(risk)
      const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? ''
      const plainText = (key: string, value: string, color: string, extra: Record<string, unknown> = {}) => <Text key={key} color={color} wrap="wrap" {...extra}>{value}</Text>
      const { rules } = await loadRules($)
      const { shown, rest } = stepsView(segmentsOf(command, rules))
      // Haiku's step sentences line up with the risky steps only, so a shown step maps to its place among them.
      const riskyIndex = (index: number) => shown.slice(0, index).filter(step => step.risk).length
      const does = [
        ...shown.map((step, index) => (
          <Box key={`does-${index}`} flexDirection="column" marginTop={index === 0 ? 0 : 1}>
            {spansText(Text, colorStep(step.text, rules), `does-${index}-text`)}
            {plainText(`does-${index}-says`, (step.risk && held!.described?.steps[riskyIndex(index)]) || step.says, step.risk ? THEME.onSurface : THEME.muted)}
          </Box>
        )),
        rest ? plainText('does-rest', rest, THEME.muted) : null,
      ]
      const everyRow = wrapSpans(colorLines(command, rules), Math.max(20, e.props.bodyColumns - 6), Number.POSITIVE_INFINITY).rows
      const hidden = Math.max(0, everyRow.length - FULL_ROWS)
      const isFull = hidden > 0 && held?.isFull === true
      const fullShown = everyRow.slice(0, isFull ? FULL_ROWS_OPEN : FULL_ROWS)
      const moreLabel = isFull ? text.ui.showLess : fill(text.ui.moreLines, { n: hidden })
      const moreArrow = isFull ? look.glyph.less : look.glyph.more
      // The expand standard: arrow, then a muted label, pinned right on the last text row.
      const moreControl = (
        <Client key="blast-more" module="./entry.tsx" width={[...moreLabel].length + 4} height={1} props={{ id: MORE, label: moreLabel, lead: moreArrow, leadColor: THEME.accent, isOpen: false, bg: cardFill(), idle: THEME.muted, still, nerd: look.nerd, tip: { glyph: moreArrow, label: moreLabel, text: isFull ? text.ui.tipShowLess : text.ui.tipShowAll } } satisfies EntryProps} />
      )
      const fullRows = fullShown.map((row, index) => {
        const line = spansText(Text, row.length ? row : [{ text: ' ', role: 'plain' }], `full-${index}`)
        return hidden > 0 && index === fullShown.length - 1 ? (
          <Box key="full-last-row" flexDirection="row">
            <Box key="full-last-text" flexShrink={1}>{line}</Box>
            <Box key="full-last-gap" flexGrow={1} />
            <Box key="full-last-more" flexShrink={0}>{moreControl}</Box>
          </Box>
        ) : line
      })
      // One pill per role, in a wash of its color.
      const legend = LEGEND.map(span => {
        const hue = roleProps(span.role).color
        return pill({ Box, Text }, look.nerd, mix(hue, THEME.bg, WASH), <Text color={hue}>{look.nerd ? span.text : ` ${span.text} `}</Text>, `legend-${span.role}`, THEME.bg)
      })

      const touches: unknown[] = [
        <Text key="touch-total" color={THEME.onSurface} wrap="wrap">{figures(Text, report.listTitle ?? fill(text.ui.wouldSummary, { summary: report.summary }), 'touch-total')}</Text>,
      ]
      report.groups.forEach((group, index) => {
        const color = NOT_LOST.includes(group.title) ? THEME.onSurface : THEME.alert
        touches.push(plainText(`touch-${index}-title`, group.title, THEME.muted, { bold: true }))
        if (group.entries) {
          const byDir = new Map<string, { name: string; detail: string }[]>()
          for (const entry of group.entries) byDir.set(entry.dir, [...(byDir.get(entry.dir) ?? []), entry])
          let drawn = 0
          for (const [dir, files] of byDir) {
            if (drawn >= 400) break
            touches.push(plainText(`dir-${index}-${drawn}`, `${tilde(dir, home)}/`, THEME.muted))
            for (const file of files) {
              touches.push(
                <Text key={`file-${index}-${drawn}`} wrap="wrap">
                  <Text key={`file-${index}-${drawn}-name`} color={color}>{`  ${file.name}`}</Text>
                  <Text key={`file-${index}-${drawn}-size`} color={THEME.muted}>{`  ${file.detail}`}</Text>
                </Text>,
              )
              drawn++
            }
          }
          if (group.entries.length > drawn) touches.push(plainText(`touch-${index}-rest`, fill(text.ui.andMoreNotShown, { n: group.entries.length - drawn }), THEME.muted))
        } else {
          ;(group.all ?? group.lines).forEach((line, at) => touches.push(<Text key={`line-${index}-${at}`} color={color} wrap="wrap">{figures(Text, line, `line-${index}-${at}`)}</Text>))
        }
      })
      if (report.isUnknown && report.note) touches.push(plainText('touch-note', report.note, THEME.muted))

      return (
        <Box flexDirection="column" backgroundColor={THEME.bg} paddingX={1} minHeight={e.props.scroll.bodyRows}>
          {tabRow({ Box, Client, Text }, look.nerd, tabs(false), still)}
          {section({ Box, Text }, look, 'does', 'menu-headsup', text.ui.sectionDoes, [...does, plainText('why-source', fill(text.ui.heldBy, { source: source.replace(/\.$/, '') }), THEME.muted, { key: 'why-source' })])}
          {section({ Box, Text }, look, 'touches', 'tool', text.ui.sectionTouches, touches)}
          {section({ Box, Text }, look, 'undo', 'actions', text.ui.sectionUndo, [plainText('undo-text', plain.undo, THEME.onSurface)])}
          {section({ Box, Text }, look, 'full', 'prompt', text.ui.sectionFull, fullRows)}
          {cardGap({ Box, Text }, 'legend')}
          <Box key="legend-row" flexDirection="row" flexWrap="wrap" columnGap={1}>{legend}</Box>
          {checks.length > 0 ? checksSection({ Box, Text }, checks, e.props.bodyColumns) : null}
          <Box key="footer-space" height={FOOTER_ROWS} flexShrink={0} />
          {paneFooter({ Box, Text }, hoveredTip(), e.props.bodyColumns, e.props.scroll, [], { hint: `${text.ui.readOnly} ${MARK.sep} ${text.ui.answerOnCard}` })}
        </Box>
      )
    }
    if (e.requestId !== SETTINGS_PANE) return next(e)

    const rows = (await $.config.list()).filter(row => row.key.startsWith('mod-blast-radius.'))
    // A saved change reloads this mod, which redraws the panel with the new value.
    const run = async (action: Action) => {
      const said = action.command === 'mod-blast-radius' ? answer($, action.args ?? '', true) : $.command.run({ command: action.command, args: action.args ?? '' }).then(() => fill(text.ui.ran, { command: action.command }))
      note = await said.then(reply => `${MARK.ok} ${reply || action.label}`).catch(error => `${MARK.warn} ${String(error)}`)
      $.ui.invalidate('ui.render')
    }
    const patterns = BUILT_IN.map((name, index) => (
      <Box key={`built-in-${index}`} flexDirection="row" columnGap={1}>
        <Text color={THEME.accent}>{MARK.bullet}</Text>
        <Text color={THEME.onSurface} wrap="truncate-end">{name}</Text>
      </Box>
    ))
    const loaded = await loadRules($)
    const bad = loaded.notes.length ? `${MARK.warn} ${loaded.notes[0]}${loaded.notes.length > 1 ? fill(text.ui.moreProblems, { n: loaded.notes.length - 1 }) : ''}` : ''
    const ruleLines = [
      <Text key="rules-path" color={THEME.onSurface} wrap="truncate-end">{`~/${RULES_FILE}`}</Text>,
      <Text key="rules-format" color={THEME.muted} wrap="truncate-end">{'[{ "pattern": "terraform\\s+destroy", "reason": "Destroys infrastructure", "flags": "i" }]'}</Text>,
      <Text key="rules-count" color={THEME.muted}>{`${fill(text.ui.rulesLoaded, { rules: plural(loaded.rules.length, text.units.rule) })} ${MARK.sep} ${text.ui.rulesNote}`}</Text>,
    ]

    return (
      <Box flexDirection="column" backgroundColor={THEME.bg} paddingX={1} minHeight={e.props.scroll.bodyRows}>
        {tabRow({ Box, Client, Text }, look.nerd, tabs(true), still)}
        {settingsBody({ Box, Button, Client, Text }, look, { rows, actions, working, run, previews, still: still, tips: text.settingTips, mod: 'mod-blast-radius' })}
        {section({ Box, Text }, look, 'rules', 'Bash', text.ui.sectionRules, ruleLines)}
        {section({ Box, Text }, look, 'built-in', 'Bash', text.ui.sectionBuiltIn, patterns)}
        <Box key="footer-space" height={FOOTER_ROWS} flexShrink={0} />
        {paneFooter({ Box, Text }, hoveredTip(), e.props.bodyColumns, e.props.scroll, actionReveals(actions, look, working), { hint: `${text.ui.statusHint} ${MARK.sep} ${text.ui.statusHintSaved}`, status: withMark(look, note || bad) })}
      </Box>
    )
  })

  // The waiting chip is drawn by mod-menu, which hands its hovers and clicks back here.
  on('state.set', { plugin: 'mod-menu', key: 'relay' }, async ($, e, next) => {
    const data = relayedTo(e.value, 'mod-blast-radius')
    if (data !== undefined) {
      $.clock.after(0, async () => {
        if (isTipMessage(data)) hover($, data)
        else if ((data as EntryMessage)?.type === 'menu-entry' && (data as EntryMessage).id === WAIT_CHIP) await reopenWaiting($).catch(() => {})
        else if ((data as EntryMessage)?.type === 'menu-entry') await heardAfk($, (data as EntryMessage).id).catch(() => false)
      })
    }

    return next(e)
  })

  // Cancel, Details and Run are entry Clients in the card; a click posts the entry's id.
  on('ui.message', async ($, e, next) => {
    if (isTipMessage(e.data)) {
      hover($, e.data)
      return next(e)
    }
    openSetting($, e.data)
    const change = settingChoice(e.data)
    if (change) await saveSetting($, change.key, change.value)
    const clicked = e.data as EntryMessage
    const dismissed = clicked?.type === 'menu-entry' ? toasts.idOf(clicked.id) : undefined
    if (dismissed !== undefined) {
      toasts.drop(dismissed)
      $.ui.invalidate('ui.render')
      return next(e)
    }
    const message = e.data as EntryMessage
    if (message?.type === 'menu-entry' && message.id === WAIT_CHIP) await reopenWaiting($)
    if (message?.type === 'menu-entry' && (await heardAfk($, message.id))) return next(e)
    if (message?.type === 'menu-entry') await choose($, message.id)
    // The Details pane's expand control only changes how much of the command it draws; the card's Run and Cancel never read it.
    if (message?.type === 'menu-entry' && message.id === DOES_MORE && held) {
      opened = held
      held.isDoesOpen = !held.isDoesOpen
      $.ui.invalidate('ui.render')
    }
    if (message?.type === 'menu-entry' && message.id === MORE && held) {
      held.isFull = !held.isFull
      $.ui.invalidate('ui.render')
    }
    // The title line's tabs swap Details and Settings; the open tab does nothing.
    if (message?.type === 'menu-entry' && message.id === SETTINGS_TAB && !(await isSettingsOpen($))) await toggleSettings($)
    if (message?.type === 'menu-entry' && message.id === DETAILS_TAB && !(await isPaneOpen($, LIST_PANE))) await toggleList($)

    return next(e)
  })

  // The hold is a card above the pill row, so it draws wherever the band does, desktop included.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    await loadLook($)
    // @ts-expect-error The host's types omit Client from a Pane's elements, yet a Pane draws it.
    const { Box, Button, Client, Input, Text } = $.ui.resolve(e)
    // The waiting chip ends the pill row; with labels off, or a row too narrow for the words, it shows the icon and the count only.
    await loadWaiting($)
    await loadChecks($)
    const chips =[...waiting.values()]
    await loadAfk($)
    const now = await $.clock.now()
    // The AFK pill shows whenever holds are on, so the pass is one hover away.
    const hasAfk = isEnabled
    const drawRow = async (group: unknown[], row: unknown[], rest: unknown[], tip: unknown) => {
      const labels = labelsOf((await $.state.get({ plugin: 'mod-menu', key: 'labels' }).catch(() => undefined))?.value)
      const answered = chips.filter(each => each.answer)
      const open = chips.filter(each => !each.answer)
      const readouts = (mode: 'full' | 'count') => [...afkReadouts({ Box, Client, Text }, now, labels, answered), ...(open.length > 0 ? [waitChip({ Box, Client, Text }, mode, open)] : [])]
      // mod-menu draws the chip in the one shared row and fits that row itself.
      const hosted = (await $.state.get({ plugin: 'mod-menu', key: 'host' }).catch(() => undefined))?.value === true
      if (hosted) return pillRow({ Box, Client, Text }, look.nerd, group, [...row, hiddenReadouts({ Box }, readouts(labels === 'never' ? 'count' : 'full'))], rest, tip, e.props.bodyColumns)
      const draw = (mode: 'full' | 'count') => pillRow({ Box, Client, Text }, look.nerd, group, [...row, ...readouts(mode)], rest, tip, e.props.bodyColumns)
      const full = draw(labels === 'never' ? 'count' : 'full')
      return labels !== 'never' && isChipCut(full) ? draw('count') : full
    }
    // A hold can end while next(e) is awaited, so this render draws the cards it started with.
    const [shown, cards] = [held, queue]
    if (cards.length === 0) {
      undrawn = new Set()
      if (toasts.items.length === 0 && chips.length === 0 && !hasAfk) return next(e)
      const others = await next(e)
      const { group, row, rest, tip } = splitRow(others)
      const said = toastCards({ Box, Client, Text }, toasts, look, text.tipToast)
      if (chips.length > 0 || hasAfk) return drawRow(group, row, [...said, ...rest], hovered?.id && hovered !== bandExpired ? tipLine({ Box, Text }, tipText(hovered)) : tip)
      if (group.length > 0 || row.length > 0) return pillRow({ Box, Client, Text }, look.nerd, group, row, [...said, ...rest], tip, e.props.bodyColumns)
      return (
        <Box key="toasts-blast" flexDirection="column">
          {said}
          {others}
        </Box>
      )
    }
    const { group, row, tip: menuTip } = splitRow(await next(e))
    const said = toastCards({ Box, Client, Text }, toasts, look, text.tipToast)
    const tip = hovered?.id && hovered !== bandExpired ? tipLine({ Box, Text }, tipText(hovered)) : menuTip

    // While a call is held only the card and the pill row draw, so other rows cannot fill the band and cut the card off.
    const elements = { Box, Button, Client, Input, Text }
    const handlers: Handlers = { onKey: id => choose($, id), onInput: value => typeReason($, value), onSubmit: value => sendReason($, value) }
    const fit = listFit(cards.length, e.props.maxRows)
    const inView = shown ? [shown] : cards.slice(0, fit.shown)
    undrawn = new Set(cards.filter(each => !inView.includes(each)).map(each => each.id))
    const card = shown ? holdCard(elements, shown, e.props.bodyColumns, e.props.maxRows, handlers, sessionCount(checks), cards.length) : holdList(elements, cards, fit, e.props.bodyColumns, handlers)
    const exclusive = <Box key="band-exclusive" display="none" />
    if (chips.length > 0 || hasAfk) return drawRow(group, row, [...said, card, exclusive], tip)
    return pillRow({ Box, Client, Text }, look.nerd, group, row, [...said, card, exclusive], tip, e.props.bodyColumns)
  })
}
