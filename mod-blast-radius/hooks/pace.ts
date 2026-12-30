// hooks/pace.ts, by v-amorim: every mod that saves on each tool call carries the same copy.
export const PACE_MS = 1000

type Run = () => Promise<unknown>

// Runs at once, then at most once per PACE_MS, and never loses the last call: each run redraws every mod's band.
export function paced() {
  let ranAt = -Infinity
  let isOwed = false
  const start = async (run: Run) => {
    ranAt = Date.now()
    isOwed = false
    await run().catch(() => undefined)
  }
  return {
    call: async (run: Run, later: (then: () => unknown) => unknown) => {
      if (Date.now() - ranAt >= PACE_MS) {
        await start(run)
        return
      }
      if (isOwed) return
      isOwed = true
      later(() => (isOwed ? start(run) : undefined))
    },
    // For the end of a session, whose timers never fire.
    flush: async (run: Run) => {
      if (isOwed) await start(run)
    },
    // For a switch to another session, whose state the owed run must not write.
    drop: () => {
      isOwed = false
    },
  }
}
