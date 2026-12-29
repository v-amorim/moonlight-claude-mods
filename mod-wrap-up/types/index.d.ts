// mod-wrap-up / types/index.d.ts, by v-amorim
// Declares the plugin state shape for the settings pane and the menu's hidden flag.
declare module 'claude-code' {
  interface PluginState {
    // pending: the absolute paths the ledger's open tasks and live decisions name; mod-blast-radius reads it so it never bins them.
    // handoff: the session a handoff's /clear just left; mod-transcript draws that chat above the first new prompt.
    // ending: the turn end that may still hand off, kept so a reload can start its countdown again; asked is Claude's handoff_now with its own words for the next session.
    'mod-wrap-up': { pane: boolean; pending: string[]; handoff: { from: string; at: number }; ending: { session: string; at: number; isAborted: boolean; asked: { note: string } | null } | null }
    'mod-menu': { hidden: boolean; labels: 'always' | 'never'; host: boolean; relay: { to: string; n: number; data: object } }
  }
  // The tool this mod registers, so its tool.call hook narrows to the tool's arguments.
  interface McpToolInputs {
    'mcp__mod-wrap-up__handoff_now': { continue_with?: string }
  }
}
