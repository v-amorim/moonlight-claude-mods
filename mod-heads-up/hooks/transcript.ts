// mod-heads-up / hooks/transcript.ts, by v-amorim
// Reads the session transcript a chunk at a time from a byte offset. Pure: no engine calls, so the reads stay in register.tsx.
import { PromptNumbers } from './prompts'

// Bytes per ranged fs.read, under its 4 MiB cap.
export const CHUNK_BYTES = 2 * 1024 * 1024

// One fs.read takes a file up to this size.
export const WHOLE_READ_BYTES = 4 * 1024 * 1024

const LINE_END = 10

// Built-in decoders only: mod code runs without a JIT, so a loop over every byte blocks all mods for seconds.
// The cast: es2023, the library Claude Code's tsconfig names, lacks fromBase64.
export const bytesOf = (base64: string) => (Uint8Array as unknown as { fromBase64(base64: string): Uint8Array }).fromBase64(base64)

export const utf8Length = (text: string) => new TextEncoder().encode(text).length

// Feeds the whole lines of `carry` and `chunk` to the numbers, and returns the bytes of the line still being written. That line is read again next time, once its newline is in the file.
export function feedLines(numbers: PromptNumbers, carry: Uint8Array, chunk: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(carry.length + chunk.length)
  bytes.set(carry)
  bytes.set(chunk, carry.length)
  const end = bytes.lastIndexOf(LINE_END)
  if (end < 0) return bytes
  for (const line of new TextDecoder().decode(bytes.subarray(0, end)).split('\n')) if (line.trim()) numbers.feed(line)
  return bytes.slice(end + 1)
}
