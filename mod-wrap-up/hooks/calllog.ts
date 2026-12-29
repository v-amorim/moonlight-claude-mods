import type { EngineInterface } from 'claude-code'

export const LOG_KEEP = 300

export type CallLog = { at: number; session: string; kind: string; outcome: string; added: Record<string, number> }

// One line per model call, so an entry missing from the ledger can be traced to the call that dropped it, and one per countdown with how it ended.
export async function logCall($: EngineInterface, dir: string, chain: string, entry: CallLog) {
  try {
    const file = `${dir}/${chain}.log`
    const counts = Object.entries(entry.added).map(([name, count]) => `${name}=${count}`).join(' ')
    const line = [new Date(entry.at).toISOString(), entry.session, entry.kind, entry.outcome, counts].join('\t')
    const old = String(await $.fs.read(file).catch(() => '')).split('\n').filter(Boolean)
    await $.fs.write(file, `${[...old, line].slice(-LOG_KEEP).join('\n')}\n`)
  } catch {
    // A lost log line never stops the update it records.
  }
}
