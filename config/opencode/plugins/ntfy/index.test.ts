import fs from "node:fs"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test"
import type { NtfyMessage } from "./publish"

mock.module("node:os", () => ({
  default: { hostname: () => "afifsohailig4", homedir: () => "/home/test" },
  hostname: () => "afifsohailig4",
  homedir: () => "/home/test",
}))

mock.module("@opencode/plugin", () => ({
  Plugin: { define: (plugin: unknown) => plugin },
}))

process.env.OPENCODE_NTFY_TOPIC = "test-topic"
process.env.OPENCODE_NTFY_URL = "http://127.0.0.1:15001"
delete process.env.OPENCODE_NTFY_TOKEN

const { default: plugin } = await import("./index")
const { machineLabel, projectLabel, subagentLabel } = await import("./labels")
const { setNtfyDelivery, resetNtfyDelivery } = await import("./publish")

type Session = {
  parentID?: string
  projectID?: string
  location?: { directory?: string }
}

type Event = {
  id: string
  type: string
  created?: number
  location?: { directory: string; workspaceID?: string }
  data: Record<string, any>
}

let deliveries: NtfyMessage[] = []
let stateRoot = ""
let sequence = 0

function execution(
  type: string,
  sessionID: string,
  options: { error?: { message: string }; location?: string | null; id?: string } = {},
): Event {
  const { error, location = "/Users/afifsohaili/Projects/dotfiles", id = `evt_${++sequence}` } = options
  return {
    id,
    type,
    created: 0,
    ...(location === null ? {} : { location: { directory: location } }),
    data: error ? { sessionID, error } : { sessionID },
  }
}

async function* stream(events: Event[], signal: AbortSignal) {
  for (const event of events) {
    if (signal.aborted) return
    yield event
  }
}

function createServer(input: {
  directory: string
  workspaceID?: string
  sessions?: Record<string, Session>
  events: Event[]
}) {
  const context = {
    location: { directory: input.directory, workspaceID: input.workspaceID },
    event: {
      subscribe: ({ signal }: { signal: AbortSignal }) => stream(input.events, signal),
    },
    session: {
      get: async ({ sessionID }: { sessionID: string }) => {
        const session = input.sessions?.[sessionID]
        if (!session) throw new Error(`session ${sessionID} not found`)
        return session
      },
    },
  }
  return plugin.setup(context)
}

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 20))
}

describe("ntfy server plugin", () => {
  beforeEach(() => {
    stateRoot = fs.mkdtempSync(path.join(process.env.TMPDIR ?? "/tmp", "opencode-ntfy-"))
    process.env.XDG_STATE_HOME = stateRoot
    process.env.OPENCODE_NTFY_TOPIC = "test-topic"
    process.env.OPENCODE_NTFY_URL = "http://127.0.0.1:15001"
    deliveries = []
    setNtfyDelivery(async (input) => {
      deliveries.push(input)
    })
  })

  afterEach(() => {
    resetNtfyDelivery()
    fs.rmSync(stateRoot, { recursive: true, force: true })
    delete process.env.XDG_STATE_HOME
    process.env.OPENCODE_NTFY_TOPIC = "test-topic"
  })

  test("labels map known machines and session directories", () => {
    expect(machineLabel("afifsohailig4")).toBe("g4")
    expect(machineLabel("AFIFSOHAILIG4.local")).toBe("g4")
    expect(machineLabel("work-laptop")).toBe("work-laptop")
    expect(projectLabel({ directory: "/Users/afifsohaili/Projects/fcpofolio2" })).toBe("fcpofolio2")
    expect(projectLabel({ name: "Peek A Boo", directory: "/x" })).toBe("peek a boo")
    expect(subagentLabel("dotfiles", { parentID: "ses_parent" })).toBe("dotfiles (subagent)")
    expect(subagentLabel("dotfiles", {})).toBe("dotfiles")
  })

  test("deliveries one completion from the matching location", async () => {
    const event = execution("session.execution.succeeded", "ses_1", {
      location: "/Users/afifsohaili/Projects/fcpofolio2",
    })
    const stop = createServer({
      directory: "/Users/afifsohaili/Projects/fcpofolio2",
      sessions: { ses_1: { location: { directory: "/Users/afifsohaili/Projects/fcpofolio2" } } },
      events: [event],
    })
    await flush()
    stop?.()

    expect(deliveries).toHaveLength(1)
    expect(deliveries[0].title).toBe("[g4] Opencode - fcpofolio2")
    expect(deliveries[0].body).toBe("Your task in fcpofolio2 has been completed")
    expect(deliveries[0].tags).toBe("white_check_mark")
    expect(deliveries[0].priority).toBe("default")
    expect(deliveries[0].click).toBe(
      "http://127.0.0.1:15001/server/aHR0cDovLzEyNy4wLjAuMToxNTAwMQ/session/ses_1",
    )
  })

  test("ignores an event from another location", async () => {
    const event = execution("session.execution.succeeded", "ses_1", {
      location: "/Users/afifsohaili/Projects/fcpofolio2",
    })
    const sessions = { ses_1: { location: { directory: "/Users/afifsohaili/Projects/fcpofolio2" } } }
    const stopA = createServer({
      directory: "/Users/afifsohaili/Projects/fcpofolio2",
      sessions,
      events: [event],
    })
    const stopB = createServer({
      directory: "/Users/afifsohaili/Projects/throwaways",
      sessions,
      events: [event],
    })
    await flush()
    stopA?.()
    stopB?.()

    expect(deliveries).toHaveLength(1)
    expect(deliveries[0].title).toBe("[g4] Opencode - fcpofolio2")
  })

  test("deliveries once when two instances share the same location", async () => {
    const event = execution("session.execution.succeeded", "ses_1", {
      location: "/Users/afifsohaili/Projects/fcpofolio2",
    })
    const sessions = { ses_1: { location: { directory: "/Users/afifsohaili/Projects/fcpofolio2" } } }
    const stopA = createServer({
      directory: "/Users/afifsohaili/Projects/fcpofolio2",
      sessions,
      events: [event],
    })
    const stopB = createServer({
      directory: "/Users/afifsohaili/Projects/fcpofolio2",
      sessions,
      events: [event],
    })
    await flush()
    stopA?.()
    stopB?.()

    expect(deliveries).toHaveLength(1)
  })

  test("deliveries once when the same event is replayed", async () => {
    const event = execution("session.execution.succeeded", "ses_1")
    const stop = createServer({
      directory: "/Users/afifsohaili/Projects/dotfiles",
      sessions: { ses_1: {} },
      events: [event, event],
    })
    await flush()
    stop?.()

    expect(deliveries).toHaveLength(1)
  })

  test("labels a missing session from the event location", async () => {
    const event = execution("session.execution.succeeded", "ses_missing", {
      location: "/Users/afifsohaili/Projects/fcpofolio2",
    })
    const stop = createServer({
      directory: "/Users/afifsohaili/Projects/fcpofolio2",
      events: [event],
    })
    await flush()
    stop?.()

    expect(deliveries).toHaveLength(1)
    expect(deliveries[0].title).toBe("[g4] Opencode - fcpofolio2")
  })

  test("uses the session location when the event has none", async () => {
    const event = execution("session.execution.succeeded", "ses_1", { location: null })
    const stop = createServer({
      directory: "/Users/afifsohaili/Projects/fcpofolio2",
      sessions: { ses_1: { location: { directory: "/Users/afifsohaili/Projects/fcpofolio2" } } },
      events: [event],
    })
    await flush()
    stop?.()

    expect(deliveries).toHaveLength(1)
    expect(deliveries[0].title).toBe("[g4] Opencode - fcpofolio2")
  })

  test("marks subagent completions", async () => {
    const event = execution("session.execution.succeeded", "ses_sub", {
      location: "/Users/afifsohaili/Projects/fcpofolio2",
    })
    const stop = createServer({
      directory: "/Users/afifsohaili/Projects/fcpofolio2",
      sessions: {
        ses_sub: {
          parentID: "ses_parent",
          location: { directory: "/Users/afifsohaili/Projects/fcpofolio2" },
        },
      },
      events: [event],
    })
    await flush()
    stop?.()

    expect(deliveries).toHaveLength(1)
    expect(deliveries[0].title).toBe("[g4] Opencode - fcpofolio2 (subagent)")
    expect(deliveries[0].body).toBe("Your task in fcpofolio2 (subagent) has been completed")
  })

  test("deliveries failures with the error message", async () => {
    const event = execution("session.execution.failed", "ses_1", {
      error: { message: "provider exploded" },
    })
    const stop = createServer({
      directory: "/Users/afifsohaili/Projects/dotfiles",
      sessions: { ses_1: {} },
      events: [event],
    })
    await flush()
    stop?.()

    expect(deliveries).toHaveLength(1)
    expect(deliveries[0].title).toBe("[g4] Opencode - dotfiles")
    expect(deliveries[0].body).toBe("Your task in dotfiles has failed: provider exploded")
    expect(deliveries[0].tags).toBe("warning")
  })

  test("deliveries permission requests with their details", async () => {
    const event: Event = {
      id: "evt_perm",
      type: "permission.asked",
      created: 0,
      location: { directory: "/Users/afifsohaili/Projects/dotfiles" },
      data: {
        id: "per_1",
        sessionID: "ses_1",
        action: "shell",
        resources: ["git push origin main"],
      },
    }
    const stop = createServer({
      directory: "/Users/afifsohaili/Projects/dotfiles",
      sessions: { ses_1: {} },
      events: [event],
    })
    await flush()
    stop?.()

    expect(deliveries).toHaveLength(1)
    expect(deliveries[0].title).toBe("[g4] Permission needed in dotfiles")
    expect(deliveries[0].body).toBe("shell: git push origin main")
  })

  test("deliveries only question forms", async () => {
    const elicitation: Event = {
      id: "evt_elicitation",
      type: "form.created",
      created: 0,
      location: { directory: "/Users/afifsohaili/Projects/dotfiles" },
      data: {
        form: { id: "frm_1", sessionID: "ses_1", metadata: { kind: "elicitation" } },
      },
    }
    const question: Event = {
      id: "evt_question",
      type: "form.created",
      created: 0,
      location: { directory: "/Users/afifsohaili/Projects/dotfiles" },
      data: {
        form: { id: "frm_2", sessionID: "ses_1", metadata: { kind: "question" } },
      },
    }
    const stop = createServer({
      directory: "/Users/afifsohaili/Projects/dotfiles",
      sessions: { ses_1: {} },
      events: [elicitation, question],
    })
    await flush()
    stop?.()

    expect(deliveries).toHaveLength(1)
    expect(deliveries[0].title).toBe("[g4] Question from dotfiles")
    expect(deliveries[0].body).toBe("Waiting for your input")
  })

  test("does nothing when the topic is unset", async () => {
    delete process.env.OPENCODE_NTFY_TOPIC
    const event = execution("session.execution.succeeded", "ses_1")
    const stop = createServer({
      directory: "/Users/afifsohaili/Projects/dotfiles",
      sessions: { ses_1: {} },
      events: [event],
    })
    await flush()
    stop?.()

    expect(deliveries).toHaveLength(0)
  })
})
