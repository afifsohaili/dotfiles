import fs from "node:fs"
import os from "node:os"
import path from "node:path"

export type NtfyConfig = {
  topic?: string
  server: string
  token?: string
  serverURL?: string
  key: string
}

export function ntfyConfig(env: NodeJS.ProcessEnv = process.env): NtfyConfig {
  const serverURL = env.OPENCODE_NTFY_URL?.replace(/\/+$/, "")
  return {
    topic: env.OPENCODE_NTFY_TOPIC,
    server: (env.OPENCODE_NTFY_SERVER ?? "https://ntfy.sh").replace(/\/+$/, ""),
    token: env.OPENCODE_NTFY_TOKEN,
    serverURL,
    key: serverURL ? Buffer.from(serverURL).toString("base64url") : "",
  }
}

export function clickURL(config: NtfyConfig, sessionID: string | undefined): string | undefined {
  return config.serverURL && sessionID
    ? `${config.serverURL}/server/${config.key}/session/${sessionID}`
    : undefined
}

export function eventKey(event: {
  id?: string
  type: string
  created?: number
  data?: unknown
}): string {
  if (event.id) return event.id
  const sessionID = (event.data as { sessionID?: string } | undefined)?.sessionID
  return [event.type, event.created ?? 0, sessionID ?? "global"].join("-")
}

const CLAIM_TTL_MS = 7 * 24 * 60 * 60 * 1000
const cleaned = new Set<string>()

function stateRoot(): string {
  return process.env.XDG_STATE_HOME
    ? path.join(process.env.XDG_STATE_HOME, "opencode")
    : path.join(os.homedir(), ".local", "state", "opencode")
}

function clean(directory: string): void {
  if (cleaned.has(directory)) return
  cleaned.add(directory)
  const now = Date.now()
  try {
    for (const name of fs.readdirSync(directory)) {
      const file = path.join(directory, name)
      try {
        if (now - fs.statSync(file).mtimeMs > CLAIM_TTL_MS) fs.unlinkSync(file)
      } catch {}
    }
  } catch {}
}

export function claimEvent(input: {
  eventID: string
  namespace: string
  root?: string
}): boolean {
  const directory = path.join(input.root ?? stateRoot(), "ntfy", input.namespace)
  try {
    fs.mkdirSync(directory, { recursive: true })
    clean(directory)
    fs.writeFileSync(path.join(directory, encodeURIComponent(input.eventID)), String(Date.now()), {
      flag: "wx",
    })
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false
    console.warn("[ntfy] claim failed:", error)
    return false
  }
}

export type NtfyMessage = {
  title: string
  body: string
  priority?: string
  tags?: string
  click?: string
  config?: NtfyConfig
}

export async function sendNtfy(input: NtfyMessage): Promise<void> {
  const config = input.config ?? ntfyConfig()
  if (!config.topic) return
  try {
    await fetch(`${config.server}/${config.topic}`, {
      method: "POST",
      body: input.body,
      headers: {
        ...(config.token ? { Authorization: `Bearer ${config.token}` } : {}),
        Title: input.title,
        ...(input.priority ? { Priority: input.priority } : {}),
        ...(input.tags ? { Tags: input.tags } : {}),
        ...(input.click ? { Click: input.click } : {}),
      },
    })
  } catch (error) {
    console.warn("[ntfy] publish failed:", error)
  }
}

let deliver: (input: NtfyMessage) => Promise<void> = sendNtfy

export function setNtfyDelivery(handler: (input: NtfyMessage) => Promise<void>): void {
  deliver = handler
}

export function resetNtfyDelivery(): void {
  deliver = sendNtfy
}

export function publishNtfy(input: NtfyMessage): Promise<void> {
  return deliver(input)
}

