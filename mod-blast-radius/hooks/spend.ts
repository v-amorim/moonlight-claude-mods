// mod-blast-radius / hooks/spend.ts, by v-amorim
// Adds each side-model call's usage to <configDir>/mods-data/mod-blast-radius/spend.json, one bucket per UTC day and model. Never throws.
import type { EngineInterface, ModelUsage } from 'claude-code'

const MOD = 'mod-blast-radius'
const KEEP_DAYS = 30
const DAY_MS = 86_400_000

type Counts = { calls: number; input: number; output: number; cacheRead: number; cacheWrite: number }
// One bucket per model and maxTokens: a reply whose output reaches the cap was cut short.
type CapCounts = { calls: number; output: number; max: number; atCap: number; overCap: number }
type SpendFile = { days: Record<string, Record<string, Counts>>; capped: Record<string, Record<string, CapCounts>> }

const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0)
const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10)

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

// Reads what is there, keeps only well-formed buckets from the last KEEP_DAYS days, and adds one call.
export function withCall(raw: unknown, model: string, usage: Partial<ModelUsage> | undefined, now: number, cap?: number): SpendFile {
  const oldest = dayKey(now - (KEEP_DAYS - 1) * DAY_MS)
  const file = raw && typeof raw === 'object' ? (raw as { days?: unknown; capped?: unknown }) : {}
  const days = recent(file.days, oldest, c => ({ calls: count(c.calls), input: count(c.input), output: count(c.output), cacheRead: count(c.cacheRead), cacheWrite: count(c.cacheWrite) }))
  const capped = recent(file.capped, oldest, c => ({ calls: count(c.calls), output: count(c.output), max: count(c.max), atCap: count(c.atCap), overCap: count(c.overCap) }))
  const today = (days[dayKey(now)] ??= {})
  const was = (today[model] ??= { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })
  const output = count(usage?.output_tokens)
  was.calls += 1
  was.input += count(usage?.input_tokens)
  was.output += output
  was.cacheRead += count(usage?.cache_read_input_tokens)
  was.cacheWrite += count(usage?.cache_creation_input_tokens)
  if (count(cap)) {
    const bucket = ((capped[dayKey(now)] ??= {})[`${model} cap ${count(cap)}`] ??= { calls: 0, output: 0, max: 0, atCap: 0, overCap: 0 })
    bucket.calls += 1
    bucket.output += output
    bucket.max = Math.max(bucket.max, output)
    if (output === count(cap)) bucket.atCap += 1
    if (output > count(cap)) bucket.overCap += 1
  }
  return { days, capped }
}

async function configDir($: EngineInterface) {
  const custom = ((await $.env.get('CLAUDE_CONFIG_DIR')) ?? '').trim()
  const dir = custom || `${(await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? ''}/.claude`
  return dir.replace(/\\/g, '/').replace(/\/+$/, '')
}

// One queue per process, so two calls ending together do not overwrite each other's add.
let queue: Promise<unknown> = Promise.resolve()

// Records a finished call under the model that was asked for, and under its maxTokens when it had one; a failed or missing read starts a fresh file, a failed write is dropped.
export function recordSpend($: EngineInterface, model: string, result: { usage?: Partial<ModelUsage> } | null | undefined, cap?: number) {
  if (!result?.usage) return
  const { usage } = result
  if (!count(usage.input_tokens) && !count(usage.output_tokens) && !count(usage.cache_read_input_tokens) && !count(usage.cache_creation_input_tokens)) return
  queue = queue.then(async () => {
    try {
      const path = `${await configDir($)}/mods-data/${MOD}/spend.json`
      const raw = await $.fs.read(path).then(file => JSON.parse(String(file)) as unknown).catch(() => null)
      const now = await $.clock.now()
      await $.fs.write(path, JSON.stringify(withCall(raw, model || 'unknown', usage, now, cap)))
    } catch {
      // Spend is a courtesy: the mod works the same without it.
    }
  })
}
