import { describe, expect, test } from "bun:test"
import type { Board, Task } from "../src/api.ts"
import {
  columnOf,
  createBody,
  formatBoard,
  groupBoard,
  nextTask,
  taskOf,
  toggleChecklist,
} from "../src/model.ts"

const task = (input: Partial<Task> & Pick<Task, "id" | "title" | "column" | "pos">): Task => ({
  description: "",
  priority: "medium",
  labels: [],
  checklist: [],
  comments: [],
  created: 0,
  updated: 0,
  ...input,
})

const board: Board = {
  project: { id: "demo", name: "demo", dir: "/work/demo", created: 0 },
  settings: {
    board: "demo",
    prefix: "KB",
    defaultCol: "todo",
    defaultAssignee: "",
    archiveDays: 0,
    me: "me",
  },
  columns: [
    { id: "closed", name: "Not planned", color: "", role: "closed" },
    { id: "todo", name: "Todo", color: "" },
    { id: "doing", name: "In Progress", color: "" },
    { id: "review", name: "Review", color: "" },
    { id: "done", name: "Done", color: "", role: "done" },
  ],
  members: [],
  labels: [],
  priorities: ["urgent", "high", "medium", "low"],
  tasks: [
    task({ id: "KB-1", title: "Urgent todo", column: "todo", priority: "urgent", pos: 2 }),
    task({ id: "KB-2", title: "High todo", column: "todo", priority: "high", pos: 1 }),
    task({ id: "KB-3", title: "Already doing", column: "doing", assignee: "opencode", pos: 0 }),
    task({ id: "KB-4", title: "Finished", column: "done", pos: 0 }),
    task({
      id: "KB-5",
      title: "Checklist",
      column: "todo",
      priority: "low",
      pos: 3,
      checklist: [
        { text: "Write tests", done: false },
        { text: "Add docs", done: false },
        { text: "Ship release", done: true },
      ],
    }),
  ],
  events: [],
}

describe("groupBoard", () => {
  test("groups tasks by column and keeps position order", () => {
    const groups = groupBoard(board)
    expect(groups.map((group) => group.column.id)).toEqual(["closed", "todo", "doing", "review", "done"])
    expect(groups[1].tasks.map((item) => item.id)).toEqual(["KB-2", "KB-1", "KB-5"])
    expect(groups[4].tasks.map((item) => item.id)).toEqual(["KB-4"])
  })
})

describe("columnOf", () => {
  test("matches id and display name, case insensitively", () => {
    expect(columnOf(board, "doing")?.name).toBe("In Progress")
    expect(columnOf(board, "in progress")?.id).toBe("doing")
    expect(columnOf(board, "missing")).toBeUndefined()
  })
})

describe("taskOf", () => {
  test("matches a ticket id case insensitively", () => {
    expect(taskOf(board, "kb-3")?.title).toBe("Already doing")
    expect(taskOf(board, "KB-99")).toBeUndefined()
  })
})

describe("nextTask", () => {
  test("prefers the ticket already in progress and assigned to opencode", () => {
    expect(nextTask(board)?.id).toBe("KB-3")
  })

  test("falls back to the most urgent unassigned open ticket", () => {
    const withoutDoing = { ...board, tasks: board.tasks.filter((item) => item.column !== "doing") }
    expect(nextTask(withoutDoing)?.id).toBe("KB-1")
  })

  test("does not pick a review ticket just because it is assigned to opencode", () => {
    const review = task({
      id: "KB-6",
      title: "Waiting for review",
      column: "review",
      assignee: "opencode",
      priority: "urgent",
      pos: 0,
    })
    const withoutDoing = {
      ...board,
      tasks: [...board.tasks.filter((item) => item.column !== "doing"), review],
    }
    expect(nextTask(withoutDoing)?.id).toBe("KB-1")
  })

  test("skips done, closed and human-only tickets", () => {
    const onlyHuman = {
      ...board,
      tasks: [task({ id: "KB-9", title: "Human", column: "todo", priority: "urgent", pos: 0, human: true })],
    }
    expect(nextTask(onlyHuman)).toBeUndefined()
  })
})

describe("toggleChecklist", () => {
  test("checks and unchecks one matching item", () => {
    const current = taskOf(board, "KB-5")!
    const checked = toggleChecklist(current, ["tests"], ["release"])
    expect(checked[0].done).toBe(true)
    expect(checked[1].done).toBe(false)
    expect(checked[2].done).toBe(false)
  })

  test("throws when no item matches", () => {
    expect(() => toggleChecklist(taskOf(board, "KB-5")!, ["missing"], [])).toThrow(
      'KB-5 has no checklist item matching "missing"',
    )
  })

  test("throws when several items match", () => {
    const current = taskOf(board, "KB-5")!
    const ambiguous = {
      ...current,
      checklist: [
        { text: "Write tests", done: false },
        { text: "Write tests again", done: false },
      ],
    }
    expect(() => toggleChecklist(ambiguous, ["tests"], [])).toThrow(
      'KB-5 has several checklist items matching "tests"',
    )
  })
})

describe("formatBoard", () => {
  test("names the project, columns and ticket ids", () => {
    const text = formatBoard(board)
    expect(text).toContain("demo (KB) — 4 open of 5")
    expect(text).toContain("Todo (3)")
    expect(text).toContain("KB-1  [urgent]  Urgent todo")
  })
})

describe("createBody", () => {
  test("turns checklist text into unchecked items", () => {
    expect(
      createBody({ title: "New", description: "Body", column: "todo", labels: ["feature"], checklist: ["One"] }),
    ).toEqual({
      title: "New",
      description: "Body",
      column: "todo",
      priority: "medium",
      labels: ["feature"],
      checklist: ["One"],
      assignee: undefined,
    })
  })
})
