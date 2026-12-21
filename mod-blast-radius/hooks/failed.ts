// mod-blast-radius / hooks/failed.ts, by v-amorim: what a guard that failed answers for the command it was judging.
import text from './text'
import { fill } from './theme'

type Failed = { called: boolean; error: { kind: 'throw' | 'timeout' } }

// The deny's words, or null to let the call go on: it already ran, or On check error is Run and no hold was waiting for an answer.
export function refusalOf({ called, error }: Failed, isFailClosed: boolean, isUndecided: boolean) {
  if (called || (!isFailClosed && !isUndecided)) return null
  return fill(text.deny.held, { why: error.kind === 'timeout' ? text.refusal.timeout : text.refusal.error })
}
