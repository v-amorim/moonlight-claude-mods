// mod-wrap-up / hooks/text.ts, by v-amorim
// Every string this mod shows. Edit the values to reword or translate; keep the keys and the {slots}.
export default {
  "label": "Wrap up",
  "paneName": "Wrap up",
  "paneSettings": "Settings",
  "commandDescription": "Pick what carries over, then hand off to a fresh session; `compact` fills a /compact instead, `settings` opens its settings panel",
  "settingsWaiting": "Wrap up settings waiting: {reason}",
  "statusHint": "Click a setting to change it",
  "statusHintSaved": "The mod reloads",
  "settingSaved": "{label} saved",
  "tips": {
    "head": "offers to hand off to a fresh session, or compact this one",
    "handoff": "opens the pick card to write a handoff",
    "compact": "opens the pick card to fill a /compact",
    "autoOn": "on, counts down 5 s then clears with the handoff at {marks}, click to turn off",
    "autoOff": "off, click to hand off between turns at {marks}",
    "autoMarks": "{tokens} tokens or {percent}%",
    "autoNeedsHandoff": "off, needs Automatic handoff on in the settings",
    "thread": "keeps or drops this thread",
    "also": "keeps or drops this item",
    "name": {
      "this": "renames this session before the handoff, click to skip",
      "next": "renames the fresh session once it starts, click to skip"
    },
    "go": {
      "handoff": "writes the handoff and starts a fresh session",
      "compact": "fills /compact into your prompt"
    },
    "cancel": "closes this card, changes nothing",
    "tab": "shows this mod's settings",
    "toFresh": "the handoff was already sent with your first prompt, so starting fresh only changes what the mod tracks from now on: this session starts its own ledger and the earlier one stays on disk",
    "showAll": "shows the whole goal",
    "showLess": "cuts the goal to one line",
    "toCarry": "brings the earlier work back: this session rejoins its ledger and the next prompt carries its handoff",
    "dismissAuto": "hides this card, keeps the choice",
    "openPrevious": "reopens the session before the clear in a new tab, to read; its automatic handoff stays off there"
  },
  "auto": {
    "countdown": "Context at {tokens} ({percent}%), handing off in {seconds} s",
    "seamCountdown": "Context at {tokens} ({percent}%), handing off at a break in {seconds} s",
    "midTurn": "The context holds {tokens} tokens ({percent}%), past the handoff mark. Finish the step you are on and start nothing new. Then call handoff_now with the next step in continue_with, and end your turn. Do this even in the middle of a task: the next session carries on from the handoff.",
    "nextStep": "Next step, as written before the clear:\n{note}",
    "cancelled": "The handoff Claude asked for was cancelled, so the context was NOT cleared. Carry on in this session and do not call handoff_now again for this break.",
    "recall": "From this chain's ledger, these entries may answer the message:",
    "archivedLine": "(archived, settled) ",
    "answered": "Asked: {question} | Answered: {answer}",
    "updating": "Context at {tokens} ({percent}%), updating the ledger before the handoff",
    "continue": "The context was cleared to make room. Continue the open task from this handoff.",
    "awaitWork": "The context was cleared to make room. Work started before the clear is still running: wait for its results and carry on from this handoff.",
    "noHandoff": "No handoff written yet, nothing was cleared",
    "inflight": "Still running from before the clear. Let them finish: each report arrives in this session on its own, and each can be read or stopped by its id. Do not resume or message an old agent for new work; start a fresh agent from a short handoff instead. Stop a leftover watch or monitor shell listed here once its agent ends:\n{list}",
    "openPrevious": "Open previous",
    "clearFailed": "Could not run /clear at the mark, nothing was sent",
    "updateFailed": "Could not update the ledger at the mark, nothing was cleared",
    "unextracted": "The last turns of the session before this one were not extracted into the ledger. Read them in its transcript: {path}",
    "carried": "Carried over: {goal}",
    "carriedNoGoal": "Carried over the earlier handoff",
    "fresh": "Fresh start",
    "toFresh": "Start fresh",
    "toCarry": "Carry in",
    "showAll": "Show all",
    "showLess": "Show less"
  },
  "window": {
    "continue": "The previous session handed off to this new one to make room. Continue the open task from this handoff.",
    "opened": "Opened {name} in a new tab",
    "waiting": "Waiting for the new tab to pick up the handoff",
    "notJoined": "The new tab did not pick up the handoff within 30 s, so this session keeps it",
    "handedOff": "Handed off to {name} in a new tab. This session stays open, close it when you are done",
    "reopened": "Reopened to read. {name} took the handoff in the other tab, so work done here does not reach it",
    "previousOpened": "Opened the previous session in a new tab",
    "previousFailed": "Could not open the previous session in a new tab: run claude --resume {id}",
    "next": "the next session",
    "stillWorking": "{name} already took the handoff, so work done here from now on is not in it. Tell it, or use Wrap up again",
    "title": "Handed off",
    "tipClose": "hides this card, this session stays open"
  },
  "link": "<-",
  "writingStage": "Writing handoff",
  "choice": {
    "handoff": "Handoff",
    "compact": "Compact",
    "auto": "Auto",
    "autoCompact": "Auto handoff"
  },
  "menu": {
    "hint": "pick one, or {close} to close",
    "close": "Close",
    "tipClose": "closes this menu, changes nothing"
  },
  "card": {
    "title": "pick what stays",
    "hint": "click a line to keep or drop it",
    "threads": "Threads",
    "also": "Also keep",
    "reading": "Reading the session",
    "noThreads": "No threads found, the whole session counts",
    "names": "Rename",
    "name": {
      "this": "this session",
      "next": "next session"
    },
    "topic": "topic, starts both names",
    "noNames": "No names proposed, nothing is renamed",
    "handoffFoot": "Writes a handoff of what stays, clears the chat and fills it into the prompt",
    "go": {
      "handoff": "Hand off",
      "compact": "Fill prompt"
    },
    "cancel": "Cancel"
  },
  "alsoKeep": {
    "files": "Files in play",
    "decisions": "Decisions",
    "tasks": "Open tasks",
    "errors": "Errors seen"
  },
  "cardOpened": "Pick what carries over above the prompt",
  "filledIn": "Handoff filled in, review it and press Enter",
  "compactFilled": "/compact filled in, review it and press Enter",
  "compactNotFilled": "Could not fill the prompt with /compact",
  "claudeWorking": "Claude is working, try again once it is idle",
  "claudeWorkingPill": "Claude is working, Wrap up is available once it is idle",
  "writing": "Writing the handoff",
  "startedWorking": "Claude started working, nothing was cleared",
  "clearFailed": "Could not run /clear, press Enter to clear and the handoff fills in after",
  "clearedNotFilled": "Cleared, but the handoff could not be filled in",
  "renameFailed": "Could not rename the session: type /rename {name}",
  "renameOldFailed": "Could not rename the earlier session: {name}",
  "forkFailures": {
    "nothingToFork": "Nothing to hand off yet, send a message first",
    "apiError": "The summary request failed",
    "emptyReply": "The model returned no handoff",
    "aborted": "The summary was interrupted"
  },
  "tipToast": {"label":"Dismiss","text":"hides this message"},
  "handoffNow": {
    "description": "Hands this session off to a fresh one at a natural break, before the context fills up: the chat is cleared and the next session starts from the ledger's handoff, so it keeps the goal, decisions, open tasks and files. Call it once, as the last thing in your turn, when a task has just finished, before a long wait (a build, a background agent, a scheduled wake-up), or when the work turns to a new topic. Do not call it in the middle of a task. The handoff runs after your turn ends, behind a 5 second countdown the user can cancel. continue_with is your own note for the next session: the very next step, the commands or files it needs, and anything you were about to do that the ledger may miss. It is refused below {seam} tokens of context.",
    "note": "The next step for the fresh session, in a few sentences: what to do first, the commands or files it needs, and what you were about to do.",
    "queued": "Handoff queued: a 5 second countdown starts when this turn ends, and the user can cancel it. End your turn now. Your note opens the next session.",
    "belowSeam": "Not handed off: the context holds {tokens} tokens, below the {seam} token mark for a handoff at a break. Keep working in this session.",
    "subagent": "Not handed off: only the main session can hand off.",
    "off": "Not handed off: the automatic handoff is off in mod-wrap-up's settings.",
    "handedOff": "Not handed off: this session already handed off to {name}."
  }
}
