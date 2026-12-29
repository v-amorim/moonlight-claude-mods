// mod-wrap-up / hooks/register.tsx, by v-amorim
// Registers the wrap-up pill, commands, settings pane and handoff or compact actions with the engine.
import type { ConfigValue, EngineInterface, ModelCompleteRequest, ModelCompleteResult, ModelForkResult, PluginState, Register, RenderElement } from 'claude-code'

import { archiveLedger, archiveMarkdown, AUTO_SCHEMA, AUTO_SYSTEM, autoPrompt, capWords, clampCompactAt, clampCompactTokens, clampEvery, clampSeamTokens, pastSeam, emptyLedger, flip, gatherFragments, isDue, ledgerLines, ledgerMarkdown, MAX_PENDING, mergeDelta, mergeFragments, parseRelated, pendingCandidates, parseUpdate, readLedger, recallLines, RELATED_SCHEMA, RELATED_SYSTEM, relatedPrompt, restoreContext, shortGoal, shouldCompact, yieldsToManual, countGates, type Carry, type CompactMarks, type Delta, type Fragment, type GatesRun, type Ledger } from './ledger'
import { ALSO_KEEP, buildPrompt, LANGUAGE_RULE, clampWords, compactNote, FORK_FAILURES, isFresh, parseNames, parseThreads, scopeNote, threadsPrompt, THREADS_SCHEMA, THREADS_SYSTEM, transcriptText, type AlsoId, type Names, type Thread } from './handoff'
import { cardFill, detectNerd, FOOTER_ROWS, lookFor, paneFooter, sepText, titleEdge, type IconMode, withMark } from './look'
import { isTipMessage, tipText, type EntryMessage, type EntryProps, type Tip, type TipMessage } from './entry'
import { choiceCells, type ChoiceProps } from './choice'
import { hiddenReadouts, labelsOf, PILL, pill, pillRow, splitRow, tabRow, tipLine } from './pills'
import { relayedTo } from './relay'
import { TOAST_MS, ToastList, toastCards } from './toasts'
import { logCall } from './calllog'
import { actionReveals, openSetting, settingChoice, settingsBody, type Action, type Previews, type Range } from './settings'
import { recordSpend } from './spend'
import { bridgeOn, endBridge, folderOf, startBridge, type BridgeRecord } from './bridge'
import { hasInflight, inflightLines, isFromTurn, NONE as NO_WORK, readInflight, stopFile, type Inflight } from './inflight'
import { bytesOf, scanTail } from './tail'
import text from './text'
import { freeTopic, lateNext, latestTitle, planNames, remember, titled, type NamePlan } from './titles'
import { canOpenWindow, isSessionId, joinFile, joinToken, readJoin, windowArgv, type Join } from './window'
import style from './style'
import { fill, MARK, statusColor, THEME } from './theme'

const PANE = 'wrap-up'

// The settings (userConfig), fixed per activation: a change reloads the mod.
let iconMode: IconMode = 'auto'
let maxWords = clampWords(undefined)
let look = lookFor(false)

// The automatic handoff (opt-in, off by default), fixed per activation like the settings above.
let autoOn = false
let every = 1
let marks: CompactMarks = { percent: 65, tokens: 400_000 }
let seam = 100_000
let compactOn = false
let newWindow = true
// /resume lists sessions by the folder they started in, so the next window opens there however far this session's cwd has moved.
let rootCwd = ''
// The next session's name once this one handed off to a new tab: it stays open, its automatic handoff stops, and a card says where the work went.
let handedOff: string | null = null
let isHandedOffShown = false
// This session was reopened to read after a clear in place; the handoff stayed in the tab that cleared.
let isReopened = false
// Work done here after the handoff never reaches the new session, so the handed off card says so once a turn starts here.
let isStillWorkingShown = false

// Counters that reset on a compaction, a clear or a newer run; a result that finds them moved is stale and dropped.
let turnsSince = 0
let runId = 0
let epoch = 0
let cursor = 0
// Handoffs at the mark in a row whose ledger update failed; the third goes ahead anyway.
let failedMarks = 0
const MAX_FAILED_MARKS = 3
// A clear waits for the first prompt to decide; a compaction waits for the next one to carry the handoff.
let awaitFirst = false
let inject = false
// Recall lines already sent this session, so a long talk on one topic does not repeat them on every prompt.
const recalled = new Set<string>()
let manualAt: number | null = null
// When the mod's own clear at the mark ran, so the first prompt after it never asks "related?".
let carriedAt: number | null = null
let ledgerPath = ''

// The turn end that may still hand off: set as the turn ends, gone once the handoff goes on or something stops it. $.state keeps a copy, since a reload drops this one and the countdown's timer.
type TurnEnd = NonNullable<PluginState['mod-wrap-up']['ending']>
let ending: TurnEnd | null = null
// The countdown before the handoff at the mark or at a break, never without an ending; left is 0 while the ledger catches up.
type Countdown = { token: number; left: number; tokens: number; percent: number; isSeam: boolean }
let countdown: Countdown | null = null
let countToken = 0
// What ended a turn end's wait; the log writes these words. not-due: the context was not past what a handoff needs.
type StopReason = 'handoff' | 'new-turn' | 'draft' | 'cancel' | 'manual' | 'session-end' | 'update-failed' | 'no-handoff' | 'not-due' | 'error'
// handoff_now waits here for its turn to end; isCancelled waits for the next prompt to tell Claude nothing was cleared.
let requested: { note: string } | null = null
let isCancelled = false
// Claude heard in the middle of a turn that the context is past the mark; a clear or a compaction starts over.
let isMarkTold = false

const HANDOFF_NOW = 'handoff_now'

// The chain this process works on: the session id it started with, kept across /compact and a carried /clear.
let chain = ''
let clearedFrom = ''
// The first prompt after a clear was carried or started fresh; held is the other chain a switch brings back.
// link: the two sessions' own names and hops, and their topic, for the card's header; isFull: the cut goal shows in full; previous: the cleared session Open previous reopens, empty for none.
type Link = Pick<NamePlan, 'oldOwn' | 'nextOwn' | 'topic' | 'oldHop' | 'nextHop'>
type Choice = { carry: Carry; goal: string; token: number; link: Link; isFull: boolean; previous: string }
const NO_LINK: Link = { oldOwn: '', nextOwn: '', topic: '', oldHop: 0, nextHop: 0 }
let choice: Choice | null = null
let choiceToken = 0
let held: string | null = null

let working = false
let isRunning = false
let pickThreads = true
let note = ''

type Mode = 'handoff' | 'compact'
type NameId = 'this' | 'next'
const NAME_IDS: NameId[] = ['this', 'next']
const NO_NAMES: Names = { this: '', next: '', topic: '' }
// The card that picks what carries over; threads and names are null while Haiku still reads the session.
type Card = { mode: Mode; threads: Thread[] | null; kept: boolean[]; also: Record<AlsoId, boolean>; names: Names | null; hops: { old: number; next: number }; useNames: Record<NameId, boolean>; token: number }

let card: Card | null = null
// The choices card a pill cut to its icon opens above the row.
let isMenuOpen = false
let cardToken = 0
let actions: Action[] = []
let previews: Previews | undefined
let fields: Record<string, Range> | undefined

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

const isOpen = async ($: EngineInterface) => (await $.ui.panes()).some(pane => pane.id === PANE && pane.isPlaced)

// `/mod-wrap-up settings` toggles the panel. An unplaced pane is waiting, not open.
async function togglePane($: EngineInterface) {
  if (await isOpen($)) {
    await $.ui.close({ id: PANE })
    await $.state.set({ plugin: 'mod-wrap-up', key: 'pane' }, false)
    return
  }
  note = ''
  const showcase = await $.fs.read(`${$.plugin.root}/showcase.json`).then(text => JSON.parse(String(text))).catch(() => null)
  previews = showcase?.previews
  fields = await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`).then(text => JSON.parse(String(text)).userConfig).catch(() => undefined)
  actions = (Array.isArray(showcase?.actions) ? showcase.actions : []).map((action: Action) => ({ ...action, isLocal: action.command === 'mod-wrap-up' }))
  const opened = await $.ui.open({ id: PANE, title: text.paneName, closeOnEscape: true })
  if (!opened.isPlaced) $.ui.toast(fill(text.settingsWaiting, { reason: opened.reason }))
  await $.state.set({ plugin: 'mod-wrap-up', key: 'pane' }, opened.isPlaced)
}

// The pane shows the last outcome; a failure is a toast, since a long line in the pill row wraps and breaks it.
function say($: EngineInterface, line: string) {
  note = line
  if (line.startsWith(MARK.warn)) $.ui.toast(line.slice(MARK.warn.length).trim())
  $.ui.invalidate('ui.render')
}

// Puts the waiting handoff into the fresh prompt. It stays in the store until a fill lands, so a late call is harmless.
async function fillPending($: EngineInterface) {
  const pending = await $.store.get('pending')
  if (!isFresh(pending, await $.clock.now())) return false
  const filled = await $.prompt.fill({ text: pending.text, mode: 'replace' })
  if (!filled.isFilled) return false
  await $.store.delete('pending')
  say($, `${MARK.ok} ${text.filledIn}`)
  return true
}

// Never throws: a failed read or fill counts as "not filled", so a timer or a command never fails on it.
async function fillWithRetry($: EngineInterface) {
  try {
    for (let tries = 0; tries < 10; tries++) {
      if (await fillPending($)) return true
      if (!isFresh(await $.store.get('pending'), await $.clock.now())) return false
      await $.clock.sleep(200)
    }
  } catch {
    // The handoff stays in the store, so a later fill can still land.
  }
  return false
}

async function isPendingLeft($: EngineInterface) {
  try {
    return isFresh(await $.store.get('pending'), await $.clock.now())
  } catch {
    return true
  }
}

const THREADS_CAP = 600

// Haiku splits the session into threads the card can keep or drop and names both sessions; none when it fails or finds nothing to choose between.
async function readSession($: EngineInterface, taken: readonly string[]): Promise<{ threads: Thread[]; names: Names }> {
  const messages = await $.session.messages().catch(() => [])
  if (!Array.isArray(messages) || messages.length === 0) return { threads: [], names: NO_NAMES }
  const reply = await $.model.complete({ model: 'haiku', system: THREADS_SYSTEM, prompt: threadsPrompt(transcriptText(messages, 150_000), taken), schema: THREADS_SCHEMA, maxTokens: THREADS_CAP, timeoutMs: 30000 }).catch(() => null)
  recordSpend($, 'haiku', reply, THREADS_CAP, true)
  return reply?.isAnswered ? { threads: parseThreads(reply.text), names: parseNames(reply.text) } : { threads: [], names: NO_NAMES }
}

const defaultAlso = () => Object.fromEntries(ALSO_KEEP.map(item => [item.id, item.isKept])) as Record<AlsoId, boolean>

// Either choice opens the card; the other one switches its mode and keeps what was picked.
function openCard($: EngineInterface, mode: Mode) {
  if (card) {
    card = { ...card, mode }
    $.ui.invalidate('ui.render')
    return
  }
  const token = (cardToken += 1)
  card = { mode, threads: pickThreads ? null : [], kept: [], also: defaultAlso(), names: null, hops: { old: 0, next: 0 }, useNames: { this: true, next: true }, token }
  $.ui.invalidate('ui.render')
  void (async () => {
    const dir = autoOn ? await ledgerDir($) : ''
    const ledger = dir ? await loadLedger($, dir) : null
    const taken = dir ? await takenTopics($, dir, ledger) : []
    const { threads, names: found } = await readSession($, taken)
    const names = { ...found, topic: ledger?.names.topic || freeTopic(found.topic, taken) }
    // The card shows the topic and hops the rename will use, planned the same way the handoff plans them.
    const id = await $.session.id().catch(() => '')
    const plan = planNames(await titleOf($, id), await appliedTitles($), names, ledger ? placeIn(ledger, id) : 1)
    if (card?.token !== token) return
    card = { ...card, names: { ...names, topic: plan.topic }, hops: { old: plan.oldHop, next: plan.nextHop }, ...(pickThreads ? { threads, kept: threads.map(() => true) } : {}) }
    $.ui.invalidate('ui.render')
  })()
}

function closeCard($: EngineInterface) {
  card = null
  bandTip = null
  cardToken += 1
  $.ui.invalidate('ui.render')
}

function toggleLine($: EngineInterface, id: string) {
  if (!card) return
  const thread = /^wrap-up-thread-(\d+)$/.exec(id)
  if (thread) card = { ...card, kept: card.kept.map((isKept, at) => (at === Number(thread[1]) ? !isKept : isKept)) }
  const also = ALSO_KEEP.find(item => id === `wrap-up-also-${item.id}`)
  if (also) card = { ...card, also: { ...card.also, [also.id]: !card.also[also.id] } }
  const name = NAME_IDS.find(each => id === `wrap-up-name-${each}`)
  if (name) card = { ...card, useNames: { ...card.useNames, [name]: !card.useNames[name] } }
  $.ui.invalidate('ui.render')
}

const keptThreads = (picked: Card) => (picked.threads ?? []).filter((_, at) => picked.kept[at])

const chosenNames = (picked: Card): Names => ({ this: picked.useNames.this ? (picked.names?.this ?? '') : '', next: picked.useNames.next ? (picked.names?.next ?? '') : '', topic: picked.names?.topic ?? '' })

// The card's go: Compact fills /compact with the picks for review, Handoff writes, clears and fills the handoff.
async function finishCard($: EngineInterface) {
  if (!card) return
  const picked = card
  closeCard($)
  if (picked.mode === 'handoff') {
    await startHandoff($, scopeNote(picked.threads ?? [], keptThreads(picked), picked.also), chosenNames(picked))
    return
  }
  const instructions = compactNote(picked.threads ?? [], keptThreads(picked), picked.also, autoOn ? await ledgerFile($) : '')
  const filled = await $.prompt.fill({ text: instructions ? `/compact ${instructions}` : '/compact', mode: 'replace' })
  say($, filled.isFilled ? `${MARK.ok} ${text.compactFilled}` : `${MARK.warn} ${text.compactNotFilled}`)
}

// A schema the API rejects as a bad request would lose the answer, so the call goes again once without it; the prompt still names the shape.
async function completeWithSchema($: EngineInterface, request: ModelCompleteRequest): Promise<ModelCompleteResult> {
  const hasSchema = Boolean(request.schema)
  const result = await $.model.complete(request).catch(error => {
    recordSpend($, request.model, null, request.maxTokens, hasSchema)
    throw error
  })
  recordSpend($, request.model, result, request.maxTokens, hasSchema)
  if (!(hasSchema && !result.isAnswered && result.reason === 'api-error' && result.status === 400)) return result
  const { schema: _dropped, ...plain } = request
  const retry = await $.model.complete(plain)
  recordSpend($, request.model, retry, request.maxTokens)
  return retry
}

// The handoff model is pinned to Sonnet. A blocked model rejects and an unavailable one answers forbidden or not found: either way the session's own model answers instead. Rate limits and server errors are left alone.
async function askHandoffModel($: EngineInterface, request: Omit<ModelCompleteRequest, 'model'>): Promise<ModelCompleteResult> {
  let pinned: ModelCompleteResult | null = null
  let failure: unknown = null
  try {
    pinned = await completeWithSchema($, { ...request, model: 'sonnet' })
  } catch (error) {
    failure = error
  }
  const isUnavailable = !pinned || (!pinned.isAnswered && pinned.reason === 'api-error' && (pinned.status === 403 || pinned.status === 404))
  const own = isUnavailable ? await $.session.model().catch(() => '') : ''
  if (own) return completeWithSchema($, { ...request, model: own })
  if (!pinned) throw failure
  return pinned
}

// A resumed session has nothing to fork until its first turn, so the transcript is summarized directly.
async function summarizeTranscript($: EngineInterface, prompt: string): Promise<ModelForkResult> {
  const messages = await $.session.messages()
  if (!Array.isArray(messages) || messages.length === 0) return { isAnswered: false, reason: 'nothing-to-fork' }
  return askHandoffModel($, {
    system: `You write session handoffs from a transcript. Tool output is left out; tool calls appear in brackets. ${LANGUAGE_RULE}`,
    prompt: `<transcript>\n${transcriptText(messages)}\n</transcript>\n\n${prompt}`,
    maxTokens: 4000,
  })
}

// A refused /rename never stops the handoff; the toast says what to type instead.
async function rename($: EngineInterface, name: string, failed: string) {
  try {
    await $.command.run({ command: 'rename', args: name })
  } catch {
    $.ui.toast(fill(failed, { name }))
  }
}

// A transcript path is kept with the time it was named; an older bare string counts as a path.
const pathOf = (kept: unknown) => {
  const path = typeof kept === 'object' && kept !== null ? (kept as { path?: unknown }).path : kept
  return typeof path === 'string' ? path : ''
}

// The transcript the session's SessionStart named; a session that began before this mod loaded is `<id>.jsonl` in one of the projects folders.
async function transcriptOf($: EngineInterface, session: string) {
  const named = pathOf(await $.store.get(`transcript:${session}`).catch(() => undefined))
  if (named) return named
  const projects = `${await configDir($)}/projects`
  for (const entry of await $.fs.list(projects).catch(() => [])) {
    const path = `${projects}/${entry.name}/${session}.jsonl`
    if (entry.kind === 'dir' && (await $.fs.exists(path).catch(() => false))) return path
  }
  return ''
}

// The session's name now: its latest custom-title row. A whole $.fs.read stops at 4 MiB, so a longer transcript is read from its end in ranged chunks until a title shows.
const TAIL_CHUNKS = 8
async function titleOf($: EngineInterface, session: string) {
  try {
    const path = session ? await transcriptOf($, session) : ''
    if (!path) return ''
    const whole = await $.fs.read(path).then(String).catch(() => null)
    if (whole !== null) return latestTitle(whole, session)
    const stat = await $.fs.stat(path)
    const readChunk = async (from: number, length: number) => bytesOf((await $.fs.read(path, { as: 'bytes', offset: from, length })).base64)
    return (await scanTail(stat.size, TAIL_CHUNKS, readChunk, chunk => latestTitle(chunk, session) || undefined)) ?? ''
  } catch {
    return ''
  }
}

const APPLIED_KEY = 'titles-applied'

// The names this mod set, so a title it did not set reads as the person's own.
async function appliedTitles($: EngineInterface) {
  const kept = await $.store.get(APPLIED_KEY).catch(() => undefined)
  return Array.isArray(kept) ? kept.filter((title): title is string => typeof title === 'string') : []
}

async function keepApplied($: EngineInterface, titles: string[]) {
  if (titles.some(Boolean)) await $.store.set(APPLIED_KEY, remember(await appliedTitles($), titles)).catch(() => {})
}

// What a handoff names the session it leaves and the fresh one, read from the leaving session's own title.
async function planOf($: EngineInterface, names: Names, ledger: Ledger | null): Promise<NamePlan> {
  const id = await $.session.id().catch(() => '')
  const plan = planNames(await titleOf($, id), await appliedTitles($), names, ledger ? placeIn(ledger, id) : 1)
  await keepApplied($, [plan.old, plan.next])
  return plan
}

// Opens the next session in its own window, which joins the chain from the file its token names; false when no window started, so the handoff clears instead.
async function openNext($: EngineInterface, join: Join) {
  const config = await configDir($)
  const dir = join.chain ? await ledgerDir($) : ''
  const ledger = dir ? await loadLedger($, dir, join.chain) : null
  const cwd = ledger?.root || rootCwd || String(await $.session.cwd().catch(() => ''))
  if (!canOpenWindow(newWindow, config) || !cwd) return false
  const token = joinToken(await $.session.id().catch(() => ''), await $.clock.now())
  const path = joinFile(config, token)
  try {
    await $.fs.write(path, JSON.stringify(join))
    const result = await $.process.run(windowArgv(cwd, token), { timeoutMs: 10_000 })
    // wt.exe exits 0 once it hands the command over, whether or not claude starts, so only the new session emptying its join counts.
    if (result.exitCode === 0) {
      $.ui.toast(text.window.waiting)
      for (let waited = 0; waited < JOIN_WAIT_MS; waited += 1000) {
        await $.clock.sleep(1000)
        if (String(await $.fs.read(path).catch(() => '?')) === '') return true
      }
      $.ui.toast(text.window.notJoined)
    }
  } catch {
    // The window did not start; the handoff clears this session instead.
  }
  // Emptied, the join never lets a window that starts late pick up a handoff this session went on to clear.
  await $.fs.write(path, '').catch(() => {})
  return false
}

// A cold claude start in a new tab fits well inside this.
const JOIN_WAIT_MS = 30_000

// Reopens the session a clear in place left, in a new tab to read: its join tells its mod to start handed off, so the two tabs never write the chain at once.
async function openPrevious($: EngineInterface, previous: string, next: string) {
  const config = await configDir($)
  const cwd = rootCwd || String(await $.session.cwd().catch(() => ''))
  const failed = () => $.ui.toast(fill(text.window.previousFailed, { id: previous }))
  if (!canOpenWindow(true, config) || !cwd || !isSessionId(previous)) return failed()
  const token = joinToken(previous, await $.clock.now())
  const path = joinFile(config, token)
  const join: Join = { chain: '', title: '', text: '', submit: false, goal: '', link: NO_LINK, reopen: true, handedTo: next }
  try {
    await $.fs.write(path, JSON.stringify(join))
    const result = await $.process.run(windowArgv(cwd, token, previous), { timeoutMs: 10_000 })
    if (result.exitCode === 0) return $.ui.toast(text.window.previousOpened)
  } catch {
    // Windows Terminal did not start; the toast names the command to run by hand.
  }
  await $.fs.write(path, '').catch(() => {})
  failed()
}

// The session id Open previous gets, empty where no Windows Terminal tab can open, so the card offers no button that cannot work.
const reopenable = async ($: EngineInterface, id: string) => (id && isSessionId(id) && canOpenWindow(true, await configDir($)) ? id : '')

function markHandedOff($: EngineInterface, next: string, reopened = false) {
  handedOff = next
  isReopened = reopened
  isHandedOffShown = true
  isStillWorkingShown = false
  void stopCountdown($, 'manual')
  $.ui.invalidate('ui.render')
}

// Summarize through a hidden fork, run /clear, fill the handoff into the new prompt. Nothing is sent. scope is what the card dropped.
async function startHandoff($: EngineInterface, scope: string, names: Names = NO_NAMES) {
  if (isRunning) return
  if (working) {
    say($, `${MARK.warn} ${text.claudeWorking}`)
    return
  }
  isRunning = true
  try {
    $.ui.invalidate('ui.render')
    say($, text.writing)
    const skill = await $.fs.read(`${$.plugin.root}/skills/session-handoff/SKILL.md`).then(String)
    const base = buildPrompt(skill, maxWords, autoOn ? await ledgerFile($) : '')
    const prompt = scope ? `${base}\n\n${scope}` : base
    let result = await $.model.fork({ prompt })
    recordSpend($, await $.session.model().catch(() => ''), result.isAnswered ? result : null)
    if (!result.isAnswered && result.reason === 'nothing-to-fork') result = await summarizeTranscript($, prompt)
    if (!result.isAnswered) {
      say($, `${MARK.warn} ${FORK_FAILURES[result.reason] ?? result.reason}`)
      return
    }
    const summary = result.text.trim()
    if (!summary) {
      say($, `${MARK.warn} ${FORK_FAILURES['empty-reply']}`)
      return
    }
    if (working) {
      say($, `${MARK.warn} ${text.startedWorking}`)
      return
    }
    const dir = autoOn ? await ledgerDir($) : ''
    const loaded = dir ? await loadLedger($, dir) : null
    const ledger = loaded ? await tidyAtHandoff($, dir, loaded) : null
    const plan = await planOf($, names, ledger)
    // Kept, so the next new chain sees this topic is in use.
    if (ledger && plan.topic && !ledger.names.topic) await saveLedger($, dir, { ...ledger, names: { ...ledger.names, topic: plan.topic } })
    if (plan.old) await rename($, plan.old, text.renameOldFailed)
    if (await openNext($, { chain: dir ? chain : '', title: plan.next, text: summary, submit: false, goal: '', link: plan, reopen: false, handedTo: '' })) {
      markHandedOff($, plan.next)
      say($, `${MARK.ok} ${fill(text.window.opened, { name: plan.next || text.window.next })}`)
      return
    }
    if (working) {
      say($, `${MARK.warn} ${text.startedWorking}`)
      return
    }
    manualAt = await $.clock.now()
    await $.store.set('pending', { text: summary, at: manualAt })
    try {
      await $.command.run({ command: 'clear' })
    } catch {
      // The person can run /clear themselves; session.end then fills the handoff.
      await $.prompt.fill({ text: '/clear', mode: 'replace' })
      say($, `${MARK.warn} ${text.clearFailed}`)
      return
    }
    if (plan.next) await rename($, plan.next, text.renameFailed)
    // A /clear can reach session.end first, which fills the prompt itself: warn only when the handoff is still waiting.
    if (!(await fillWithRetry($)) && (await isPendingLeft($))) say($, `${MARK.warn} ${text.clearedNotFilled}`)
  } catch (error) {
    say($, `${MARK.warn} ${String(error)}`)
  } finally {
    isRunning = false
    $.ui.invalidate('ui.render')
  }
}

// What `/mod-wrap-up <args>` does; the panel's action calls it directly, since $.command.run skips the calling plugin.
async function answer($: EngineInterface, args: string) {
  if (args.trim() === 'settings') {
    await togglePane($)
    return ''
  }
  openCard($, args.trim() === 'compact' ? 'compact' : 'handoff')
  return text.cardOpened
}

// Claude Code's config folder: CLAUDE_CONFIG_DIR when set, else ~/.claude; empty when the home folder is unknown.
async function configDir($: EngineInterface) {
  const set = ((await $.env.get('CLAUDE_CONFIG_DIR')) ?? '').replace(/\\/g, '/').replace(/\/+$/, '')
  if (set) return set
  const home = ((await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '').replace(/\\/g, '/')
  return home ? `${home}/.claude` : ''
}

// One folder for every chain, with no cwd in the path, so a chain keeps one ledger wherever the session's folder moves; empty when the config folder is unknown.
async function ledgerDir($: EngineInterface) {
  try {
    const config = await configDir($)
    if (!config) return ''
    const dir = `${config}/mods-data/mod-wrap-up/chains`
    // A reload mid-session forgets the chain; the ledger that lists this session or the one before a clear still names it.
    if (!chain) {
      const id = await $.session.id()
      chain = (await chainFor($, dir, [id, clearedFrom])) ?? id
    }
    return dir
  } catch {
    return ''
  }
}

async function ledgerFile($: EngineInterface) {
  const dir = await ledgerDir($)
  if (dir) ledgerPath = mdOf(dir)
  return ledgerPath
}

// One file per chain, so sessions never read or write each other's ledger.
const fileOf = (dir: string, of = chain) => `${dir}/${of}.json`

const loadLedger = async ($: EngineInterface, dir: string, of = chain) => readLedger(await $.fs.read(fileOf(dir, of)).then(String).catch(() => ''))

// The markdown twin is what the model reads; the JSON stays the source of truth for merging.
const mdOf = (dir: string, of = chain) => fileOf(dir, of).replace(/\.json$/, '.md')

async function saveLedger($: EngineInterface, dir: string, ledger: Ledger, of = chain) {
  await $.fs.write(fileOf(dir, of), JSON.stringify(ledger, null, 1))
  await $.fs.write(mdOf(dir, of), ledgerMarkdown(ledger))
  if (of === chain) await publishPending($, ledger)
}

// Under $.fs.read's 4 MiB cap, with room for a block whose every character takes three bytes.
const ARCHIVE_BYTES = 3 * 1024 * 1024

const archiveName = (n: number) => `${chain}.archive${n > 1 ? `-${n}` : ''}.md`

// Appends, never overwrites: a file that cannot be read rejects the whole archive, and a full one rolls over to the next number.
async function appendArchive($: EngineInterface, dir: string, block: string) {
  const sizes = new Map((await $.fs.list(dir)).map(entry => [entry.name, entry.size]))
  for (let n = 1; ; n += 1) {
    const size = sizes.get(archiveName(n))
    if (size !== undefined && size + block.length * 3 > ARCHIVE_BYTES) continue
    const path = `${dir}/${archiveName(n)}`
    await $.fs.write(path, `${size === undefined ? '' : String(await $.fs.read(path))}${block}`)
    return
  }
}

// The chain's archive files that exist, oldest first.
async function archivePaths($: EngineInterface, dir: string) {
  const names = new Set((await $.fs.list(dir).catch(() => [])).map(entry => entry.name))
  const found: string[] = []
  for (let n = 1; names.has(archiveName(n)); n += 1) found.push(`${dir}/${archiveName(n)}`)
  return found
}

// Recorded at handoff only, since the path never changes within a session.
async function withTranscript($: EngineInterface, ledger: Ledger) {
  const id = await $.session.id().catch(() => '')
  const path = id ? await transcriptOf($, id).catch(() => '') : ''
  return path && ledger.transcripts[id] !== path ? { ...ledger, transcripts: { ...ledger.transcripts, [id]: path } } : ledger
}

// At a handoff the session's transcript is noted, and the settled items move to the chain's archive.
async function tidyAtHandoff($: EngineInterface, dir: string, loaded: Ledger) {
  const ledger = await withTranscript($, loaded)
  const { live, gone } = archiveLedger(ledger)
  try {
    if (gone) await appendArchive($, dir, archiveMarkdown(gone, await $.clock.now()))
    if (gone || ledger !== loaded) await saveLedger($, dir, gone ? live : ledger)
    return gone ? live : ledger
  } catch {
    // The live ledger stays whole when its archive cannot be written.
    return ledger
  }
}

// The paths the chain's open tasks and decisions in force name, for mod-blast-radius to read; a bare folder-like path counts only when it exists.
const MAYBE_CAP = 300

async function publishPending($: EngineInterface, ledger: Ledger | null) {
  try {
    const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? ''
    const { sure, maybe } = pendingCandidates(ledger, home)
    const found = [...sure]
    for (const path of maybe.slice(0, MAYBE_CAP)) {
      if (await $.fs.stat(path).then(() => true, () => false)) found.push(path)
    }
    await $.state.set({ plugin: 'mod-wrap-up', key: 'pending' }, found.slice(0, MAX_PENDING))
  } catch {
    // Without the list the other mod sees no state and keeps its own checks.
  }
}

const withSession = (ledger: Ledger, id: string) => ({ ...ledger, sessions: ledger.sessions.includes(id) ? ledger.sessions : [...ledger.sessions, id] })

// A session's 1-based place in its chain, the hop its name gets when its title carries none.
const placeIn = (ledger: Ledger, id: string) => ledger.sessions.indexOf(id) + 1 || ledger.sessions.length || 1

// The chain's gates runs with open boxes, under <GATES_HOME or ~/.claude/gates>/<repo>/<session>; `skip` is a session that already owns its run.
async function unfinishedRuns($: EngineInterface, ledger: Ledger, skip = ''): Promise<GatesRun[]> {
  try {
    const home = ((await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '').replace(/\\/g, '/')
    const base = ((await $.env.get('GATES_HOME')) ?? `${home}/.claude/gates`).replace(/\\/g, '/')
    const repos = (await $.fs.list(base).catch(() => [])).filter(entry => entry.kind === 'dir')
    const runs: GatesRun[] = []
    for (const repo of repos) {
      for (const session of ledger.sessions.filter(id => id && id !== skip)) {
        const dir = `${base}/${repo.name}/${session}`
        const leaves = (await $.fs.list(`${dir}/gates`).catch(() => [])).filter(entry => entry.kind === 'file' && entry.name.toLowerCase().endsWith('.md'))
        const files = [`${dir}/GATES.md`, ...leaves.map(entry => `${dir}/gates/${entry.name}`)]
        const counts = await Promise.all(files.map(file => $.fs.read(file).then(body => countGates(String(body)), () => ({ open: 0, total: 0 }))))
        const open = counts.reduce((sum, count) => sum + count.open, 0)
        if (open === 0) continue
        const top = await $.fs.stat(`${dir}/GATES.md`).then(stat => stat.mtimeMs, () => 0)
        const mtime = Math.max(top, ...leaves.map(entry => entry.mtimeMs))
        runs.push({ session, dir, open, total: counts.reduce((sum, count) => sum + count.total, 0), mtime })
      }
    }
    return runs
  } catch {
    return []
  }
}

// A resumed session's chain is the ledger that already lists it.
async function chainOf($: EngineInterface, dir: string, id: string) {
  const entries = await $.fs.list(dir).catch(() => [])
  for (const entry of entries) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue
    const of = entry.name.slice(0, -'.json'.length)
    if ((await loadLedger($, dir, of))?.sessions.includes(id)) return of
  }
  return undefined
}

// The topics other chains hold; none once this chain has its own, which it keeps.
async function takenTopics($: EngineInterface, dir: string, ledger: Ledger | null) {
  if (ledger?.names.topic) return []
  const others = (await $.fs.list(dir).catch(() => [])).filter(entry => entry.kind === 'file' && entry.name.endsWith('.json') && entry.name !== `${chain}.json`)
  const ledgers = await Promise.all(others.map(entry => loadLedger($, dir, entry.name.slice(0, -'.json'.length))))
  return [...new Set(ledgers.map(other => other?.names.topic ?? '').filter(Boolean))]
}

// Every per-folder ledger an older version left under `<slug>/ledgers/`; read only, never edited.
async function oldFragments($: EngineInterface, dir: string) {
  const root = dir.replace(/\/chains$/, '')
  const found: Fragment[] = []
  for (const folder of await $.fs.list(root).catch(() => [])) {
    if (folder.kind !== 'dir' || folder.name === 'chains') continue
    for (const entry of await $.fs.list(`${root}/${folder.name}/ledgers`).catch(() => [])) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue
      const ledger = readLedger(await $.fs.read(`${root}/${folder.name}/ledgers/${entry.name}`).then(String).catch(() => ''))
      if (ledger) found.push({ chain: entry.name.slice(0, -'.json'.length), ledger })
    }
  }
  return found
}

// The chain of any of these sessions: the ledger in chains/ that lists one, else the old per-folder fragments merged into a new chains/ file.
async function chainFor($: EngineInterface, dir: string, ids: string[]) {
  for (const id of ids.filter(Boolean)) {
    const of = await chainOf($, dir, id)
    if (of) return of
  }
  const gathered = gatherFragments(await oldFragments($, dir), ids)
  if (!gathered) return undefined
  // A chains/ file of that name that does not list the session is merged in, never overwritten.
  const existing = await loadLedger($, dir, gathered.chain)
  const merged = mergeFragments(existing ? [existing, ...gathered.fragments] : gathered.fragments)
  await saveLedger($, dir, merged, gathered.chain)
  return gathered.chain
}

// A startup starts its own chain; a resume (the transcript has messages) picks its chain back up, and so does a reload, whose transcript can read empty.
async function openLedger($: EngineInterface) {
  const dir = await ledgerDir($)
  if (!dir) return
  const id = await $.session.id()
  const messages = await $.session.messages().catch(() => [])
  const isResume = Array.isArray(messages) && messages.length > 0
  chain = (await chainOf($, dir, id)) ?? (isResume ? await chainFor($, dir, [id]) : undefined) ?? id
  const existing = await loadLedger($, dir)
  if (existing) await publishPending($, existing)
  else await saveLedger($, dir, emptyLedger(await $.clock.now(), id, rootCwd))
  await ledgerFile($)
}

// A window a handoff opened carries its token: its first start joins the chain, takes its name and carries the handoff. A later reload finds the file emptied and starts as usual.
async function startOrJoin($: EngineInterface, token: string) {
  const path = token ? joinFile(await configDir($), token) : ''
  const join = path ? readJoin(String(await $.fs.read(path).catch(() => ''))) : null
  if (!join) {
    if (autoOn) await openLedger($)
    return
  }
  await $.fs.write(path, '').catch(() => {})
  if (join.reopen) {
    markHandedOff($, join.handedTo, true)
    return
  }
  if (autoOn && join.chain) {
    chain = join.chain
    const dir = await ledgerDir($)
    const ledger = dir ? await loadLedger($, dir) : null
    if (dir && ledger) await saveLedger($, dir, withSession(ledger, await $.session.id()))
  }
  if (autoOn) await openLedger($)
  if (join.title) {
    await keepApplied($, [join.title])
    await rename($, join.title, text.renameFailed)
  }
  showChoice($, 'carried', join.goal, join.link)
  if (join.submit) {
    await $.prompt.submit({ text: join.text })
    return
  }
  await $.store.set('pending', { text: join.text, at: await $.clock.now() })
  if (!(await fillWithRetry($))) $.ui.toast(text.clearedNotFilled)
}

let isReplaying = false

// A compaction finished: the next update reads only what follows the summary, a run still going is stale, and the next prompt carries the handoff.
async function compactionDone($: EngineInterface) {
  if (!autoOn) return
  const messages = await $.session.messages().catch(() => [])
  cursor = Array.isArray(messages) ? messages.length : 0
  epoch += 1
  runId += 1
  inject = true
  isMarkTold = false
}

// The SessionStart record names the transcript, which the store keeps per session; source "compact" marks a finished compaction.
async function sessionStarted($: EngineInterface, record: BridgeRecord) {
  const session = String(record.session_id ?? '')
  const path = String(record.transcript_path ?? '')
  if (session && path) await $.store.set(`transcript:${session}`, { path, at: await $.clock.now() }).catch(() => {})
  if (record.source === 'compact' && !isReplaying) await compactionDone($)
  if (record.source === 'resume' && session && autoOn) await rejoinChain($, session)
  // session.start never fires on /clear, and the fresh session must still list the tool.
  if (record.source === 'clear' && !isReplaying && autoOn) await registerHandoffNow($).catch(() => undefined)
}

// `claude --resume` starts under a fresh id and switches to the resumed one after openLedger already ran, so the resumed id picks the chain again.
async function rejoinChain($: EngineInterface, session: string) {
  const dir = await ledgerDir($)
  if (!dir) return
  const found = (await chainOf($, dir, session)) ?? (await chainFor($, dir, [session]))
  if (found && found !== chain) {
    chain = found
    await ledgerFile($)
  }
}

const COUNTDOWN_S = 5

// Between turns past the mark, or past the seam at a break, a countdown card above the prompt; its end hands off. Cancel, a draft or a new turn stops it.
async function startCountdown($: EngineInterface) {
  const from = ending
  // A new turn already stopped this one, or an earlier turn end's update came back first and started it.
  if (!from || countdown) return false
  if (isRunning) {
    await stopCountdown($, 'manual')
    return false
  }
  const { context } = await $.session.usage()
  const usage = context ?? {}
  const atMark = compactOn && shouldCompact(usage, marks)
  const atBreak = !atMark && pastSeam(usage, seam) && ((from.asked !== null && !from.isAborted) || (compactOn && (await isGoingIdle($, from.at))))
  const held = !(atMark || atBreak) ? 'not-due' : (await hasDraft($)) ? 'draft' : null
  if (ending !== from || countdown) return false
  if (held) {
    await stopCountdown($, held)
    return false
  }
  const token = (countToken += 1)
  countdown = { token, left: COUNTDOWN_S, tokens: usage.tokens ?? 0, percent: Math.round(usage.percent ?? 0), isSeam: !atMark }
  $.ui.invalidate('ui.render')
  tickCountdown($, token)
  return true
}

async function setEnding($: EngineInterface, to: TurnEnd | null) {
  ending = to
  await $.state.set({ plugin: 'mod-wrap-up', key: 'ending' }, to).catch(() => undefined)
}

// Ends the wait a turn end began, with the card up or before it, while the turn's own ledger update runs.
async function stopCountdown($: EngineInterface, reason: StopReason) {
  const from = ending
  if (!from) return
  const card = countdown
  const saving = setEnding($, null)
  countdown = null
  countToken += 1
  $.ui.invalidate('ui.render')
  const usage: { tokens?: number; percent?: number } = card ?? (await $.session.usage().catch(() => null))?.context ?? {}
  const isAtMark = card ? !card.isSeam : compactOn && shouldCompact(usage, marks)
  tellAfterStop(reason, isAtMark, from.asked !== null)
  await saving
  if (reason !== 'handoff' && (card || isAtMark || from.asked)) await logCountdown($, from, reason, { tokens: usage.tokens ?? 0, ...(card ? { left: card.left } : {}) })
}

// Past the mark a new turn hears the wrap-up line again; the cancelled note says not to call handoff_now, so the two never go together.
function tellAfterStop(reason: StopReason, isAtMark: boolean, asked: boolean) {
  if (isAtMark && reason === 'new-turn') isMarkTold = false
  else if (asked && reason !== 'handoff') isCancelled = true
  if (isAtMark && reason === 'cancel') isMarkTold = true
}

// How a countdown ended, for a handoff that never came; a line with no `left` ended before its card drew.
async function logCountdown($: EngineInterface, from: TurnEnd, outcome: StopReason | 'reload' | 'clear-refused' | 'cleared' | 'new-window', counts: { tokens: number; left?: number }) {
  const dir = await ledgerDir($)
  if (dir) await logCall($, dir, chain, { at: await $.clock.now().catch(() => Date.now()), session: from.session, kind: 'countdown', outcome, added: counts })
}

// A reload drops the timer of a countdown, and the ledger update before it, but $.state still names the turn end they were for.
async function resumeCountdown($: EngineInterface) {
  const { value: kept } = await $.state.get({ plugin: 'mod-wrap-up', key: 'ending' })
  if (!kept || ending) return
  if (!autoOn) return setEnding($, null)
  ending = kept
  if (working) return stopCountdown($, 'new-turn')
  if (await startCountdown($)) await logCountdown($, kept, 'reload', { tokens: countdown?.tokens ?? 0 })
}

// Work left running past the turn's end means the session goes quiet while it waits, and the prompt cache cools meanwhile.
async function isGoingIdle($: EngineInterface, turnEndMs: number) {
  const folder = await folderOf($, 'mod-wrap-up').catch(() => '')
  const session = String(await $.session.id().catch(() => ''))
  if (!folder || !session) return false
  const raw = String(await $.fs.read(stopFile(folder, session)).catch(() => ''))
  return isFromTurn(raw, turnEndMs) && hasInflight(readInflight(raw, await $.clock.now()))
}

// The tool sees only what this turn has done; the countdown at its end decides, so a refusal here is only the cheap cases.
async function handoffNowAnswer($: EngineInterface, agentId: unknown, note: unknown) {
  if (agentId) return text.handoffNow.subagent
  // A tool registered before the setting went off stays listed until a restart.
  if (!autoOn) return text.handoffNow.off
  if (handedOff !== null) return fill(text.handoffNow.handedOff, { name: handedOff })
  const { context } = await $.session.usage()
  const tokens = context?.tokens ?? 0
  if (!pastSeam({ tokens }, seam)) return fill(text.handoffNow.belowSeam, { tokens: `${Math.round(tokens / 1000)}K`, seam: `${Math.round(seam / 1000)}K` })
  requested = { note: typeof note === 'string' ? note.trim() : '' }
  return text.handoffNow.queued
}

// The countdown runs only between turns, so a long turn past the mark is told to end; once, since every repeat would cost the tokens it saves.
async function markLine($: EngineInterface) {
  const isQuiet = () => isMarkTold || !autoOn || !compactOn || handedOff !== null || requested !== null
  if (isQuiet()) return ''
  const { context } = await $.session.usage()
  // Calls that finish together all get here, and only the first may tell.
  if (isQuiet() || !shouldCompact(context ?? {}, marks)) return ''
  isMarkTold = true
  return fill(text.auto.midTurn, { tokens: `${Math.round((context?.tokens ?? 0) / 1000)}K`, percent: Math.round(context?.percent ?? 0) })
}

async function registerHandoffNow($: EngineInterface) {
  await $.tool.register({
    name: HANDOFF_NOW,
    description: fill(text.handoffNow.description, { seam: `${Math.round(seam / 1000)}K` }),
    inputSchema: { type: 'object', properties: { continue_with: { type: 'string', description: text.handoffNow.note } } },
  })
}

// A /clear may still be settling when the countdown ends, so a refusal is tried again for a few seconds unless the person starts typing or a turn starts.
async function clearWithRetry($: EngineInterface) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (attempt > 0) await $.clock.sleep(500)
    if (working || (await hasDraft($))) return false
    try {
      await $.command.run({ command: 'clear' })
      return true
    } catch {
      // Tried again below.
    }
  }
  return false
}

const hasDraft = async ($: EngineInterface) => ((await $.prompt.read().catch(() => ({ text: '' }))).text ?? '').trim() !== ''

function tickCountdown($: EngineInterface, token: number) {
  $.clock.after(1000, async () => {
    if (countdown?.token !== token) return
    if (await hasDraft($)) {
      if (countdown?.token === token) await stopCountdown($, 'draft')
      return
    }
    if (countdown?.token !== token) return
    countdown = { ...countdown, left: countdown.left - 1 }
    $.ui.invalidate('ui.render')
    if (countdown.left > 0) tickCountdown($, token)
    else await handOffAtMark($, token)
  })
}

// What the Stop command hook last wrote for this session: background tasks and scheduled wake-ups that will start a turn later.
async function inflightNow($: EngineInterface): Promise<Inflight> {
  const folder = await folderOf($, 'mod-wrap-up').catch(() => '')
  const session = String(await $.session.id().catch(() => ''))
  if (!folder || !session) return NO_WORK
  const raw = String(await $.fs.read(stopFile(folder, session)).catch(() => ''))
  return readInflight(raw, await $.clock.now())
}

// The countdown ran out: bring the ledger up to date, clear keeping the chain, then send the handoff.
async function handOffAtMark($: EngineInterface, token: number) {
  const from = ending
  const shown = countdown
  if (!from || !shown) return
  const isLive = () => countdown?.token === token
  const note = from.asked?.note ?? ''
  let isHandingOff = false
  let isCleared = false
  // Past the handoff's own stop, what still holds it back tells Claude and logs from here.
  const holdBack = async (outcome: 'new-turn' | 'draft' | 'clear-refused' | 'error') => {
    tellAfterStop(outcome === 'clear-refused' ? 'error' : outcome, !shown.isSeam, from.asked !== null)
    await logCountdown($, from, outcome, { tokens: shown.tokens, left: 0 })
  }
  const interrupted = async () => (working ? 'new-turn' : (await hasDraft($)) ? 'draft' : null)
  try {
    // A new run supersedes one still in flight from an earlier turn end, so the outcome acted on covers every turn up to now.
    let outcome = await runAuto($)
    if (!isSettled(outcome) && isLive()) outcome = await runAuto($)
    if (!isLive()) return
    let unextracted = ''
    if (isSettled(outcome)) failedMarks = 0
    else if ((failedMarks += 1) < MAX_FAILED_MARKS) {
      $.ui.toast(text.auto.updateFailed)
      await stopCountdown($, 'update-failed')
      return
    } else {
      // Holding the clear forever would fill the window, so the next session is told where the missing turns are.
      const session = String(await $.session.id().catch(() => ''))
      unextracted = fill(text.auto.unextracted, { path: (await transcriptOf($, session).catch(() => '')) || session })
    }
    const early = await interrupted()
    if (early) {
      await stopCountdown($, early)
      return
    }
    // Background tasks and wake-ups belong to this process and outlive a /clear, so with any running the handoff clears here and never opens a new tab.
    const work = await inflightNow($)
    const keepsWork = hasInflight(work)
    const dir = await ledgerDir($)
    const loaded = dir ? await loadLedger($, dir) : null
    if (!dir || !loaded?.handoff) {
      $.ui.toast(text.auto.noHandoff)
      await stopCountdown($, 'no-handoff')
      return
    }
    const ledger = await tidyAtHandoff($, dir, loaded)
    // Read before the clear, so this session's own run counts: the session after the clear has a new id.
    const restored = restoreContext(ledger, mdOf(dir), undefined, await unfinishedRuns($, ledger), await $.clock.now(), await archivePaths($, dir))
    const carried = [note ? fill(text.auto.nextStep, { note }) : '', restored, keepsWork ? fill(text.auto.inflight, { list: inflightLines(work) }) : '', unextracted].filter(Boolean).join('\n\n')
    // The automatic handoff always sends; only the manual one fills the prompt for review.
    const isOpen = ledger.tasks.some(task => task.status === 'open')
    const lead = isOpen ? text.auto.continue : keepsWork ? text.auto.awaitWork : ''
    // A turn that started while the ledger was read stopped the countdown and logged it.
    if (!isLive()) return
    isHandingOff = true
    await stopCountdown($, 'handoff')
    const plan = await planOf($, ledger.names, ledger)
    if (plan.old) await rename($, plan.old, text.renameOldFailed)
    const previous = String(await $.session.id().catch(() => ''))
    if (!keepsWork && (await openNext($, { chain, title: plan.next, text: isOpen ? `${text.window.continue}\n\n${carried}` : carried, submit: true, goal: ledger.goal, link: plan, reopen: false, handedTo: '' }))) {
      markHandedOff($, plan.next)
      await logCountdown($, from, 'new-window', { tokens: shown.tokens, left: 0 })
      return
    }
    // A wait for a window that never joined can outlast a draft or a new turn, which a clear must not wipe.
    const late = await interrupted()
    if (late) {
      await holdBack(late)
      return
    }
    carriedAt = await $.clock.now()
    if (!(await clearWithRetry($))) {
      carriedAt = null
      $.ui.toast(text.auto.clearFailed)
      await holdBack((await interrupted()) ?? 'clear-refused')
      return
    }
    isCleared = true
    await logCountdown($, from, 'cleared', { tokens: shown.tokens, left: 0 })
    if (plan.next) await rename($, plan.next, text.renameFailed)
    await saveLedger($, dir, withSession(ledger, await $.session.id()))
    showChoice($, 'carried', ledger.goal, plan, await reopenable($, previous))
    await $.prompt.submit({ text: lead ? `${lead}\n\n${carried}` : carried })
  } catch {
    if (!isHandingOff) await stopCountdown($, 'error')
    else if (!isCleared) await holdBack('error')
  }
}

type AutoFailure = 'no-dir' | 'no-reply' | 'unparsable' | 'superseded-run' | 'threw'
type AutoOutcome = { status: 'saved'; delta: Delta } | { status: 'nothing' } | { status: 'failed'; reason: AutoFailure }

const NOTHING: AutoOutcome = { status: 'nothing' }
const failed = (reason: AutoFailure): AutoOutcome => ({ status: 'failed', reason })
const isSettled = (outcome: AutoOutcome) => outcome.status !== 'failed'
const addedOf = (delta?: Delta) => ({ decisions: delta?.decisions.length ?? 0, superseded: delta?.superseded.length ?? 0, done: delta?.done.length ?? 0, opened: delta?.opened.length ?? 0, problems: delta?.problems?.length ?? 0, ideas: delta?.ideas?.length ?? 0, picks: delta?.picks?.length ?? 0 })

// Every outcome leaves one log line; the chain and session are read before the call, since a clear during it moves both.
async function runAuto($: EngineInterface): Promise<AutoOutcome> {
  // A tab that handed off leaves the log to the new one too, so the two never trim it at once.
  if (!autoOn || handedOff !== null) return NOTHING
  const of = chain
  const session = String(await $.session.id().catch(() => ''))
  const outcome = await updateLedger($).catch(() => failed('threw'))
  const dir = await ledgerDir($)
  if (dir) await logCall($, dir, of || chain, { at: await $.clock.now().catch(() => Date.now()), session, kind: 'auto', outcome: outcome.status === 'failed' ? `failed:${outcome.reason}` : outcome.status, added: addedOf(outcome.status === 'saved' ? outcome.delta : undefined) })
  return outcome
}

// Each answered question as one decision line; a refused, errored or dismissed call yields none.
function answeredLines(out: unknown) {
  const call = out as { deny?: unknown; isError?: unknown; result?: { answers?: unknown } } | null
  if (!call || call.deny !== undefined || call.isError) return []
  const answers = call.result?.answers
  if (!answers || typeof answers !== 'object') return []
  return Object.entries(answers)
    .filter((entry): entry is [string, string | number] => (typeof entry[1] === 'string' && entry[1].trim() !== '') || typeof entry[1] === 'number')
    .map(([question, answer]) => fill(text.auto.answered, { question: question.trim(), answer: String(answer).trim() }))
}

// An answer reaches the ledger when given, not at the next update, so a clear before that update cannot lose it.
async function recordAnswers($: EngineInterface, out: unknown) {
  const dir = await ledgerDir($)
  const of = chain
  if (!dir || !of) return
  const session = String(await $.session.id().catch(() => ''))
  let outcome = 'saved'
  let delta: Delta | undefined
  try {
    const decisions = answeredLines(out)
    if (!decisions.length) return
    delta = { decisions, superseded: [], done: [], opened: [] }
    const now = await $.clock.now()
    const ledger = (await loadLedger($, dir, of)) ?? emptyLedger(now, session, rootCwd)
    await saveLedger($, dir, mergeDelta(ledger, delta, now), of)
  } catch {
    outcome = 'failed:threw'
  }
  await logCall($, dir, of, { at: await $.clock.now().catch(() => Date.now()), session, kind: 'answer', outcome, added: addedOf(delta) })
}

// A session that handed off to a new tab leaves the ledger to it, so the two never write the chain at once.
async function updateLedger($: EngineInterface): Promise<AutoOutcome> {
  if (!autoOn || handedOff !== null) return NOTHING
  if (isRunning) return failed('superseded-run')
  const mine = (runId += 1)
  const mineEpoch = epoch
  const isMine = () => mine === runId && mineEpoch === epoch
  const dir = await ledgerDir($)
  if (!dir) return failed('no-dir')
  const ledger = (await loadLedger($, dir)) ?? emptyLedger(await $.clock.now(), await $.session.id(), rootCwd)
  const messages = await $.session.messages()
  const turns = Array.isArray(messages) && cursor > 0 && cursor <= messages.length ? messages.slice(cursor) : messages
  if (!Array.isArray(turns) || turns.length === 0) return NOTHING
  const skill = await $.fs.read(`${$.plugin.root}/skills/session-handoff/SKILL.md`).then(String)
  const taken = await takenTopics($, dir, ledger)
  const reply = await askHandoffModel($, { effort: 'low', system: AUTO_SYSTEM, prompt: autoPrompt(skill, maxWords, ledger, transcriptText(turns, 150_000), taken), schema: AUTO_SCHEMA, maxTokens: 8000, timeoutMs: 180_000 }).catch(() => null)
  if (!isMine()) return failed('superseded-run')
  if (!reply?.isAnswered) return failed('no-reply')
  const update = parseUpdate(reply.text)
  if (!update) return failed('unparsable')
  const now = await $.clock.now()
  // The call can take minutes, so the merge goes onto what is on disk now, not the copy read before it.
  const fresh = (await loadLedger($, dir)) ?? ledger
  if (!isMine()) return failed('superseded-run')
  // A reply with no usable names keeps the last good pair rather than wiping it, and the chain keeps the first topic it was given.
  const names = { ...(update.names.this || update.names.next ? update.names : fresh.names), topic: fresh.names.topic || freeTopic(update.names.topic, taken) }
  const handoff = update.handoff ? { handoff: capWords(update.handoff, maxWords), handoffAt: now } : { handoff: fresh.handoff, handoffAt: fresh.handoffAt }
  await saveLedger($, dir, { ...mergeDelta(fresh, update.delta, now), ...handoff, names })
  cursor = messages.length
  return { status: 'saved', delta: update.delta }
}

async function restoreFrom($: EngineInterface) {
  const dir = await ledgerDir($)
  const ledger = dir ? await loadLedger($, dir) : null
  return ledger?.handoff ? restoreContext(ledger, mdOf(dir), undefined, await unfinishedRuns($, ledger, await $.session.id()), await $.clock.now(), await archivePaths($, dir)) : ''
}

function showChoice($: EngineInterface, carry: Carry, goal: string, link: Link = NO_LINK, previous = '') {
  const token = (choiceToken += 1)
  choice = { carry, goal, token, link, isFull: false, previous }
  $.clock.after(120_000, () => {
    if (choice?.token !== token) return
    choice = null
    $.ui.invalidate('ui.render')
  })
  $.ui.invalidate('ui.render')
}

// The first prompt after a clear: related work keeps the ledger and carries the handoff, unrelated work archives it and starts a new one.
async function decideAfterClear($: EngineInterface, prompt: string) {
  const dir = await ledgerDir($)
  const ledger = dir ? await loadLedger($, dir) : null
  if (!dir || !ledger || !(ledger.handoff || ledger.goal)) return ''
  const reply = await askHandoffModel($, { effort: 'low', system: RELATED_SYSTEM, prompt: relatedPrompt(ledger.goal, ledger.handoff, prompt), schema: RELATED_SCHEMA, maxTokens: 100, timeoutMs: 20_000 }).catch(() => null)
  const id = await $.session.id()
  // Only a clear "related" carries the old handoff; an unsure answer starts fresh.
  if (reply?.isAnswered && parseRelated(reply.text)) {
    await saveLedger($, dir, withSession(ledger, id))
    // Only the fresh session can take a name, and a /rename run inside this prompt.submit is refused, so it waits.
    const plan = lateNext(await titleOf($, clearedFrom), await appliedTitles($), ledger.names, placeIn(ledger, clearedFrom))
    await keepApplied($, [plan.next])
    if (plan.next) $.clock.after(0, () => void rename($, plan.next, text.renameFailed))
    showChoice($, 'carried', ledger.goal, plan, await reopenable($, clearedFrom))
    return ledger.handoff ? restoreContext(ledger, mdOf(dir), undefined, await unfinishedRuns($, ledger, id), await $.clock.now(), await archivePaths($, dir)) : ''
  }
  held = chain
  chain = id
  await saveLedger($, dir, emptyLedger(await $.clock.now(), id, rootCwd))
  showChoice($, 'fresh', ledger.goal)
  return ''
}

// What a prompt carries beside its text: the post-clear decision once, or the handoff once after a compaction.
async function promptContext($: EngineInterface, prompt: string) {
  if (awaitFirst) {
    // A slash command is not the work the person is starting.
    if (prompt.trimStart().startsWith('/')) return ''
    awaitFirst = false
    return decideAfterClear($, prompt)
  }
  if (!inject) return ''
  inject = false
  return restoreFrom($)
}

// Ledger and archive lines that share words with a person's message, so a past decision reaches the reply without a search.
async function recallContext($: EngineInterface, prompt: string) {
  if (prompt.trimStart().startsWith('/')) return ''
  const dir = await ledgerDir($)
  const ledger = dir ? await loadLedger($, dir) : null
  if (!ledger) return ''
  const archived: string[] = []
  for (const path of await archivePaths($, dir)) {
    const body = String(await $.fs.read(path).catch(() => ''))
    archived.push(...body.split('\n').filter(line => line.startsWith('- ')).map(line => line.slice(2)))
  }
  const live = new Set(ledgerLines(ledger))
  const hits = recallLines(prompt, [...new Set([...live, ...archived])].filter(line => !recalled.has(line)))
  hits.forEach(line => recalled.add(line))
  // The mark goes on after matching, so its own words never score.
  const shown = hits.map(line => (live.has(line) ? line : `${text.auto.archivedLine}${line}`))
  return shown.length ? `${text.auto.recall}\n${shown.map(line => `- ${line}`).join('\n')}` : ''
}

// The card's switch: leave the carried chain for one of this session's own, or go back to the chain left behind. Neither file is touched beyond who it lists.
async function flipChoice($: EngineInterface) {
  if (!choice) return
  const dir = await ledgerDir($)
  if (!dir) return
  const id = await $.session.id()
  const carry = flip(choice.carry)
  if (carry === 'fresh') {
    const left = await loadLedger($, dir)
    if (left) await saveLedger($, dir, { ...left, sessions: left.sessions.filter(item => item !== id) })
    held = chain
    chain = id
    if (!(await loadLedger($, dir))) await saveLedger($, dir, emptyLedger(await $.clock.now(), id, rootCwd))
    cursor = 0
  } else {
    if (!held) return
    const back = await loadLedger($, dir, held)
    if (!back) return
    ;[chain, held] = [held, chain]
    await saveLedger($, dir, withSession(back, id))
    inject = true
  }
  runId += 1
  epoch += 1
  showChoice($, carry, choice.goal, choice.link, choice.previous)
}

type Elements = { Box: (props: any) => RenderElement; Client: (props: any) => RenderElement; Text: (props: any) => RenderElement }

const bare = (glyph: string) => glyph.replace(/[[\]\s]/g, '')

// The pill cut to its icon opens its choices here: one pill of the three side by side, then a × pill, right-aligned over the row.
function menuCard({ Box, Client, Text }: Elements, options: { id: string; label: string; tip: Tip }[], isIdle: boolean) {
  const bg = THEME.surface3
  const entry = (id: string, label: string, isOpen: boolean, tip: Tip) =>
    <Client key={id} module="./entry.tsx" height={1} props={{ id, label, isOpen, bg, nerd: look.nerd, still, idle: THEME.muted, tip } satisfies EntryProps} />
  const entries = options.flatMap((option, at) => [
    ...(at === 0 ? [] : [<Client key={`wrap-up-menu-rail-${at}`} module="./entry.tsx" height={1} props={{ id: `wrap-up-menu-rail-${at}`, label: '', isOpen: false, bg, rail: true } satisfies EntryProps} />]),
    entry(option.id, option.label, isIdle, option.tip),
  ])
  const close = bare(look.glyph.close)
  return (
    <Box key="wrap-up-menu-row" flexDirection="row" justifyContent="flex-end">
      <Box key="wrap-up-menu" flexDirection="row" columnGap={1} paddingX={1} borderStyle="round" borderColor={THEME.border} backgroundColor={cardFill()}>
        {pill({ Box, Text }, look.nerd, bg, entries, 'wrap-up-menu-group', cardFill())}
        {pill({ Box, Text }, look.nerd, bg, entry('wrap-up-menu-close', close, false, { glyph: close, label: text.menu.close, text: text.menu.tipClose }), 'wrap-up-menu-close-pill', cardFill())}
      </Box>
    </Box>
  )
}

function cardBox({ Box, Client, Text }: Elements, picked: Card) {
  const widest = (labels: string[]) => Math.max(0, ...labels.map(label => [...label].length))
  const line = (id: string, label: string, isKept: boolean, tip: string, width = 0) => {
    const bg = isKept ? THEME.surface3 : THEME.surface2
    const mark = isKept ? MARK.stopOpen : MARK.stop
    return pill({ Box, Text }, look.nerd, bg, <Client key={id} module="./entry.tsx" height={1} props={{ id, label: label.padEnd(width), isOpen: isKept, bg, nerd: look.nerd, still, idle: THEME.muted, subLead: mark, subLeadColor: isKept ? THEME.accent : THEME.muted, tip: { glyph: mark, label, text: tip } } satisfies EntryProps} />, `${id}-pill`, cardFill())
  }
  const action = (id: string, label: string, lead: Pick<EntryProps, 'subLead'>, tip: string) => (
    pill({ Box, Text }, look.nerd, THEME.surface3, <Client key={id} module="./entry.tsx" height={1} props={{ id, label, isOpen: true, bg: THEME.surface3, nerd: look.nerd, still, tip: { glyph: lead.subLead ?? bare(look.glyph.close), label, text: tip }, ...lead } satisfies EntryProps} />, `${id}-pill`, cardFill())
  )
  // A group inside the card: its name in dim caps over its lines, as in the web's section headers.
  const block = (key: string, title: string, body: unknown) => (
    <Box key={key} flexDirection="column" marginTop={1}>
      <Box key={`${key}-head-pad`} paddingLeft={1}>
        <Text key={`${key}-head`} color={style.colors.pills.readout}>{title.toUpperCase()}</Text>
      </Box>
      {body}
    </Box>
  )
  const threads = picked.threads === null
    ? <Client key="wrap-up-reading" module="./entry.tsx" height={1} props={{ id: 'wrap-up-reading', label: text.card.reading, isOpen: false, bg: cardFill(), isBusy: true, spinner: true, still } satisfies EntryProps} />
    : picked.threads.length === 0
      ? <Text key="wrap-up-none" color={THEME.muted}>{text.card.noThreads}</Text>
      : picked.threads.map((thread, at, all) => (
          <Box key={`wrap-up-thread-row-${at}`} flexDirection="row">
            <Box key={`wrap-up-thread-pad-${at}`} flexShrink={0}>{line(`wrap-up-thread-${at}`, thread.label, picked.kept[at] === true, text.tips.thread, widest(all.map(each => each.label)))}</Box>
            {sepText({ Text }, `${MARK.sep} ${thread.detail}`, THEME.muted, `wrap-up-thread-detail-${at}`, { wrap: "truncate-end" })}
          </Box>
        ))
  const hopPill = (key: string, hop: number) => pill({ Box, Text }, look.nerd, THEME.surface3, <Text key={`${key}-text`} color={THEME.secondary}>{look.nerd ? `#${hop}` : ` #${hop} `}</Text>, key, cardFill())
  const shownNames = picked.names
  const names = shownNames === null
    ? <Client key="wrap-up-names-reading" module="./entry.tsx" height={1} props={{ id: 'wrap-up-names-reading', label: text.card.reading, isOpen: false, bg: cardFill(), isBusy: true, spinner: true, still } satisfies EntryProps} />
    : !shownNames.this && !shownNames.next
      ? <Text key="wrap-up-names-none" color={THEME.muted}>{text.card.noNames}</Text>
      : [
          ...(shownNames.topic ? [
            <Box key="wrap-up-name-row-topic" flexDirection="row" paddingLeft={1}>
              <Text key="wrap-up-name-topic" color={THEME.accent} bold>{`${shownNames.topic} `}</Text>
              {picked.hops.old > 0 ? [
                hopPill('wrap-up-name-hop-old', picked.hops.old),
                <Text key="wrap-up-name-hop-arrow" color={THEME.muted}>{` ${text.link} `}</Text>,
                hopPill('wrap-up-name-hop-next', picked.hops.next),
                <Text key="wrap-up-name-hop-gap"> </Text>,
              ] : null}
              {sepText({ Text }, `${MARK.sep} ${text.card.topic}`, THEME.muted, 'wrap-up-name-detail-topic', { wrap: "truncate-end" })}
            </Box>,
          ] : []),
          ...NAME_IDS.filter(id => shownNames[id]).map((id, _at, ids) => (
            <Box key={`wrap-up-name-row-${id}`} flexDirection="row">
              <Box key={`wrap-up-name-pad-${id}`} flexShrink={0}>{line(`wrap-up-name-${id}`, shownNames[id], picked.useNames[id], text.tips.name[id], widest(ids.map(each => shownNames[each])))}</Box>
              {sepText({ Text }, `${MARK.sep} ${text.card.name[id]}`, THEME.muted, `wrap-up-name-detail-${id}`, { wrap: "truncate-end" })}
            </Box>
          )),
        ]
  const instructions = compactNote(picked.threads ?? [], keptThreads(picked), picked.also, autoOn ? ledgerPath : '')
  const foot = picked.mode === 'compact' ? (
    <Box key="wrap-up-foot" flexDirection="row">
      <Text key="wrap-up-foot-command" color={THEME.accent} bold>{'/compact '}</Text>
      <Text key="wrap-up-foot-text" color={THEME.accent}>{instructions}</Text>
    </Box>
  ) : (
    <Text key="wrap-up-foot" color={THEME.muted}>{text.card.handoffFoot}</Text>
  )
  return (
    <Box key="wrap-up-card-block" flexDirection="column">
      <Box key="wrap-up-card" flexDirection="column" paddingX={1} borderStyle="round" borderColor={THEME.border} backgroundColor={cardFill()}>
        {pickThreads ? block('wrap-up-threads', text.card.threads, threads) : null}
        {block('wrap-up-also', text.card.also, (
          <Box key="wrap-up-also-row" flexDirection="row" flexWrap="wrap" columnGap={1}>
            {ALSO_KEEP.map(item => <Box key={`wrap-up-also-pad-${item.id}`} flexShrink={0}>{line(`wrap-up-also-${item.id}`, text.alsoKeep[item.id], picked.also[item.id], text.tips.also)}</Box>)}
          </Box>
        ))}
        {picked.mode === 'handoff' ? block('wrap-up-names', text.card.names, names) : null}
        <Box key="wrap-up-gap" height={1} />
        {foot}
        <Box key="wrap-up-actions" flexDirection="row" justifyContent="flex-end" columnGap={1}>
          {action('wrap-up-go', text.card.go[picked.mode], { subLead: bare(look.glyph.go) }, text.tips.go[picked.mode])}
          {action('wrap-up-cancel', text.card.cancel, { subLead: bare(look.glyph.close) }, text.tips.cancel)}
        </Box>
      </Box>
      {titleEdge({ Box, Text }, look, 'wrap-up-card', '', text.choice[picked.mode], `${text.card.title} ${MARK.sep} ${text.card.hint}`, 0)}
    </Box>
  )
}

// About the cells the switch and close pills take; a goal wider than the room left is cut.
const ACTION_CELLS = 30

function choiceCard({ Box, Client, Text }: Elements, picked: Choice, columns: number) {
  const isCarried = picked.carry === 'carried'
  const line = isCarried ? (picked.goal ? fill(text.auto.carried, { goal: picked.isFull ? picked.goal : shortGoal(picked.goal) }) : text.auto.carriedNoGoal) : text.auto.fresh
  const actionCells = ACTION_CELLS + (picked.previous ? [...text.auto.openPrevious].length + 5 : 0)
  const isCut = isCarried && picked.goal !== '' && (shortGoal(picked.goal) !== picked.goal || [...fill(text.auto.carried, { goal: picked.goal })].length > columns - 4 - actionCells)
  const label = isCarried ? text.auto.toFresh : text.auto.toCarry
  const close = bare(look.glyph.close)
  const control = (id: string, name: string, isOpen: boolean, tip: string, glyph: string) =>
    pill({ Box, Text }, look.nerd, THEME.surface3, <Client key={id} module="./entry.tsx" height={1} props={{ id, label: name, isOpen, bg: THEME.surface3, nerd: look.nerd, still, tip: { glyph, label: name, text: tip } } satisfies EntryProps} />, `${id}-pill`, cardFill())
  const moreLabel = picked.isFull ? text.auto.showLess : text.auto.showAll
  const moreArrow = picked.isFull ? look.glyph.less : look.glyph.more
  const more = (
    <Client key="wrap-up-choice-more" module="./entry.tsx" width={[...moreLabel].length + 4} height={1} props={{ id: 'wrap-up-choice-more', label: moreLabel, lead: moreArrow, leadColor: THEME.accent, isOpen: false, bg: cardFill(), idle: THEME.muted, still, nerd: look.nerd, tip: { glyph: moreArrow, label: moreLabel, text: picked.isFull ? text.tips.showLess : text.tips.showAll } } satisfies EntryProps} />
  )
  const { oldOwn, nextOwn, oldHop, nextHop, topic } = picked.link
  // Each session's hop rides in a pill before its own name, the old one first.
  const hopName = (key: string, hop: number, name: string) => [
    hop > 0 ? pill({ Box, Text }, look.nerd, THEME.surface3, <Text key={`${key}-hop`} color={THEME.secondary}>{look.nerd ? `#${hop}` : ` #${hop} `}</Text>, `${key}-hop-pill`, cardFill()) : null,
    <Text key={`${key}-name`} color={THEME.muted} bold wrap="truncate-end">{name}</Text>,
  ]
  const names = isCarried && nextOwn ? (
    <Box key="wrap-up-choice-names" flexDirection="row" columnGap={1}>
      {oldOwn ? [...hopName('wrap-up-choice-old', oldHop, oldOwn), <Text key="wrap-up-choice-arrow" color={THEME.muted}>{text.link}</Text>] : null}
      {hopName('wrap-up-choice-next', nextHop, nextOwn)}
    </Box>
  ) : null
  const switches = [
    picked.previous ? control('wrap-up-choice-previous', text.auto.openPrevious, true, text.tips.openPrevious, bare(look.glyph.go)) : null,
    control('wrap-up-switch', label, true, isCarried ? text.tips.toFresh : text.tips.toCarry, bare(look.glyph.cycle)),
    control('wrap-up-switch-close', close, false, text.tips.dismissAuto, close),
  ]
  // Cut, the goal gets its own rows and the pills drop to an action row with Show all at its right; otherwise they share the goal's row.
  const body = isCut ? (
    <Box key="wrap-up-choice-body" flexDirection="column">
      <Text key="wrap-up-choice-text" color={THEME.onSurface} wrap={picked.isFull ? 'wrap' : 'truncate-end'}>{line}</Text>
      <Box key="wrap-up-choice-actions" flexDirection="row" justifyContent="flex-end" columnGap={1}>
        {more}
        {switches}
      </Box>
    </Box>
  ) : (
    <Box key="wrap-up-choice-body" flexDirection="row" columnGap={1}>
      <Box key="wrap-up-choice-text-pad" flexGrow={1} flexShrink={1}>
        <Text key="wrap-up-choice-text" color={THEME.onSurface} wrap="truncate-end">{line}</Text>
      </Box>
      {switches}
    </Box>
  )
  // The chain's topic titles the card, as the handoff card's title rides its top edge.
  return (
    <Box key="wrap-up-choice-block" flexDirection="column">
      <Box key="wrap-up-choice-card" flexDirection="column" paddingX={1} borderStyle="round" borderColor={THEME.border} backgroundColor={cardFill()}>
        {names}
        {body}
      </Box>
      {titleEdge({ Box, Text }, look, 'wrap-up-choice', '', isCarried && topic ? topic : text.choice.handoff, '', 0)}
    </Box>
  )
}

// The old session after a handoff to a new tab: where the work went, and that this one may be closed.
function handedOffCard({ Box, Client, Text }: Elements, next: string, isStill: boolean) {
  const close = bare(look.glyph.close)
  const line = fill(isReopened ? text.window.reopened : text.window.handedOff, { name: next || text.window.next })
  return (
    <Box key="wrap-up-handed-off-block" flexDirection="column">
      <Box key="wrap-up-handed-off-card" flexDirection="row" columnGap={1} paddingX={1} borderStyle="round" borderColor={THEME.border} backgroundColor={cardFill()}>
        <Box key="wrap-up-handed-off-text" flexDirection="column" flexGrow={1} flexShrink={1}>
          <Text color={THEME.onSurface} wrap="truncate-end">{line}</Text>
          {isStill ? <Text key="wrap-up-handed-off-still" color={THEME.onSurface} wrap="truncate-end">{fill(text.window.stillWorking, { name: next || text.window.next })}</Text> : null}
        </Box>
        {pill({ Box, Text }, look.nerd, THEME.surface3, <Client key="wrap-up-handed-off-close" module="./entry.tsx" height={1} props={{ id: 'wrap-up-handed-off-close', label: close, isOpen: false, bg: THEME.surface3, nerd: look.nerd, still, tip: { glyph: close, label: close, text: text.window.tipClose } } satisfies EntryProps} />, 'wrap-up-handed-off-close-pill', cardFill())}
      </Box>
      {titleEdge({ Box, Text }, look, 'wrap-up-handed-off', '', text.window.title, '', 0)}
    </Box>
  )
}

function countdownCard({ Box, Button, Text }: Elements & { Button: (props: any) => RenderElement }, shown: Countdown, onCancel: () => void) {
  const tokens = `${Math.round(shown.tokens / 1000)}K`
  const line = shown.left > 0 ? fill(shown.isSeam ? text.auto.seamCountdown : text.auto.countdown, { tokens, percent: shown.percent, seconds: shown.left }) : fill(text.auto.updating, { tokens, percent: shown.percent })
  const scope = 'wrap-up-countdown-cancel-pill'
  return (
    <Box key="wrap-up-countdown-card" flexDirection="row" columnGap={1} paddingX={1} borderStyle="round" borderColor={THEME.border} backgroundColor={cardFill()}>
      <Box key="wrap-up-countdown-text" flexGrow={1} flexShrink={1}>
        <Text color={THEME.onSurface} wrap="truncate-end">{line}</Text>
      </Box>
      {/* The glyph rides in the label so the whole pill lights; the hover is swapped because the engine inverts a Button under the pointer. */}
      {pill({ Box, Text }, look.nerd, THEME.surface3, (
        <Button key="wrap-up-countdown-cancel" label={look.nerd ? `${bare(look.glyph.close)} ${text.card.cancel}` : ` ${bare(look.glyph.close)} ${text.card.cancel} `} plain hover={{ scope, color: THEME.lifted, backgroundColor: THEME.ok }} onPress={onCancel} />
      ), scope, cardFill(), THEME.lifted)}
    </Box>
  )
}

// The pill part or card control under the pointer, shown in the tip row above the pill row.
let bandTip: TipMessage | null = null

// A band redraw can replace a hovered entry, whose leave and quiet timer then never come, so a band tip ends on its own.
const BAND_TIP_MS = 5000
let bandTipAt = 0

function expireBandTip($: EngineInterface) {
  const at = ++bandTipAt
  $.clock.after(BAND_TIP_MS, () => {
    if (at !== bandTipAt || !bandTip) return
    bandTip = null
    $.ui.invalidate('ui.render')
  })
}

// The settings pane's control under the pointer, shown in its footer.
let paneTip: Tip | null = null

const toasts = new ToastList('wrap-up')
// The animations setting, fixed per activation: off, every entry draws still.
let still = false

const marksText = () => fill(text.tips.autoMarks, { tokens: `${Math.round(marks.tokens / 1000)}K`, percent: marks.percent })

// What the Auto switch is set to now, since the pill shows only its on or off mark.
function autoTip() {
  if (!autoOn) return text.tips.autoNeedsHandoff
  return fill(compactOn ? text.tips.autoOn : text.tips.autoOff, { marks: marksText() })
}

async function saveSetting($: EngineInterface, key: string, value: ConfigValue) {
  const row = (await $.config.list()).find(each => each.key === key)
  if (!row) return
  const result = await $.config.set({ key: row.key, value })
  say($, 'deny' in result && result.deny ? `${MARK.warn} ${result.deny}` : `${MARK.ok} ${fill(text.settingSaved, { label: row.label })}`)
}

async function heard($: EngineInterface, data: unknown) {
  if (isTipMessage(data)) {
    const tip = data
    const own = Boolean(tip.id?.startsWith('wrap-up-') || tip.id?.startsWith('toast-wrap-up-'))
    bandTip = own ? tip : null
    if (bandTip?.id) expireBandTip($)
    paneTip = tip.id && !own ? { glyph: tip.glyph ?? '', label: tip.label ?? '', text: tip.text ?? '' } : null
    $.ui.invalidate('ui.render')
    return
  }
  openSetting($, data)
  const change = settingChoice(data)
  if (change) await saveSetting($, change.key, change.value)
  const clicked = data as EntryMessage
  const dismissed = clicked?.type === 'menu-entry' ? toasts.idOf(clicked.id) : undefined
  if (dismissed !== undefined) {
    toasts.drop(dismissed)
    $.ui.invalidate('ui.render')
    return
  }
  const message = data as EntryMessage
  if (message?.type !== 'menu-entry') return
  const picksFromMenu = message.id === 'wrap-up-handoff' || message.id === 'wrap-up-compact' || message.id === 'wrap-up-auto'
  const wasMenuOpen = isMenuOpen
  if (message.id === 'wrap-up-menu-close' || picksFromMenu) isMenuOpen = false
  if (message.id === 'wrap-up-entry-open') isMenuOpen = !isMenuOpen && !working
  if (wasMenuOpen !== isMenuOpen) {
    bandTip = null
    $.ui.invalidate('ui.render')
  }
  const isChoice = message.id === 'wrap-up-entry' || message.id === 'wrap-up-entry-open' || message.id === 'wrap-up-handoff' || message.id === 'wrap-up-compact' || message.id === 'wrap-up-auto'
  if (isChoice && working) $.ui.toast(text.claudeWorkingPill)
  else if (message.id === 'wrap-up-handoff') openCard($, 'handoff')
  else if (message.id === 'wrap-up-compact') openCard($, 'compact')
  // Saving reloads the mod, which redraws the switch with the new mark.
  else if (message.id === 'wrap-up-auto') await $.config.set({ key: 'mod-wrap-up.auto_compact', value: !compactOn })
  if (message.id === 'wrap-up-switch') await flipChoice($)
  if (message.id === 'wrap-up-choice-more' && choice) {
    choice = { ...choice, isFull: !choice.isFull }
    $.ui.invalidate('ui.render')
  }
  if (message.id === 'wrap-up-choice-previous' && choice?.previous) await openPrevious($, choice.previous, titled(choice.link.topic, choice.link.nextHop, choice.link.nextOwn))
  if (message.id === 'wrap-up-switch-close') {
    choice = null
    $.ui.invalidate('ui.render')
  }
  if (message.id === 'wrap-up-handed-off-close') {
    isHandedOffShown = false
    $.ui.invalidate('ui.render')
  }
  if (message.id === 'wrap-up-cancel') closeCard($)
  if (message.id === 'wrap-up-go') await finishCard($)
  toggleLine($, message.id)
}

export const register: Register = (on, options) => {
  still = options.animations === false
  toasts.isStill = still
  // This mod's toasts draw as cards in the band; Claude Code's own box is narrow and cuts them.
  on('ui.toast', async ($, e, next) => {
    if (next.origin.plugin !== 'mod-wrap-up') return next(e)
    const id = toasts.add(e.text)
    $.ui.invalidate('ui.render')
    $.clock.after(e.timeoutMs ?? TOAST_MS, () => {
      toasts.drop(id)
      $.ui.invalidate('ui.render')
    })
    return { value: undefined }
  })

  iconMode = (options.icons as IconMode | undefined) ?? 'auto'
  maxWords = clampWords(options.max_words)
  pickThreads = options.pick_threads !== false
  autoOn = options.auto_handoff === true
  every = clampEvery(options.auto_every)
  compactOn = options.auto_compact === true
  newWindow = options.new_window === true
  marks = { percent: clampCompactAt(options.compact_at), tokens: clampCompactTokens(options.compact_at_tokens) }
  seam = clampSeamTokens(options.seam_at_tokens)
  look = lookFor(iconMode === 'nerd')

  on('session.start', async ($, e, next) => {
    rootCwd = typeof e.cwd === 'string' ? e.cwd : ''
    bridgeOn('SessionStart', record => sessionStarted($, record))
    // A reload replays the last record the file holds; a compaction from before it is not a new one.
    isReplaying = true
    try {
      await startBridge($, 'mod-wrap-up')
    } finally {
      isReplaying = false
    }
    await loadLook($)
    await $.command.register({
      name: 'mod-wrap-up',
      description: text.commandDescription,
      argumentHint: '[settings]',
    })
    if (autoOn) await registerHandoffNow($).catch(() => undefined)
    await $.state.set({ plugin: 'mod-wrap-up', key: 'pane' }, await isOpen($))
    $.ui.invalidate('ui.render')
    const token = (await $.env.get('WRAPUP_JOIN').catch(() => undefined)) ?? ''
    $.clock.after(0, () => void startOrJoin($, token).then(() => resumeCountdown($)).catch(() => undefined))

    return next(e)
  })

  on('command.run', { command: 'mod-wrap-up' }, async ($, e) => ({ text: await answer($, e.args) }))

  // Answered here, ahead of the permission check: the countdown at the turn's end is where the person can say no.
  on('tool.call', { tool: 'mcp__mod-wrap-up__handoff_now' }, async ($, e) => ({ result: await handoffNowAnswer($, e.agentId, e.continue_with) }))

  on('tool.call', async ($, e, next) => {
    const out = await next(e)
    if (e.agentId || out.deny !== undefined) return out
    const line = await markLine($).catch(() => '')
    return line ? { ...out, context: [...(out.context ?? []), line] } : out
  })

  // The answer is written after the call returns, so the ledger never delays or alters what the model reads.
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    const out = await next(e)
    if (autoOn && handedOff === null && !e.agentId) $.clock.after(0, () => void recordAnswers($, out).catch(() => undefined))
    return out
  })

  // session.start does not fire on /clear, session.end does: that is the cue to fill a waiting handoff.
  on('session.end', async ($, e, next) => {
    // What the ended session's bridge file still holds is delivered first, so the reset below has the last word.
    await endBridge($, e.sessionId)
    await stopCountdown($, 'session-end')
    runId += 1
    epoch += 1
    turnsSince = 0
    cursor = 0
    failedMarks = 0
    inject = false
    recalled.clear()
    choice = null
    held = null
    requested = null
    isCancelled = false
    isMarkTold = false
    if (e.reason === 'clear') {
      clearedFrom = e.sessionId
      const now = await $.clock.now()
      // mod-transcript shows the chat this clear left only when a handoff carries it over.
      if (carriedAt !== null || isFresh(await $.store.get('pending'), now)) {
        await $.state.set({ plugin: 'mod-wrap-up', key: 'handoff' }, { from: e.sessionId, at: now }).catch(() => undefined)
      }
      awaitFirst = autoOn && !yieldsToManual(manualAt, now) && !yieldsToManual(carriedAt, now)
      manualAt = null
      carriedAt = null
    }
    if (e.reason === 'clear' && isFresh(await $.store.get('pending'), await $.clock.now())) {
      $.clock.after(300, () => fillWithRetry($).catch(() => undefined))
    }

    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (!(e as { agentId?: string }).agentId) {
      if (handedOff !== null) isStillWorkingShown = true
      working = true
      $.ui.invalidate('ui.render')
      await stopCountdown($, 'new-turn')
    }

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (!e.agentId) {
      working = false
      $.ui.invalidate('ui.render')
      turnsSince += 1
      const isUpdate = autoOn && isDue(turnsSince, every)
      if (isUpdate) turnsSince = 0
      if (autoOn && handedOff === null) {
        const asked = requested
        requested = null
        // Awaited, since a reload lands right after the turn ends and looks for it.
        await setEnding($, { session: String(await $.session.id().catch(() => '')), at: await $.clock.now(), isAborted: e.isAborted, asked })
        $.clock.after(0, () => void (isUpdate ? runAuto($) : Promise.resolve()).then(() => startCountdown($)).catch(() => undefined))
      }
    }

    return next(e)
  })

  // The bridge's SessionStart record says a compaction ended; a context entry can only ride a prompt, so the next one carries the restore.
  on('prompt.submit', async ($, e, next) => {
    if (!autoOn || e.origin?.kind !== 'composer' || e.turnId) return next(e)
    // A prompt sent inside a countdown tick lands before turn.start, so it stops the countdown here.
    if (countdown) await stopCountdown($, 'new-turn')
    const cancelled = isCancelled ? text.auto.cancelled : ''
    isCancelled = false
    const restored = await promptContext($, e.text).catch(() => '')
    const recall = restored ? '' : await recallContext($, e.text).catch(() => '')
    const added = [restored, recall, cancelled].filter(Boolean)

    return next(added.length ? { ...e, context: [...(e.context ?? []), ...added] } : e)
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) await $.state.set({ plugin: 'mod-wrap-up', key: 'pane' }, false)

    return next(e)
  })

  on('state.set', async ($, e, next) => {
    // The declared state names no other mod's pane, so the types narrow this event to never.
    if (e.key === 'pane' && e.plugin !== 'mod-wrap-up' && (e as { value?: unknown }).value === true) {
      $.clock.after(0, async () => {
        if (!(await isOpen($))) return
        await $.ui.close({ id: PANE })
        await $.state.set({ plugin: 'mod-wrap-up', key: 'pane' }, false)
      })
    }

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    await loadLook($)
    const hidden = await $.state.get({ plugin: 'mod-menu', key: 'hidden' })
    if (e.surface !== 'terminal' || e.props.hasSurvey) return next(e)
    const { Box, Button, Client, Text } = $.ui.resolve(e)
    const counting = [...(countdown ? [countdownCard({ Box, Button, Client, Text },countdown, () => stopCountdown($, 'cancel'))] : []), ...(handedOff !== null && isHandedOffShown ? [handedOffCard({ Box, Client, Text }, handedOff, isStillWorkingShown)] : [])]
    if (hidden.value === true) {
      const shown = [...toastCards({ Box, Client, Text }, toasts, look, text.tipToast), ...counting, ...(choice ? [choiceCard({ Box, Client, Text }, choice, e.props.bodyColumns)] : []), ...(card ? [cardBox({ Box, Client, Text }, card)] : [])]
      if (shown.length === 0) return next(e)
      return <Box key="toasts-wrap-up" flexDirection="column">{shown}{await next(e)}</Box>
    }

    const { group, row, rest, tip } = splitRow(await next(e))
    // A muted entry while Claude works; a click then explains in a toast instead of crowding the row.
    const isIdle = !(e.props.isWorking || working)
    const autoGlyph = (compactOn ? look.glyph.on : look.glyph.off).trim()
    const options = [
      { id: 'wrap-up-handoff', label: text.choice.handoff },
      { id: 'wrap-up-compact', label: text.choice.compact },
      { id: 'wrap-up-auto', label: text.choice.auto, isOn: compactOn },
    ]
    // The pill row cuts the pill to its icon when the row overflows; labels never draws the icon alone.
    const labels = labelsOf((await $.state.get({ plugin: 'mod-menu', key: 'labels' })).value)
    const icon = look.nerd ? look.glyph.icon.wrapup : undefined
    const fit = icon && labels !== 'always' ? { icon, cells: choiceCells(text.label, look.nerd), compact: labels === 'never' } : {}
    const body = isRunning ? (
      <Box key="wrap-up-running-pad">
        <Client key="wrap-up-running" module="./entry.tsx" height={1} props={{ id: 'wrap-up-running', label: text.writingStage, isOpen: isIdle, bg: PILL.secondary, isBusy: true, spinner: true, still }} />
      </Box>
    ) : (
      <Box key="wrap-up-choice-pad">
        <Client key="wrap-up-entry" module="./choice.tsx" height={1} props={{ id: 'wrap-up-entry', label: text.label, options, mode: card ? `wrap-up-${card.mode}` : null, isMenuOpen, bg: PILL.secondary, nerd: look.nerd, isIdle, still, tips: [{ glyph: look.glyph.icon.actions ?? look.glyph.title, label: text.label, text: text.tips.head }, { glyph: look.glyph.title, label: text.choice.handoff, text: text.tips.handoff }, { glyph: look.glyph.title, label: text.choice.compact, text: text.tips.compact }, { glyph: autoGlyph, label: text.choice.autoCompact, text: autoTip() }], ...fit } satisfies ChoiceProps} />
      </Box>
    )
    const menu = isMenuOpen && !isRunning
    const menuOptions = [
      { ...options[0]!, tip: { glyph: look.glyph.title, label: text.choice.handoff, text: text.tips.handoff } },
      { ...options[1]!, tip: { glyph: look.glyph.title, label: text.choice.compact, text: text.tips.compact } },
      { ...options[2]!, tip: { glyph: autoGlyph, label: text.choice.autoCompact, text: autoTip() } },
    ]
    const cards = [...counting, ...(choice ? [choiceCard({ Box, Client, Text }, choice, e.props.bodyColumns)] : []), ...(card ? [cardBox({ Box, Client, Text }, card)] : []), ...(menu ? [menuCard({ Box, Client, Text }, menuOptions, isIdle)] : [])]
    const menuHint = `${text.label}: ${fill(text.menu.hint, { close: bare(look.glyph.close) })}`
    const shownTip = bandTip?.id ? tipLine({ Box, Text }, tipText(bandTip)) : menu ? tipLine({ Box, Text }, menuHint) : tip

    const readout = isRunning ? pill({ Box, Text }, look.nerd, PILL.secondary, body, 'wrap-up-pill') : <Box key="wrap-up-pill" flexDirection="row">{body}</Box>
    const hosted = (await $.state.get({ plugin: 'mod-menu', key: 'host' })).value === true

    return pillRow({ Box, Client, Text }, look.nerd, group, [...row, hosted ? hiddenReadouts({ Box }, [readout]) : readout],[...toastCards({ Box, Client, Text }, toasts, look, text.tipToast), ...cards, ...rest], shownTip, e.props.bodyColumns)
  })

  on('ui.message', async ($, e, next) => {
    await heard($, e.data)

    return next(e)
  })

  on('state.set', { plugin: 'mod-menu', key: 'relay' }, async ($, e, next) => {
    const data = relayedTo(e.value, 'mod-wrap-up')
    if (data !== undefined) $.clock.after(0, () => heard($, data).catch(() => {}))

    return next(e)
  })

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    await loadLook($)
    if (e.requestId !== PANE) return next(e)

    // @ts-expect-error The host's types omit Client from a Pane's elements, yet a Pane draws it.
    const { Box, Button, Client, Text } = $.ui.resolve(e)
    const rows = (await $.config.list()).filter(row => row.key.startsWith('mod-wrap-up.'))
    const run = async (_action: Action) => openCard($, 'handoff')

    return (
      <Box flexDirection="column" backgroundColor={THEME.bg} paddingX={1} minHeight={e.props.scroll.bodyRows}>
        {tabRow({ Box, Client, Text }, look.nerd, [{ id: 'mod-wrap-up-settings-tab', label: `${text.label} ${MARK.sep} ${text.paneSettings}`, icon: look.glyph.icon['wrap-up'] ?? '', isOpen: true, tip: { glyph: look.glyph.gear, label: text.paneSettings, text: text.tips.tab } }], still)}
        {settingsBody({ Box, Button, Client, Text }, look, { rows, actions, working, run, previews, fields, still: still, mod: 'mod-wrap-up' })}
        <Box key="footer-space" height={FOOTER_ROWS} flexShrink={0} />
        {paneFooter({ Box, Text }, paneTip, e.props.bodyColumns, e.props.scroll, actionReveals(actions, look, working), { hint: `${text.statusHint} ${MARK.sep} ${text.statusHintSaved}`, status: withMark(look, note) })}
      </Box>
    )
  })
}
