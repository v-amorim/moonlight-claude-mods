// mod-prompts / hooks/tail.ts, by v-amorim
// Decodes the byte ranges of a file that ranged fs.reads return, for files past what one whole fs.read takes. Copied from mod-transcript.

// Bytes per ranged fs.read, under its 4 MiB cap.
export const CHUNK_BYTES = 2 * 1024 * 1024

// Built-in decoders only: mod code runs without a JIT, so a loop over every byte blocks all mods for seconds.
// The cast: es2023, the library Claude Code's tsconfig names, lacks fromBase64.
export const bytesOf = (base64: string) => (Uint8Array as unknown as { fromBase64(base64: string): Uint8Array }).fromBase64(base64)

export const textOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

// Whole lines of the file's last `maxChunks` chunks, newest chunk first, each handed to `visit` as text; `visit` returns a value to stop. A line cut by a chunk start joins the chunk before it. Copied from mod-wrap-up.
export async function scanTail<T>(
  size: number,
  maxChunks: number,
  readChunk: (from: number, length: number) => Promise<Uint8Array>,
  visit: (text: string) => T | undefined,
): Promise<T | undefined> {
  let end = size
  let carry = new Uint8Array(0)
  for (let chunk = 0; chunk < maxChunks && end > 0; chunk++) {
    const from = Math.max(0, end - CHUNK_BYTES)
    const read = await readChunk(from, end - from)
    const joined = new Uint8Array(read.length + carry.length)
    joined.set(read)
    joined.set(carry, read.length)
    const firstBreak = from > 0 ? joined.indexOf(0x0a) : -1
    carry = from > 0 ? joined.slice(0, firstBreak < 0 ? joined.length : firstBreak) : new Uint8Array(0)
    const whole = from > 0 ? (firstBreak < 0 ? new Uint8Array(0) : joined.slice(firstBreak + 1)) : joined
    const found = visit(textOf(whole))
    if (found !== undefined) return found
    end = from
  }
  return undefined
}

export const utf8Length = (text: string) => new TextEncoder().encode(text).length
