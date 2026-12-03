<!-- mod-collision-guard / README.md, by v-amorim -->
<!-- Generated from the root README, plugin.json and showcase.json; edit those. -->
# mod-collision-guard

Part of [moonlight-claude-mods][doc-root].

Asks before editing a file another session just changed.

## Install

Inside Claude Code:

```text
/plugin marketplace add v-amorim/moonlight-claude-mods
/plugin install mod-collision-guard@claude-mods
/reload-plugins
```

`/plugin install` asks where to install the mod. Keep Install for you (user scope) and press Enter, then press Esc to leave the plugin screen before `/reload-plugins`.

To install every mod at once, see [Install][doc-install]. For sharper icons, see [Icons and Nerd Fonts][doc-icons].

## How to open

Automatic.

## See it

| Asking before an edit |
| --- |
| ![][img-collision-guard] |

## Features

- **Shared log:** Each session records the files it edits, with its prompt number, in its own small file under ~/.claude/mods-data/mod-collision-guard/sessions, so sessions never write over each other.
- **Pause:** Before Edit, Write, MultiEdit or NotebookEdit, a card above the prompt holds the call when another open session edited that file inside the window. It names that session (its /rename title, else a short id), its prompt number and when it edited, with the file as a link that opens in VS Code.
- **Four ways out:** Type 1, 2 or 3 in the empty prompt, or click: Cancel (asks why, Enter alone skips), move to a worktree (Claude calls EnterWorktree and redoes the edit there, offered only inside a git repo), or proceed. If the check itself fails, the same card offers Cancel and Proceed.

## Settings

Change them with `/mod-collision-guard settings` or the gear pill.

| Setting | Default | What it does |
| --- | --- | --- |
| Animations | on | Entries shimmer while they wait. Hover colors also fade. Off, everything draws still |
| Guard edits | on | Asks when another session edited it. Only edits inside the window count. Off, edits are still recorded for other sessions but never paused |
| Window (minutes) | `30` | How long an edit counts as recent. Only other sessions' edits count |
| Icons | `auto` | auto picks Nerd Font or safe glyphs. It uses Nerd Font icons when the terminal's font is a Nerd Font (read from Windows Terminal, iTerm2, VS Code, Ghostty, kitty, WezTerm, Alacritty, GNOME Terminal or Konsole) and safe Unicode glyphs elsewhere. nerd and safe force one |

## License

Made by [Vinicius Amorim][doc-author], [MIT license][doc-license].

[doc-author]: https://github.com/v-amorim
[doc-icons]: https://github.com/v-amorim/moonlight-claude-mods/blob/main/README.md#icons-and-nerd-fonts
[doc-install]: https://github.com/v-amorim/moonlight-claude-mods/blob/main/README.md#install
[doc-license]: https://github.com/v-amorim/moonlight-claude-mods/blob/main/LICENSE
[doc-root]: https://github.com/v-amorim/moonlight-claude-mods/blob/main/README.md

[img-collision-guard]: https://github.com/user-attachments/assets/5034753f-819f-4683-b8ec-68cb0da18b66
