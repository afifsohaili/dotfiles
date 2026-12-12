/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui"
import type { Context } from "@opencode/plugin/tui/context"
import { For, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import {
  errorText,
  getBoard,
  listProjects,
  postOp,
  resolveProject,
  type Board,
  type Task,
} from "./api.ts"
import { createBody, groupBoard, type ColumnGroup } from "./model.ts"

function clip(value: string, width: number) {
  if (width <= 1) return ""
  return value.length > width ? `${value.slice(0, width - 1)}…` : value
}

function Detail(props: { task: Task; board: Board; theme: Context["theme"] }) {
  const theme = props.theme
  return (
    <box
      flexDirection="column"
      height={12}
      border={["top"]}
      borderColor={theme.text.muted}
      paddingLeft={1}
      paddingRight={1}
    >
      <text fg={theme.text.base} attributes={1}>
        {props.task.id}  {props.task.title}
      </text>
      <text fg={theme.text.muted}>
        {props.task.priority}
        {props.task.assignee ? `  @${props.task.assignee}` : ""}
        {props.task.labels.length ? `  #${props.task.labels.join(" #")}` : ""}
      </text>
      <scrollbox flexGrow={1}>
        <text fg={theme.text.base}>{props.task.description.trim() || "(no description)"}</text>
        <For each={props.task.checklist}>
          {(item) => <text fg={item.done ? theme.text.muted : theme.text.base}>[{item.done ? "x" : " "}] {item.text}</text>}
        </For>
        <For each={props.task.comments}>
          {(comment) => <text fg={theme.text.muted}>{comment.who}: {comment.text}</text>}
        </For>
      </scrollbox>
    </box>
  )
}

function Board(props: { ctx: Context; directory: string; width: number; focused: boolean; close: () => void }) {
  const theme = props.ctx.theme
  const [board, setBoard] = createSignal<Board>()
  const [error, setError] = createSignal<string>()
  const [busy, setBusy] = createSignal(false)
  const [column, setColumn] = createSignal(0)
  const [selected, setSelected] = createSignal(0)
  const [detail, setDetail] = createSignal(false)
  const [override, setOverride] = createSignal<string>()
  const [dialogOpen, setDialogOpen] = createSignal(false)
  let timer: ReturnType<typeof setInterval> | undefined
  let initialized = false

  const groups = createMemo(() => {
    const current = board()
    return current ? groupBoard(current) : []
  })

  const current = createMemo(() => {
    const all = groups()
    if (all.length === 0) return undefined
    return all[Math.min(column(), all.length - 1)]
  })

  const currentTask = createMemo(() => {
    const group = current()
    if (!group || group.tasks.length === 0) return undefined
    return group.tasks[Math.min(selected(), group.tasks.length - 1)]
  })

  async function refresh() {
    try {
      const project = await resolveProject(props.directory, override())
      const next = await getBoard(project.id)
      setBoard(next)
      setError(undefined)
      if (!initialized) {
        initialized = true
        const index = next.columns.findIndex((item) => item.id === next.settings.defaultCol)
        if (index >= 0) setColumn(index)
      }
      setColumn((value) => Math.min(value, Math.max(0, next.columns.length - 1)))
      setSelected((value) => Math.min(value, Math.max(0, (current()?.tasks.length ?? 1) - 1)))
    } catch (cause) {
      setError(errorText(cause))
    }
  }

  async function withDialog<T>(work: () => Promise<T>) {
    setDialogOpen(true)
    try {
      return await work()
    } finally {
      setDialogOpen(false)
    }
  }

  async function act(work: () => Promise<unknown>) {
    setBusy(true)
    try {
      await work()
      setError(undefined)
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
    await refresh()
  }

  function stepColumn(delta: number) {
    const all = groups()
    if (all.length === 0) return
    setColumn((value) => (value + delta + all.length) % all.length)
    setSelected(0)
    setDetail(false)
  }

  function stepCard(delta: number) {
    const group = current()
    if (!group || group.tasks.length === 0) return
    setSelected((value) => (value + delta + group.tasks.length) % group.tasks.length)
  }

  async function moveTicket() {
    const task = currentTask()
    const data = board()
    if (!task || !data) return
    const target = await withDialog(() =>
      props.ctx.ui.dialog.select({
        title: `Move ${task.id}`,
        current: task.column,
        options: data.columns.map((item) => ({
          title: item.name,
          value: item.id,
          description: item.role ? `role: ${item.role}` : undefined,
        })),
      }),
    )
    if (!target || target === task.column) return
    await act(() => postOp(data.project.id, "move_task", { id: task.id, column: target }))
  }

  async function newTicket() {
    const data = board()
    const group = current()
    const title = await withDialog(() =>
      props.ctx.ui.dialog.prompt({
        title: "New ticket",
        placeholder: "Short title",
      }),
    )
    if (!title?.trim() || !data) return
    await act(() =>
      postOp(
        data.project.id,
        "create_task",
        createBody({
          title: title.trim(),
          column: group?.column.id,
        }),
      ),
    )
  }

  async function pickProject() {
    const projects = await listProjects()
    const id = await withDialog(() =>
      props.ctx.ui.dialog.select({
        title: "Kanban project",
        current: override() ?? board()?.project.id,
        options: projects.map((project) => ({
          title: project.name,
          value: project.id,
          description: project.dir,
        })),
      }),
    )
    if (!id) return
    setOverride(id)
    setColumn(0)
    setSelected(0)
    await refresh()
  }

  props.ctx.keymap.layer(() => ({
    mode: "global",
    enabled: () => props.focused && !dialogOpen(),
    priority: 10,
    commands: [
      { id: "kanban.column.left", title: "Previous column", bind: "h", run: () => stepColumn(-1) },
      { id: "kanban.column.left.arrow", bind: "left", run: () => stepColumn(-1) },
      { id: "kanban.column.right", title: "Next column", bind: "l", run: () => stepColumn(1) },
      { id: "kanban.column.right.arrow", bind: "right", run: () => stepColumn(1) },
      { id: "kanban.card.up", title: "Previous ticket", bind: "k", run: () => stepCard(-1) },
      { id: "kanban.card.up.arrow", bind: "up", run: () => stepCard(-1) },
      { id: "kanban.card.down", title: "Next ticket", bind: "j", run: () => stepCard(1) },
      { id: "kanban.card.down.arrow", bind: "down", run: () => stepCard(1) },
      { id: "kanban.move", title: "Move ticket", bind: "m", run: moveTicket },
      { id: "kanban.new", title: "New ticket", bind: "n", run: newTicket },
      { id: "kanban.detail", title: "Toggle details", bind: "return", run: () => setDetail((value) => !value) },
      { id: "kanban.detail.enter", bind: "enter", run: () => setDetail((value) => !value) },
      { id: "kanban.detail.d", title: "Toggle details", bind: "d", run: () => setDetail((value) => !value) },
      { id: "kanban.project", title: "Pick project", bind: "p", run: pickProject },
      { id: "kanban.refresh", title: "Refresh board", bind: "r", run: refresh },
      { id: "kanban.close", title: "Close board", bind: "escape", run: () => props.close() },
    ],
  }))

  onMount(() => {
    void refresh()
    timer = setInterval(() => void refresh(), 5000)
  })

  onCleanup(() => {
    if (timer) clearInterval(timer)
  })

  const columnWidth = createMemo(() => {
    const count = Math.max(1, groups().length)
    return Math.max(16, Math.floor((props.width - 2) / count))
  })

  return (
    <box flexDirection="column" width="100%" height="100%" backgroundColor={theme.background.base}>
      <box flexDirection="row" justifyContent="space-between" paddingLeft={1} paddingRight={1}>
        <text fg={theme.text.base} attributes={1}>
          kanban / {board()?.project.name ?? "…"}
        </text>
        <text fg={error() ? theme.text.feedback.error.base : theme.text.muted}>
          {busy() ? "syncing…" : error() ? "offline" : "live"}{detail() ? " · detail" : ""}
        </text>
      </box>

      <Show when={error()}>
        <text fg={theme.text.feedback.error.base} paddingLeft={1}>
          {error()}
        </text>
      </Show>

      <Show
        when={board()}
        fallback={
          <text fg={theme.text.muted} paddingLeft={1}>
            Loading board…
          </text>
        }
      >
        <box flexDirection="row" flexGrow={1} paddingLeft={1} paddingRight={1} gap={1}>
          <For each={groups()}>
            {(group: ColumnGroup, index) => (
              <box
                flexDirection="column"
                width={columnWidth()}
                flexShrink={1}
                backgroundColor={index() === column() ? theme.background.raised.base : undefined}
              >
                <text
                  fg={index() === column() ? theme.text.base : theme.text.muted}
                  attributes={index() === column() ? 1 : 0}
                >
                  {clip(
                    `${index() === column() ? ">" : " "} ${group.column.name} (${group.tasks.length})`,
                    columnWidth() - 1,
                  )}
                </text>
                <For each={group.tasks}>
                  {(task, taskIndex) => (
                    <box
                      flexDirection="column"
                      paddingLeft={1}
                      paddingRight={1}
                      backgroundColor={
                        index() === column() && taskIndex() === selected()
                          ? theme.background.raised.base
                          : undefined
                      }
                    >
                      <text
                        fg={index() === column() && taskIndex() === selected() ? theme.text.base : theme.text.muted}
                        attributes={index() === column() && taskIndex() === selected() ? 1 : 0}
                      >
                        {clip(
                          `${index() === column() && taskIndex() === selected() ? ">" : " "} ${task.id} ${task.title}`,
                          columnWidth() - 2,
                        )}
                      </text>
                      <text fg={theme.text.muted}>
                        {clip(
                          `${task.priority}${task.assignee ? ` @${task.assignee}` : ""}${task.labels.length ? ` #${task.labels.join(",")}` : ""}`,
                          columnWidth() - 2,
                        )}
                      </text>
                    </box>
                  )}
                </For>
              </box>
            )}
          </For>
        </box>

        <Show when={detail() && currentTask()}>
          <Detail task={currentTask()!} board={board()!} theme={theme} />
        </Show>
      </Show>

      <box paddingLeft={1} paddingRight={1}>
        <text fg={theme.text.muted}>
          h/l column  j/k card  m move  n new  enter detail  p project  r refresh  esc close
        </text>
      </box>
    </box>
  )
}

function RouteBoard(props: { ctx: Context; directory: string }) {
  const [width, setWidth] = createSignal(props.ctx.renderer.width)
  const onResize = () => setWidth(props.ctx.renderer.width)
  props.ctx.renderer.on("resize", onResize)
  onCleanup(() => props.ctx.renderer.off("resize", onResize))

  return (
    <Board
      ctx={props.ctx}
      directory={props.directory}
      width={width()}
      focused={true}
      close={() => props.ctx.ui.router.navigate({ type: "home" })}
    />
  )
}

export default Plugin.define({
  id: "kanban.tui",
  setup(ctx) {
    const directory = ctx.location?.directory ?? ctx.data.location.default().directory

    ctx.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "kanban.open",
          title: "Open kanban board",
          group: "Kanban",
          slash: { name: "board" },
          palette: true,
          run: () => {
            ctx.ui.router.navigate({ type: "plugin", name: "kanban.board" })
          },
        },
      ],
    }))

    const disposeRoute = ctx.ui.router.register({
      name: "kanban.board",
      render: () => <RouteBoard ctx={ctx} directory={directory} />,
    })

    const disposePanel = ctx.ui.slot({
      append: "session.panel",
      render: (panel) => (
        <Show when={panel.name === "kanban.board"}>
          <Board
            ctx={ctx}
            directory={directory}
            width={panel.width}
            focused={panel.focused}
            close={panel.close}
          />
        </Show>
      ),
    })

    return () => {
      disposeRoute()
      disposePanel()
    }
  },
})
