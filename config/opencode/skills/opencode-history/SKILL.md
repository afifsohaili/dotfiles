---
name: opencode-history
description: Search past OpenCode conversations directly in the SQLite DB (~/.local/share/opencode/opencode.db) - sessions, user prompts, assistant output, tool calls, file edits. Use when the user asks "did we discuss X", "find the session about Y", "where did we change this file", "what did we decide about Z", or wants history from another project. The DB is tens of GB, so read the ground rules before querying.
---

# OpenCode history

The conversation store is a SQLite file. Query it with `sqlite3` in a shell. Inspect the schema yourself first; this file's shapes were verified on 2026-11-30 against OpenCode v2 and can drift.

## Where

- Live DB: `${XDG_DATA_HOME:-$HOME/.local/share}/opencode/opencode.db`
- WAL mode, written by the running server. Read-only connections do see current data.
- Legacy JSON tree (pre-DB sessions only): `.../opencode/storage/{session,message,part}/`
- At time of writing the file is **21 GB**. Assume every unfiltered scan is expensive.

## Ground rules

- Read-only: `sqlite3 -readonly "$DB" "..."`. Never write, `VACUUM`, or checkpoint the live file.
- Never query it from the OpenCode process or a plugin. A heavy in-process scan stalls the server; that is why the old `history-search` tool was removed. Shell out instead.
- Project columns, `LIMIT`, and short excerpts. Never `SELECT *` and never dump `data` wholesale.
- `LIMIT` does not stop a `LIKE` scan early. Filter on indexed columns first (`session_id`, `time_created`).
- Long query? Run it in the background and move on. Do not retry in a loop.
- Scratch copies go outside the repo; delete them when done.

## Step 1: orient

```sh
DB="${XDG_DATA_HOME:-$HOME/.local/share}/opencode/opencode.db"
sqlite3 -readonly "$DB" ".tables"
sqlite3 -readonly "$DB" ".schema session_v2" ".schema session_message" ".schema session_part"
```

Two generations live in the same file:

| Generation | Tables | Holds |
|---|---|---|
| Current (v2) | `session_v2`, `session_message`, `session_part` | everything since the v1→v2 cutover |
| Legacy (v1) | `session`, `message`, `part` | older history, frozen at the cutover |

Search both or you will miss half the history. `project` maps `project.id` to `worktree`.

## Data shapes

- `session_v2`: `id`, `project_id`, `title`, `directory`, `parent_id` (subagent sessions), `agent`, `model`, `time_created`, `time_updated`, `time_archived`.
- `session_message`: `id`, `session_id`, `type` (`user`, `assistant`, `system`, `synthetic`, `compaction`, `idle`, ...), `seq`, `time_created`, `data` JSON.
  - user: `{"text": "...", "files": [], "agents": []}`
  - assistant: `{"agent", "model", "content": [...]}` on older rows; newer rows leave `content` empty and put blocks in `session_part`.
- `session_part`: `message_id`, `session_id`, `ordinal`, `type` (`text`, `reasoning`, `tool`), `data` JSON.
  - text: `{"text": "..."}`
  - tool: `{"name": "read|write|edit|shell|...", "state": {"status", "input": {...}, "content": [...]}}`
  - file tools use `state.input.path` on v2. v1 parts used `state.input.filePath` and stored output in `state.output`.
- v1 only: `part.data.type = "patch"` carries `files: [...]`; message role lives in `message.data.role`.
- `blob` holds images and attachments. Never search it.

Timestamps are Unix **milliseconds**. `session_message(time_created)` is indexed globally; `session_part` is only indexed by session/message. `data` and `title` are not indexed anywhere.

## Step 2: scope

```sql
-- sessions in one repo, newest first
SELECT id, title, directory,
       datetime(time_updated/1000,'unixepoch','localtime') AS updated
FROM session_v2
WHERE directory LIKE '/Users/afifsohaili/Projects/dotfiles%'
  AND time_archived IS NULL
ORDER BY time_updated DESC
LIMIT 30;

-- project lookup
SELECT id, worktree, name FROM project WHERE worktree LIKE '%projexn%';
```

`parent_id` is set for subagent sessions. Exclude them unless the user wants subagent chatter.

## Step 3: query

Titles (one row per session, still a scan but cheap):

```sql
SELECT id, title, directory, time_updated
FROM session_v2
WHERE title LIKE '%truck%'
ORDER BY time_updated DESC
LIMIT 20;
```

User prompts (indexed time filter first):

```sql
SELECT s.title, datetime(m.time_created/1000,'unixepoch','localtime') AS at,
       substr(json_extract(m.data,'$.text'), 1, 300) AS prompt
FROM session_message m
JOIN session_v2 s ON s.id = m.session_id
WHERE m.type = 'user'
  AND m.time_created >= CAST(strftime('%s','now','-30 days') AS INTEGER) * 1000
  AND json_extract(m.data,'$.text') LIKE '%vertex%'
ORDER BY m.time_created DESC
LIMIT 40;
```

Any assistant output, both generations (covers `content` arrays and part text):

```sql
SELECT s.title, m.time_created, 'message' AS src,
       substr(m.data, 1, 400) AS excerpt
FROM session_message m
JOIN session_v2 s ON s.id = m.session_id
WHERE m.type = 'assistant'
  AND m.time_created >= CAST(strftime('%s','now','-14 days') AS INTEGER) * 1000
  AND m.data LIKE '%vertex%'
UNION ALL
SELECT s.title, p.time_created, 'part',
       substr(p.data, 1, 400)
FROM session_part p
JOIN session_v2 s ON s.id = p.session_id
WHERE p.type = 'text'
  AND p.time_created >= CAST(strftime('%s','now','-14 days') AS INTEGER) * 1000
  AND p.data LIKE '%vertex%'
ORDER BY 2 DESC
LIMIT 40;
```

Tool calls that touched a file (v2 shape; add the v1 branch below for old sessions):

```sql
SELECT s.title, p.time_created,
       json_extract(p.data,'$.name') AS tool,
       json_extract(p.data,'$.state.status') AS status,
       json_extract(p.data,'$.state.input.path') AS path
FROM session_part p
JOIN session_v2 s ON s.id = p.session_id
WHERE p.type = 'tool'
  AND json_extract(p.data,'$.name') IN ('write','edit')
  AND json_extract(p.data,'$.state.input.path') LIKE '%src/auth.ts%'
ORDER BY p.time_created DESC
LIMIT 40;
```

Legacy tool and patch rows:

```sql
SELECT s.title, p.time_created,
       json_extract(p.data,'$.tool') AS tool,
       json_extract(p.data,'$.state.input.filePath') AS path
FROM part p JOIN session s ON s.id = p.session_id
WHERE json_extract(p.data,'$.type') = 'tool'
  AND json_extract(p.data,'$.tool') IN ('write','edit')
  AND json_extract(p.data,'$.state.input.filePath') LIKE '%src/auth.ts%'
UNION ALL
SELECT s.title, p.time_created, NULL, j.value
FROM part p
JOIN session s ON s.id = p.session_id
JOIN json_each(json_extract(p.data,'$.files')) j
WHERE json_extract(p.data,'$.type') = 'patch'
  AND j.value LIKE '%src/auth.ts%'
ORDER BY 2 DESC
LIMIT 40;
```

One session, full timeline:

```sql
SELECT 'msg' AS kind, m.type AS label, m.time_created,
       substr(m.data, 1, 500) AS body
FROM session_message m
WHERE m.session_id = 'ses_...'
ORDER BY m.seq
LIMIT 200;
```

Multi-term AND (all terms somewhere in the session):

```sql
SELECT s.id, s.title, s.time_updated
FROM session_v2 s
JOIN session_message m ON m.session_id = s.id
WHERE s.directory LIKE '%/projexn%'
GROUP BY s.id
HAVING MAX(m.data LIKE '%truck%') = 1
   AND MAX(m.data LIKE '%vertex%') = 1
   AND MAX(m.data LIKE '%gemini%') = 1
ORDER BY s.time_updated DESC
LIMIT 20;
```

## When the live DB is too slow

Do not fight a 21 GB scan. Build a working copy with just the columns you need and the indexes the live schema lacks. Scope by project or date first.

```sh
DB="${XDG_DATA_HOME:-$HOME/.local/share}/opencode/opencode.db"
WORK="$(mktemp -d)/history.db"
CUTOFF=$(( $(date +%s) - 90*86400 ))

# Open the scratch DB as the main connection (writable), attach the live DB read-only.
sqlite3 "$WORK" <<SQL
ATTACH DATABASE 'file:$DB?mode=ro' AS src;
CREATE TABLE msgs AS
  SELECT m.id, m.session_id, m.type, m.time_created,
         json_extract(m.data,'\$.text') AS text, NULL AS part_text
  FROM src.session_message m
  WHERE m.time_created >= ${CUTOFF}000
  UNION ALL
  SELECT p.message_id, p.session_id, p.type, p.time_created,
         NULL, json_extract(p.data,'\$.text')
  FROM src.session_part p
  WHERE p.type = 'text' AND p.time_created >= ${CUTOFF}000;
CREATE INDEX msgs_session ON msgs(session_id, time_created);
CREATE VIRTUAL TABLE msgs_fts USING fts5(text, part_text, content='msgs', content_rowid='rowid');
INSERT INTO msgs_fts(text, part_text) SELECT text, part_text FROM msgs;
CREATE TABLE sessions AS
  SELECT id, title, directory, time_created, time_updated FROM src.session_v2;
CREATE INDEX sessions_time ON sessions(time_updated);
SQL

sqlite3 "$WORK" "
  SELECT s.title, datetime(m.time_created/1000,'unixepoch','localtime'),
         snippet(msgs_fts, 0, '[', ']', '...', 8) AS hit
  FROM msgs_fts f JOIN msgs m ON m.rowid = f.rowid
  JOIN sessions s ON s.id = m.session_id
  WHERE msgs_fts MATCH 'vertex'
  LIMIT 20;"
```

Notes:

- FTS5 gives real token search. The copy is only as large as the window you chose.
- Add v1 rows to the copy the same way (`session`/`message`/`part`) if the question predates the v2 cutover.
- Keep the scratch DB outside the repo and remove it when done.

## Report

- Cite session id, title, and local time for every hit.
- Quote a short excerpt; never paste a whole message.
- Say which source answered: live DB, scratch copy, or legacy `storage/` JSON.
- If nothing matched, say so and state the scope searched (project, date range, terms).
