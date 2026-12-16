---
name: session-handoff
description: Internal template for the wrap-up mod's handoff writer. The mod reads this file and runs it in a hidden fork; it is not meant to be invoked by the model.
disable-model-invocation: true
---

# session-handoff

Write one message that the next session reads first, with no other context. The reader is a fresh model, not a stakeholder.

## Hard cap

At most 400 words in total. A run may state a lower or higher cap; that number replaces this one. Cut detail before you cut a section. Never exceed the cap.

## Rules

1. Reply with the message only. No preface, no closing remark, no code fence around it. Do not call tools and do not write files.
2. Synthesize from this conversation. Do not search the filesystem or run git. Report only what happened here.
3. Use absolute paths. Relative paths break in the next session. A branch name, repo name or relative path such as `src/cli.py` never stands alone: put the repo's absolute path beside it.
4. Never invent state. A section with nothing to say reads `none`.
5. Name background processes by id, with the command that stops them.
6. Terse tone. No retrospective, no praise, no advice beyond the next step.

## Template

Continuing from a previous session. Read this, then act on "Next step".

**Goal:** one or two sentences on what the user is trying to achieve.

**Standing instructions:** the user's scope and permissions that outlive one answer, in their words ("continue until ported", "no approval between phases", "just post it"). Keep them apart from the open question, and say the new session may not ask permission to do what they already grant. `none` when there are none.

**Decisions:** bullets of choices already made and why, so the next session does not reopen them. Leave this section out when the run says the ledger carries decisions.

**Current state:** what works, what is broken, what is half done.

**Files touched:** absolute path, then a few words on the change. Mark each file written or edited but never run, opened or tested as `unrun`, and say what runs it. A script that exists but was never run is the easiest thing for the next session to miss.

**Run state:** the absolute path and branch of every repo or folder the work happens in, then absolute paths of any plan, progress, ledger or checklist file this session works from, plus any id needed to resume it and the command that restarts what runs. When the run names this session's ledger file, list it first. `none` when there is no such file.

**Open tasks:** bullets, in priority order. Leave this section out when the run says the ledger carries open tasks; spend those words on current state, run state and what is mid-flight.

**Waiting on the user:** for every pick board, question or external job the session is waiting on, give the absolute path of the file where the answer will land (for example `picks.json`) and the command that reopens it. The next session reads that file first, because the wake-up message may never arrive. `none` when nothing is pending.

**Unfinished gates runs:** when the session works from an /execute gates run, give its session id and the `--adopt` command. Adopting it is the first command of the new session, before the next step. `none` otherwise.

**Active skills:** the name of every skill the session works under, comma-separated and without a slash (`show-me, tidy`), so the next session rereads each SKILL.md in full before acting. The `skill-reread` hook reads this line. `none` when no skill is active.

**Next step:** the single action to take first. When it is "wait for the user", it comes after reading the file named under "Waiting on the user".
