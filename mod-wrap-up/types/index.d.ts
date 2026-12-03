// mod-wrap-up / types/index.d.ts, by v-amorim
// Declares the plugin state shape for the settings pane and the menu's hidden flag.
declare module 'claude-code' {
  interface PluginState {
    // pending: the absolute paths the ledger's open tasks and live decisions name; mod-blast-radius reads it so it never bins them.
    // handoff: the session a handoff's /clear just left; mod-transcript draws that chat above the first new prompt.
    'mod-wrap-up': { pane: boolean; pending: string[]; handoff: { from: string; at: number } }
    'mod-menu': { hidden: boolean; labels: 'always' | 'never'; host: boolean; relay: { to: string; n: number; data: object } }
  }
}
