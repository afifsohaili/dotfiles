import fs from "node:fs"
import path from "node:path"

export const DEFAULT_BASE_URL = "http://127.0.0.1:7777"

export interface Project {
  id: string
  name: string
  dir: string
  created: number
  open?: number
  total?: number
}

export interface Check {
  text: string
  done: boolean
}

export interface Comment {
  id: number
  who: string
  text: string
  t: number
  replyTo?: number
  resolved?: boolean
}

export interface Task {
  id: string
  title: string
  description: string
  column: string
  priority: string
  assignee?: string
  due?: string
  link?: string
  human?: boolean
  parent?: string
  labels: string[]
  checklist: Check[]
  comments: Comment[]
  pos: number
  created: number
  updated: number
}

export interface Column {
  id: string
  name: string
  color: string
  wip?: number
  role?: string
}

export interface Member {
  name: string
  color: string
  agent?: boolean
}

export interface Label {
  name: string
  color: string
  tasks: number
}

export interface BoardSettings {
  board: string
  prefix: string
  defaultCol: string
  defaultAssignee: string
  archiveDays: number
  me: string
}

export interface Board {
  project: Project
  settings: BoardSettings
  columns: Column[]
  members: Member[]
  labels: Label[]
  priorities: string[]
  tasks: Task[]
  events: unknown[]
}

export class KanbanError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "KanbanError"
  }
}

let fetchFn: typeof fetch = fetch

export function setKanbanFetch(fn: typeof fetch) {
  fetchFn = fn
}

export function resetKanbanFetch() {
  fetchFn = fetch
}

function baseUrl() {
  return process.env.AGENT_KANBAN_URL?.replace(/\/+$/, "") || DEFAULT_BASE_URL
}

async function request<T>(route: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetchFn(`${baseUrl()}${route}`, {
      ...init,
      signal: AbortSignal.timeout(10_000),
    })
  } catch (error) {
    throw new KanbanError(
      `agent-kanban is not reachable at ${baseUrl()}. Start it with: systemctl --user start agent-kanban.service`,
    )
  }

  if (!response.ok) {
    const body = await response.text()
    let message = body
    try {
      const parsed = JSON.parse(body) as { error?: unknown }
      if (typeof parsed.error === "string") message = parsed.error
    } catch {
      // Keep the raw body when it is not JSON.
    }
    throw new KanbanError(`agent-kanban ${response.status}: ${message}`)
  }

  return (await response.json()) as T
}

function real(value: string) {
  try {
    return fs.realpathSync.native(value)
  } catch {
    return path.resolve(value)
  }
}

function isInside(directory: string, candidate: string) {
  const relative = path.relative(directory, candidate)
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

export async function listProjects(): Promise<Project[]> {
  const result = await request<{ projects: Project[] }>("/api/projects")
  return result.projects
}

export async function resolveProject(directory: string, requested?: string): Promise<Project> {
  const projects = await listProjects()
  if (requested) {
    const named = projects.find(
      (project) => project.id === requested || project.name.toLowerCase() === requested.toLowerCase(),
    )
    if (!named) throw new KanbanError(`unknown kanban project "${requested}"`)
    return named
  }

  const target = real(directory)
  const matches = projects
    .map((project) => ({ project, directory: real(project.dir) }))
    .filter(({ directory }) => isInside(directory, target))
    .sort((left, right) => right.directory.length - left.directory.length)

  if (matches[0]) return matches[0].project

  const name = path.basename(target) || "project"
  return request<Project>("/api/projects/add", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, dir: target }),
  })
}

export async function getBoard(projectID: string): Promise<Board> {
  return request<Board>(`/api/p/${encodeURIComponent(projectID)}/board`)
}

export async function postOp<T = unknown>(projectID: string, operation: string, body: unknown): Promise<T> {
  return request<T>(`/api/p/${encodeURIComponent(projectID)}/${operation}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

export function boardURL(projectID: string) {
  return `${baseUrl()}/#${encodeURIComponent(projectID)}`
}

export function errorText(error: unknown) {
  if (error instanceof KanbanError) return error.message
  if (error instanceof Error) return error.message
  return String(error)
}
