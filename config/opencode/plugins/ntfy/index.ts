// ntfy publishing for OpenCode v2.
//
// The server is the only process that sees each execution event once, so this
// part owns ntfy. The server still builds one plugin instance per active
// location and the event bus is global: each instance handles only events whose
// location matches its own, then claims the event id on disk so a replay or a
// duplicate instance cannot post twice. Subagent sessions are labeled
// `(subagent)`.
//
// Env is read from the server process. The systemd unit loads opencode.env.

import os from "node:os"
import { Plugin } from "@opencode/plugin"
import { machineLabel, projectLabel, subagentLabel } from "./labels"
import { claimEvent, clickURL, eventKey, ntfyConfig, publishNtfy } from "./publish"

const EVENT_TYPES = [
  "session.execution.succeeded",
  "session.execution.failed",
  "permission.asked",
  "form.created",
] as const

type Event = {
  id?: string
  type: string
  created?: number
  location?: { directory: string; workspaceID?: string }
  data?: Record<string, any>
}

type Session = {
  parentID?: string
  projectID?: string
  location?: { directory?: string }
}

type ServerContext = {
  location: { directory: string; workspaceID?: string }
  event: {
    subscribe(input: {
      types: readonly string[]
      signal: AbortSignal
    }): AsyncIterable<Event>
  }
  session: {
    get(input: { sessionID: string }): Promise<Session>
  }
}

export default Plugin.define({
  id: "ntfy.server",
  setup(context) {
    const controller = new AbortController()
    void run(context as unknown as ServerContext, controller.signal)
    return () => controller.abort()
  },
})

async function run(context: ServerContext, signal: AbortSignal): Promise<void> {
  try {
    for await (const event of context.event.subscribe({
      types: EVENT_TYPES,
      signal,
    })) {
      if (signal.aborted) return
      try {
        await handle(context, event)
      } catch (error) {
        console.warn("[ntfy] event failed:", error)
      }
    }
  } catch (error) {
    if (!signal.aborted) console.warn("[ntfy] subscribe failed:", error)
  }
}

function sameLocation(
  current: { directory: string; workspaceID?: string },
  event: { directory: string; workspaceID?: string } | undefined,
): boolean {
  if (!event) return true
  if (current.directory !== event.directory) return false
  if (current.workspaceID && event.workspaceID && current.workspaceID !== event.workspaceID) return false
  return true
}

function sessionID(event: Event): string | undefined {
  if (event.type === "form.created") return event.data?.form?.sessionID
  return event.data?.sessionID
}

async function getSession(
  context: ServerContext,
  sessionID: string,
): Promise<Session | undefined> {
  try {
    return await context.session.get({ sessionID })
  } catch (error) {
    console.warn("[ntfy] session lookup failed:", error)
    return undefined
  }
}

async function handle(context: ServerContext, event: Event): Promise<void> {
  const config = ntfyConfig()
  if (!config.topic) return
  if (!sameLocation(context.location, event.location)) return
  if (event.type === "form.created" && event.data?.form?.metadata?.kind !== "question") return
  if (!claimEvent({ eventID: eventKey(event), namespace: "server" })) return

  const id = sessionID(event)
  const session = id ? await getSession(context, id) : undefined
  const directory = event.location?.directory ?? session?.location?.directory
  const label = subagentLabel(projectLabel({ directory }), session)
  const click = clickURL(config, id)
  const title = `[${machineLabel(os.hostname())}] Opencode - ${label}`

  switch (event.type) {
    case "session.execution.succeeded":
      await publishNtfy({
        title,
        body: `Your task in ${label} has been completed`,
        priority: "default",
        tags: "white_check_mark",
        click,
        config,
      })
      return
    case "session.execution.failed":
      await publishNtfy({
        title,
        body: `Your task in ${label} has failed: ${event.data?.error?.message ?? "unknown error"}`,
        priority: "high",
        tags: "warning",
        click,
        config,
      })
      return
    case "permission.asked": {
      const data = event.data
      const detail = data?.action
        ? `${data.action}${data.resources?.length ? `: ${data.resources.join(", ")}` : ""}`.slice(0, 120)
        : "Waiting for your approval"
      await publishNtfy({
        title: `[${machineLabel(os.hostname())}] Permission needed in ${label}`,
        body: detail,
        priority: "high",
        tags: "warning",
        click,
        config,
      })
      return
    }
    case "form.created":
      await publishNtfy({
        title: `[${machineLabel(os.hostname())}] Question from ${label}`,
        body: "Waiting for your input",
        priority: "high",
        tags: "warning",
        click,
        config,
      })
  }
}
