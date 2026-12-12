import { Plugin } from "@opencode/plugin"
import {
  boardURL,
  errorText,
  getBoard,
  postOp,
  resolveProject,
  type Board,
  type Task,
} from "./api.ts"
import {
  columnOf,
  createBody,
  formatBoard,
  formatTask,
  nextTask,
  taskOf,
  toggleChecklist,
} from "./model.ts"

const projectSchema = {
  type: "object",
  properties: {
    project: {
      type: "string",
      description: "Project id or name. Defaults to the current session's board project.",
    },
  },
  additionalProperties: false,
} as const

const idSchema = {
  type: "object",
  properties: {
    id: { type: "string", description: "Ticket id, for example KB-12." },
    project: { type: "string", description: "Project id or name. Defaults to the current project." },
  },
  required: ["id"],
  additionalProperties: false,
} as const

function result(content: string, metadata?: Record<string, unknown>) {
  return { content, ...(metadata ? { metadata } : {}) }
}

async function load(args: { project?: string }, directory: string) {
  const project = await resolveProject(directory, args.project)
  const board = await getBoard(project.id)
  return { project, board }
}

function needTask(board: Board, id: string) {
  const task = taskOf(board, id)
  if (!task) throw new Error(`no ticket ${id} on ${board.project.id}`)
  return task
}

function targetColumn(board: Board, name: string) {
  const column = columnOf(board, name)
  if (!column) throw new Error(`no column "${name}" on ${board.project.id}`)
  return column
}

async function ensureAgent(projectID: string, board: Board) {
  if (board.members.some((member) => member.name === "opencode")) return
  await postOp(projectID, "save_members", [
    ...board.members.map((member) => ({ name: member.name, color: member.color, agent: member.agent })),
    { name: "opencode", color: "#6b8fff", agent: true },
  ])
}

export default Plugin.define({
  id: "kanban",
  async setup(ctx) {
    const directory = ctx.location?.directory ?? process.cwd()

    await ctx.tool.transform((editor) => {
      const add = (tool: Parameters<typeof editor.add>[0]) => editor.add(tool)

      add({
        name: "kanban_board",
        description:
          "Read the kanban board for the current project: columns, tickets, labels and members. Call this before creating or moving a ticket so ids and labels are current.",
        input: projectSchema as never,
        execute: async (input) => {
          try {
            const { project, board } = await load(input as { project?: string }, directory)
            const url = boardURL(project.id)
            return result(`${formatBoard(board)}\n\nBoard: ${url}`, {
              project: project.id,
              url,
              columns: board.columns.length,
              tasks: board.tasks.length,
            })
          } catch (error) {
            throw new Error(errorText(error))
          }
        },
      })

      add({
        name: "kanban_url",
        description:
          "Return the browser URL for the current project's kanban board. It uses the Tailscale serve URL when configured, otherwise localhost. Use it when the user asks to view or open the board. The URL already selects the project.",
        input: projectSchema as never,
        execute: async (input) => {
          try {
            const project = await resolveProject(directory, (input as { project?: string }).project)
            const url = boardURL(project.id)
            return result(`${project.name}: ${url}`, { project: project.id, url })
          } catch (error) {
            throw new Error(errorText(error))
          }
        },
      })

      add({
        name: "kanban_next",
        description:
          "Return the highest-priority open ticket. Prefers a ticket already in progress and assigned to opencode, then the most urgent unassigned ticket.",
        input: projectSchema as never,
        execute: async (input) => {
          try {
            const { board } = await load(input as { project?: string }, directory)
            const task = nextTask(board)
            if (!task) return result("No open tickets.")
            return result(formatTask(board, task), { id: task.id, column: task.column })
          } catch (error) {
            throw new Error(errorText(error))
          }
        },
      })

      add({
        name: "kanban_start",
        description:
          "Claim a ticket: assign it to opencode, move it to In Progress, and record the current OpenCode session on it.",
        input: idSchema as never,
        execute: async (input, toolCtx) => {
          try {
            const args = input as { id: string; project?: string }
            const { project, board } = await load(args, directory)
            const task = needTask(board, args.id)
            const doing = columnOf(board, "In Progress") ?? board.columns.find((column) => !column.role)
            if (!doing) throw new Error(`no working column on ${project.id}`)

            await ensureAgent(project.id, board)
            await postOp(project.id, "update_task", { id: task.id, assignee: "opencode" })
            await postOp(project.id, "move_task", { id: task.id, column: doing.id })
            await postOp(project.id, "add_comment", {
              id: task.id,
              text: `Started in OpenCode session ${toolCtx.sessionID}.`,
            })

            const refreshed = await getBoard(project.id)
            return result(formatTask(refreshed, needTask(refreshed, task.id)), { id: task.id })
          } catch (error) {
            throw new Error(errorText(error))
          }
        },
      })

      add({
        name: "kanban_progress",
        description:
          "Record progress on a ticket: tick or untick checklist items by text, and add an optional comment. Read the ticket first so the checklist text is exact.",
        input: {
          type: "object",
          properties: {
            id: { type: "string", description: "Ticket id, for example KB-12." },
            check: {
              type: "array",
              items: { type: "string" },
              description: "Checklist item text fragments to mark done.",
            },
            uncheck: {
              type: "array",
              items: { type: "string" },
              description: "Checklist item text fragments to mark not done.",
            },
            note: { type: "string", description: "Optional progress comment." },
            project: { type: "string", description: "Project id or name. Defaults to the current project." },
          },
          required: ["id"],
          additionalProperties: false,
        } as never,
        execute: async (input) => {
          try {
            const args = input as {
              id: string
              check?: string[]
              uncheck?: string[]
              note?: string
              project?: string
            }
            const { project, board } = await load(args, directory)
            const task = needTask(board, args.id)

            if (args.check?.length || args.uncheck?.length) {
              const checklist = toggleChecklist(task, args.check, args.uncheck)
              await postOp(project.id, "update_task", { id: task.id, checklist })
            }
            if (args.note?.trim()) {
              await postOp(project.id, "add_comment", { id: task.id, text: args.note.trim() })
            }

            const refreshed = await getBoard(project.id)
            return result(formatTask(refreshed, needTask(refreshed, task.id)), { id: task.id })
          } catch (error) {
            throw new Error(errorText(error))
          }
        },
      })

      add({
        name: "kanban_finish",
        description:
          "Move a ticket to Review, or to Done when done is true. Add a short summary comment describing what changed and how it was checked.",
        input: {
          type: "object",
          properties: {
            id: { type: "string", description: "Ticket id, for example KB-12." },
            summary: { type: "string", description: "Short summary of the work and its evidence." },
            done: { type: "boolean", description: "Move to Done instead of Review." },
            project: { type: "string", description: "Project id or name. Defaults to the current project." },
          },
          required: ["id", "summary"],
          additionalProperties: false,
        } as never,
        execute: async (input) => {
          try {
            const args = input as { id: string; summary: string; done?: boolean; project?: string }
            const { project, board } = await load(args, directory)
            const task = needTask(board, args.id)
            const target = args.done
              ? board.columns.find((column) => column.role === "done") ?? targetColumn(board, "Done")
              : targetColumn(board, "Review")

            await postOp(project.id, "move_task", { id: task.id, column: target.id })
            await postOp(project.id, "add_comment", {
              id: task.id,
              text: args.summary.trim(),
            })

            const refreshed = await getBoard(project.id)
            return result(formatTask(refreshed, needTask(refreshed, task.id)), {
              id: task.id,
              column: target.id,
            })
          } catch (error) {
            throw new Error(errorText(error))
          }
        },
      })

      add({
        name: "kanban_create",
        description:
          "Create a ticket. Labels must already exist on the board; read kanban_board first. Defaults to the board's start column and medium priority.",
        input: {
          type: "object",
          properties: {
            title: { type: "string", minLength: 1, description: "Short ticket title." },
            description: { type: "string", description: "Markdown body." },
            column: { type: "string", description: "Column id or name. Defaults to the board's start column." },
            priority: {
              type: "string",
              enum: ["urgent", "high", "medium", "low"],
              description: "Ticket priority. Defaults to medium.",
            },
            labels: {
              type: "array",
              items: { type: "string" },
              description: "Existing label names.",
            },
            checklist: {
              type: "array",
              items: { type: "string" },
              description: "Checklist item texts.",
            },
            project: { type: "string", description: "Project id or name. Defaults to the current project." },
          },
          required: ["title"],
          additionalProperties: false,
        } as never,
        execute: async (input) => {
          try {
            const args = input as {
              title: string
              description?: string
              column?: string
              priority?: string
              labels?: string[]
              checklist?: string[]
              project?: string
            }
            const { project, board } = await load(args, directory)
            const column = args.column
              ? targetColumn(board, args.column)
              : columnOf(board, board.settings.defaultCol) ?? board.columns[0]
            if (!column) throw new Error(`no columns on ${project.id}`)

            const task = await postOp<Task>(
              project.id,
              "create_task",
              createBody({
                title: args.title,
                description: args.description,
                column: column.id,
                priority: args.priority,
                labels: args.labels,
                checklist: args.checklist,
              }),
            )
            return result(formatTask(board, task), { id: task.id, column: task.column })
          } catch (error) {
            throw new Error(errorText(error))
          }
        },
      })
    })
  },
})
