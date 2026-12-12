import type { Board, Check, Column, Task } from "./api.ts"

const priorityOrder = ["urgent", "high", "medium", "low"]

export interface ColumnGroup {
  column: Column
  tasks: Task[]
}

export function groupBoard(board: Board): ColumnGroup[] {
  return board.columns.map((column) => ({
    column,
    tasks: board.tasks.filter((task) => task.column === column.id).sort((left, right) => left.pos - right.pos),
  }))
}

export function columnOf(board: Board, value: string): Column | undefined {
  const needle = value.trim().toLowerCase()
  return (
    board.columns.find((column) => column.id.toLowerCase() === needle) ??
    board.columns.find((column) => column.name.toLowerCase() === needle)
  )
}

export function taskOf(board: Board, id: string): Task | undefined {
  return board.tasks.find((task) => task.id.toLowerCase() === id.trim().toLowerCase())
}

export function priorityRank(priority: string) {
  const index = priorityOrder.indexOf(priority.toLowerCase())
  return index === -1 ? priorityOrder.length : index
}

export function nextTask(board: Board, assignee = "opencode"): Task | undefined {
  const doingColumn =
    board.columns.find((column) => column.id === "doing") ??
    board.columns.find((column) => column.name.toLowerCase() === "in progress")
  const doing = doingColumn
    ? board.tasks.find(
        (task) => task.column === doingColumn.id && task.assignee?.toLowerCase() === assignee,
      )
    : undefined
  if (doing) return doing

  return board.tasks
    .filter((task) => isOpen(board, task) && !task.human && !task.assignee)
    .sort((left, right) => {
      const priority = priorityRank(left.priority) - priorityRank(right.priority)
      if (priority !== 0) return priority
      const due = (left.due || "9999-99-99").localeCompare(right.due || "9999-99-99")
      if (due !== 0) return due
      return left.pos - right.pos
    })[0]
}

export function isOpen(board: Board, task: Task) {
  const column = board.columns.find((candidate) => candidate.id === task.column)
  return !column || (column.role !== "done" && column.role !== "closed")
}

export function taskLine(task: Task) {
  const labels = task.labels.length ? `  #${task.labels.join(" #")}` : ""
  const assignee = task.assignee ? `  @${task.assignee}` : ""
  return `${task.id}  [${task.priority}]  ${task.title}${assignee}${labels}`
}

export function formatBoard(board: Board) {
  const open = board.tasks.filter((task) => isOpen(board, task)).length
  const lines = [`${board.project.name} (${board.settings.prefix}) — ${open} open of ${board.tasks.length}`]
  for (const group of groupBoard(board)) {
    lines.push("", `${group.column.name} (${group.tasks.length})`)
    if (group.tasks.length === 0) lines.push("  —")
    for (const task of group.tasks) lines.push(`  ${taskLine(task)}`)
  }
  return lines.join("\n")
}

export function formatTask(board: Board, task: Task) {
  const column = board.columns.find((candidate) => candidate.id === task.column)
  const lines = [
    `${task.id}  ${task.title}`,
    `column: ${column?.name ?? task.column}  priority: ${task.priority}  assignee: ${task.assignee || "-"}`,
  ]
  if (task.due) lines.push(`due: ${task.due}`)
  if (task.link) lines.push(`link: ${task.link}`)
  if (task.labels.length) lines.push(`labels: ${task.labels.join(", ")}`)
  if (task.description.trim()) lines.push("", "description:", task.description.trim())
  if (task.checklist.length) {
    lines.push("", "checklist:")
    for (const item of task.checklist) lines.push(`  [${item.done ? "x" : " "}] ${item.text}`)
  }
  if (task.comments.length) {
    lines.push("", "comments:")
    for (const comment of task.comments) lines.push(`  ${comment.who}: ${comment.text}`)
  }
  return lines.join("\n")
}

export function toggleChecklist(task: Task, check: string[] = [], uncheck: string[] = []): Check[] {
  const next = task.checklist.map((item) => ({ ...item }))
  for (const text of check) setCheck(next, task, text, true)
  for (const text of uncheck) setCheck(next, task, text, false)
  return next
}

function setCheck(list: Check[], task: Task, needle: string, done: boolean) {
  const target = needle.trim().toLowerCase()
  const matches = list.filter((item) => item.text.toLowerCase().includes(target))
  if (matches.length === 0) throw new Error(`${task.id} has no checklist item matching "${needle}"`)
  if (matches.length > 1) throw new Error(`${task.id} has several checklist items matching "${needle}"`)
  matches[0].done = done
}

export function createBody(input: {
  title: string
  description?: string
  column?: string
  priority?: string
  labels?: string[]
  checklist?: string[]
  assignee?: string
}) {
  return {
    title: input.title,
    description: input.description ?? "",
    column: input.column,
    priority: input.priority ?? "medium",
    labels: input.labels,
    checklist: input.checklist,
    assignee: input.assignee,
  }
}
