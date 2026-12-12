---
name: kanban
description: Work tickets on the local agent-kanban board. Use when the user asks for the board, next task, ticket workflow, or when work should be tracked as a ticket instead of an ad-hoc session.
---

# Kanban

The board is the ticket system of record. Sessions are linked by the start comment, not stored on the card.

## Loop

1. `kanban_board` reads columns, tickets, labels, and members. Call it before creating a ticket or using a label.
2. `kanban_next` returns the highest-priority open ticket. It prefers a ticket already in progress and assigned to `opencode`.
3. `kanban_start` assigns the ticket to `opencode`, moves it to In Progress, and records the session id.
4. `kanban_progress` ticks or unticks checklist items by text and adds a progress comment. Read the ticket first so the text is exact.
5. `kanban_finish` moves the ticket to Review, or to Done with `done: true`, and records the summary.

## Rules

- One ticket at a time unless the user asks for parallel work.
- Read `kanban_board` before `kanban_create`; labels must already exist.
- Tick a checklist item only when the work is actually done. Never tick a whole list at the end.
- Put evidence in `kanban_finish.summary`: tests run, commands, PR or file paths.
- Create a ticket only when the user asks, or after they approve a plan.
- For multi-step work, propose a ticket instead of creating one silently.
- Do not create a ticket for a single trivial edit.
- A card is not a session. If the user wants a separate session, create one and start it from the card's description.
- If a tool reports `agent-kanban is not reachable`, start the backend: Linux `systemctl --user start agent-kanban.service`; macOS `agent-kanban serve --addr 127.0.0.1:7777`.

## View the board

- TUI: `/board` from any session, or the Kanban command in the palette.
- Browser: call `kanban_url`. It returns the Tailscale URL when `tailscale serve` is configured, otherwise localhost.
- Desktop: paste that URL into the browser panel. It works over the tailnet.
- Open it for the user: Linux `xdg-open <url>`; macOS `open <url>`.
