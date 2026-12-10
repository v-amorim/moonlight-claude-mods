// mod-blast-radius / hooks/spend.ts, by v-amorim
// Adds each side-model call's usage to <configDir>/mods-data/mod-blast-radius/spend.json, one bucket per UTC day and model. Never throws.
import type { EngineInterface, ModelUsage } from 'claude-code'

const MOD = 'mod-blast-radius'
const KEEP_DAYS = 30
const DAY_MS = 86_400_000

type Counts = { calls: number; input: number; output: number; cacheRead: number; cacheWrite: number }
// One bucket per model and maxTokens. The result names no stop reason and output can pass maxTokens, so a cut-off shows as a pile-up in one band or as an empty reply.
type CapCounts = { calls: number; output: number; max: number; empty: number; bands: Record<Band, number> }
// Calls sent with a schema, per model, by outcome; a rejected schema answers with no usage, so only this section shows it.
type SpendFile = { days: Record<string, Record<string, Counts>>; capped: Record<string, Record<string, CapCounts>>; schema: Record<string, Record<string, Record<string, number>>> }

// Output as a multiple of the cap.
const BANDS = ['<0.5', '0.5-1', '1', '1-2', '2-4', '>4'] as const
type Band = (typeof BANDS)[number]

const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0)
const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10)

function bandOf(output: number, cap: number): Band {
  if (output === cap) return '1'
  const ratio = output / cap
  return ratio < 0.5 ? '<0.5' : ratio < 1 ? '0.5-1' : ratio <= 2 ? '1-2' : ratio <= 4 ? '2-4' : '>4'
}

function readBands(raw: unknown) {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return Object.fromEntries(BANDS.map(band => [band, count(source[band])])) as Record<Band, number>
}

function recent<T>(source: unknown, oldest: string, read: (c: Record<string, unknown>) => T) {
  const days: Record<string, Record<string, T>> = {}
  if (!source || typeof source !== 'object') return days
  for (const [day, buckets] of Object.entries(source as Record<string, unknown>)) {
    if (day < oldest || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !buckets || typeof buckets !== 'object') continue
    days[day] = {}
    for (const [name, c] of Object.entries(buckets as Record<string, Record<string, unknown>>)) {
      if (c && typeof c === 'object') days[day][name] = read(c)
    }
  }
  return days
}

// Reads what is there, keeps only well-formed buckets from the last KEEP_DAYS days, and adds one call: its usage when it has any, its schema outcome when it sent one.
export function withCall(raw: unknown, model: string, usage: Partial<ModelUsage> | undefined, now: number, cap?: number, isEmpty = false, outcome?: string): SpendFile {
  const oldest = dayKey(now - (KEEP_DAYS - 1) * DAY_MS)
  const file = raw && typeof raw === 'object' ? (raw as { days?: unknown; capped?: unknown; schema?: unknown }) : {}
  const days = recent(file.days, oldest, c => ({ calls: count(c.calls), input: count(c.input), output: count(c.output), cacheRead: count(c.cacheRead), cacheWrite: count(c.cacheWrite) }))
  const capped = recent(file.capped, oldest, c => ({ calls: count(c.calls), output: count(c.output), max: count(c.max), empty: count(c.empty), bands: readBands(c.bands) }))
  const schema = recent(file.schema, oldest, c => Object.fromEntries(Object.entries(c).map(([name, n]) => [name, count(n)])))
  if (outcome) {
    const outcomes = ((schema[dayKey(now)] ??= {})[model] ??= {})
    outcomes[outcome] = (outcomes[outcome] ?? 0) + 1
  }
  if (!usage) return { days, capped, schema }
  const today = (days[dayKey(now)] ??= {})
  const was = (today[model] ??= { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })
  const output = count(usage?.output_tokens)
  was.calls += 1
  was.input += count(usage?.input_tokens)
  was.output += output
  was.cacheRead += count(usage?.cache_read_input_tokens)
  was.cacheWrite += count(usage?.cache_creation_input_tokens)
  if (count(cap)) {
    const bucket = ((capped[dayKey(now)] ??= {})[`${model} cap ${count(cap)}`] ??= { calls: 0, output: 0, max: 0, empty: 0, bands: readBands(null) })
    bucket.calls += 1
    bucket.output += output
    bucket.max = Math.max(bucket.max, output)
    if (isEmpty) bucket.empty += 1
    bucket.bands[bandOf(output, count(cap))] += 1
  }
  return { days, capped, schema }
}

type Result = { usage?: Partial<ModelUsage>; isAnswered?: boolean; isSchemaApplied?: boolean; reason?: string; status?: number | null }

// What became of a schema: null for a call that sent none, 'refused' when the engine threw before any answer.
export function schemaOutcome(result: Result | null | undefined, hasSchema: boolean) {
  if (!hasSchema) return undefined
  if (!result) return 'refused'
  if (result.isAnswered) return result.isSchemaApplied ? 'applied' : 'not-applied'
  return result.reason === 'api-error' ? `api-error ${result.status ?? 'none'}` : String(result.reason ?? 'unknown')
}

async function configDir($: EngineInterface) {
  const custom = ((await $.env.get('CLAUDE_CONFIG_DIR')) ?? '').trim()
  const dir = custom || `${(await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? ''}/.claude`
  return dir.replace(/\\/g, '/').replace(/\/+$/, '')
}

// One queue per process, so two calls ending together do not overwrite each other's add.
let queue: Promise<unknown> = Promise.resolve()

// Records a finished call under the model that was asked for, and under its maxTokens when it had one; a failed or missing read starts a fresh file, a failed write is dropped.
export function recordSpend($: EngineInterface, model: string, result: Result | null | undefined, cap?: number, hasSchema = false) {
  const usage = result?.usage
  const hasUsage = Boolean(usage && (count(usage.input_tokens) || count(usage.output_tokens) || count(usage.cache_read_input_tokens) || count(usage.cache_creation_input_tokens)))
  const outcome = schemaOutcome(result, hasSchema)
  if (!hasUsage && !outcome) return
  queue = queue.then(async () => {
    try {
      const path = `${await configDir($)}/mods-data/${MOD}/spend.json`
      const raw = await $.fs.read(path).then(file => JSON.parse(String(file)) as unknown).catch(() => null)
      const now = await $.clock.now()
      await $.fs.write(path, JSON.stringify(withCall(raw, model || 'unknown', hasUsage ? usage : undefined, now, cap, result?.reason === 'empty-reply', outcome)))
    } catch {
      // Spend is a courtesy: the mod works the same without it.
    }
  })
}
