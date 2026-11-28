import { describe, expect, mock, test } from "bun:test"

mock.module("@opencode/plugin/tui", () => ({
  Plugin: { define: (plugin: unknown) => plugin },
}))

const { default: plugin, desktopNotifyEnabled } = await import("./tui")

type Session = {
  id: string
  projectID?: string
  parentID?: string
  location?: { directory: string }
}
type Project = { id: string; canonical: string; name?: string }

function createHarness(input: {
  sessions?: Record<string, Session>
  projects?: Record<string, Project>
  directory?: string
} = {}) {
  const handlers = new Map<string, Array<(event: unknown) => void>>()
  const attention: Array<Record<string, unknown>> = []

  const context = {
    location: input.directory ? { directory: input.directory } : undefined,
    attention: {
      notify: async (options: Record<string, unknown>) => {
        attention.push(options)
        return { ok: true, notification: true, sound: true }
      },
    },
    client: {
      session: {
        get: async ({ sessionID }: { sessionID: string }) => {
          const session = input.sessions?.[sessionID]
          if (!session) throw new Error(`session ${sessionID} not found`)
          return session
        },
      },
    },
    data: {
      on: (type: string, handler: (event: unknown) => void) => {
        const list = handlers.get(type) ?? []
        list.push(handler)
        handlers.set(type, list)
        return () => {
          handlers.set(
            type,
            (handlers.get(type) ?? []).filter((item) => item !== handler),
          )
        }
      },
      session: { get: (id: string) => input.sessions?.[id] },
      project: {
        get: (id: string) => input.projects?.[id],
        list: () => Object.values(input.projects ?? {}),
      },
    },
  }

  return {
    context,
    attention,
    emit(type: string, event: unknown) {
      for (const handler of handlers.get(type) ?? []) handler(event)
    },
  }
}

const DOTFILES = { id: "proj_1", canonical: "/Users/afifsohaili/Projects/dotfiles" }

let eventSequence = 0

function execution(
  type: string,
  sessionID: string,
  options: { error?: { message: string }; location?: string | null; id?: string } = {},
) {
  const { error, location = "/Users/afifsohaili/Projects/dotfiles", id = `evt_${++eventSequence}` } = options
  return {
    id,
    created: 0,
    type,
    ...(location === null ? {} : { location: { directory: location } }),
    data: error ? { sessionID, error } : { sessionID },
  }
}

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 10))
}

async function withPlatform(platform: NodeJS.Platform, run: () => Promise<void>) {
  const original = process.platform
  Object.defineProperty(process, "platform", { value: platform, configurable: true })
  try {
    await run()
  } finally {
    Object.defineProperty(process, "platform", { value: original, configurable: true })
  }
}

describe("ntfy tui plugin", () => {
  test("desktop notifications are macOS only", () => {
    expect(desktopNotifyEnabled("darwin")).toBe(true)
    expect(desktopNotifyEnabled("linux")).toBe(false)
  })

  test("macOS sends a native notification for a completion", async () => {
    await withPlatform("darwin", async () => {
      const harness = createHarness({
        sessions: { ses_1: { id: "ses_1", projectID: "proj_1" } },
        projects: { proj_1: DOTFILES },
      })
      await plugin.setup(harness.context)

      harness.emit("session.execution.succeeded", execution("session.execution.succeeded", "ses_1"))
      await flush()

      expect(harness.attention).toHaveLength(1)
      expect(harness.attention[0].title).toBe("Opencode - dotfiles")
      expect(harness.attention[0].message).toBe("Your task in dotfiles has been completed")
      expect(harness.attention[0].sound).toEqual({ name: "done", when: "blurred" })
    })
  })

  test("Linux sends no native notifications", async () => {
    await withPlatform("linux", async () => {
      const harness = createHarness({
        sessions: { ses_1: { id: "ses_1", projectID: "proj_1" } },
        projects: { proj_1: DOTFILES },
      })
      await plugin.setup(harness.context)

      harness.emit("session.execution.succeeded", execution("session.execution.succeeded", "ses_1"))
      await flush()

      expect(harness.attention).toHaveLength(0)
    })
  })

  test("a missing session is labeled from the event location, not the TUI directory", async () => {
    await withPlatform("darwin", async () => {
      const harness = createHarness({ directory: "/Users/afifsohaili/Projects/throwaways" })
      await plugin.setup(harness.context)

      harness.emit(
        "session.execution.succeeded",
        execution("session.execution.succeeded", "ses_fcp", {
          location: "/Users/afifsohaili/Projects/fcpofolio2",
        }),
      )
      await flush()

      expect(harness.attention).toHaveLength(1)
      expect(harness.attention[0].title).toBe("Opencode - fcpofolio2")
    })
  })

  test("a worktree session is labeled by its own location", async () => {
    await withPlatform("darwin", async () => {
      const harness = createHarness({
        sessions: {
          ses_1: {
            id: "ses_1",
            projectID: "proj_fcp",
            location: { directory: "/Users/afifsohaili/Projects/fcpofolio2" },
          },
        },
        projects: { proj_fcp: { id: "proj_fcp", canonical: "/Users/afifsohaili/Projects/fcpofolio" } },
      })
      await plugin.setup(harness.context)

      harness.emit(
        "session.execution.succeeded",
        execution("session.execution.succeeded", "ses_1", {
          location: "/Users/afifsohaili/Projects/fcpofolio2",
        }),
      )
      await flush()

      expect(harness.attention[0].title).toBe("Opencode - fcpofolio2")
    })
  })

  test("subagent notifications are labeled", async () => {
    await withPlatform("darwin", async () => {
      const harness = createHarness({
        sessions: {
          ses_sub: {
            id: "ses_sub",
            projectID: "proj_1",
            parentID: "ses_parent",
            location: { directory: "/Users/afifsohaili/Projects/dotfiles" },
          },
        },
        projects: { proj_1: DOTFILES },
      })
      await plugin.setup(harness.context)

      harness.emit("session.execution.succeeded", execution("session.execution.succeeded", "ses_sub"))
      await flush()

      expect(harness.attention).toHaveLength(1)
      expect(harness.attention[0].title).toBe("Opencode - dotfiles (subagent)")
      expect(harness.attention[0].message).toBe("Your task in dotfiles (subagent) has been completed")
    })
  })

  test("custom project names are lowercased", async () => {
    await withPlatform("darwin", async () => {
      const harness = createHarness({
        sessions: { ses_1: { id: "ses_1", projectID: "proj_2" } },
        projects: { proj_2: { id: "proj_2", canonical: "/Users/afifsohaili/Projects/Peekaboo", name: "Peek A Boo" } },
      })
      await plugin.setup(harness.context)

      harness.emit("session.execution.succeeded", execution("session.execution.succeeded", "ses_1"))
      await flush()

      expect(harness.attention[0].title).toBe("Opencode - peek a boo")
      expect(harness.attention[0].message).toBe("Your task in peek a boo has been completed")
    })
  })

  test("permission and question events use the event location", async () => {
    await withPlatform("darwin", async () => {
      const harness = createHarness({
        directory: "/Users/afifsohaili/Projects/throwaways",
        sessions: { ses_1: { id: "ses_1", projectID: "proj_1" } },
        projects: { proj_1: DOTFILES },
      })
      await plugin.setup(harness.context)

      harness.emit("permission.asked", {
        id: "evt_perm",
        created: 0,
        type: "permission.asked",
        location: { directory: "/Users/afifsohaili/Projects/dotfiles" },
        data: { id: "per_1", sessionID: "ses_1", action: "shell", resources: ["git push origin main"] },
      })
      harness.emit("form.created", {
        id: "evt_form",
        created: 0,
        type: "form.created",
        location: { directory: "/Users/afifsohaili/Projects/dotfiles" },
        data: { form: { id: "frm_1", sessionID: "ses_1", metadata: { kind: "question" } } },
      })
      await flush()

      expect(harness.attention).toHaveLength(2)
      expect(harness.attention[0].title).toBe("Permission needed in dotfiles")
      expect(harness.attention[0].message).toBe("shell: git push origin main")
      expect(harness.attention[1].title).toBe("Question from dotfiles")
      expect(harness.attention[1].message).toBe("Waiting for your input")
    })
  })
})
