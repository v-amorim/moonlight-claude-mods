// mod-transcript / hooks/tail.ts, by v-amorim
// Decodes the byte ranges of a file that ranged fs.reads return, for files past what one whole fs.read takes. Copied from mod-heads-up.

// Bytes per ranged fs.read, under its 4 MiB cap.
export const CHUNK_BYTES = 2 * 1024 * 1024

// Built-in decoders only: mod code runs without a JIT, so a loop over every byte blocks all mods for seconds.
// The cast: es2023, the library Claude Code's tsconfig names, lacks fromBase64.
export const bytesOf = (base64: string) => (Uint8Array as unknown as { fromBase64(base64: string): Uint8Array }).fromBase64(base64)

export const utf8Length = (text: string) => new TextEncoder().encode(text).length
