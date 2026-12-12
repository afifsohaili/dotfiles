import { afterEach, describe, expect, test } from "bun:test"
import {
  boardURL,
  getBoard,
  KanbanError,
  listProjects,
  parseServeStatus,
  postOp,
  resetKanbanFetch,
  resetKanbanPublicURL,
  resolveProject,
  setKanbanFetch,
  setKanbanPublicURL,
} from "../src/api.ts"

type Call = { url: string; init?: RequestInit }

function fakeFetch(handler: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = []
  setKanbanFetch((async (input: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(input), init }
    calls.push(call)
    return handler(call)
  }) as typeof fetch)
  return calls
}

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

afterEach(() => {
  resetKanbanFetch()
  resetKanbanPublicURL()
})

describe("boardURL", () => {
  test("selects the project in the hash", () => {
    setKanbanPublicURL("http://127.0.0.1:7777")
    expect(boardURL("dotfiles")).toBe("http://127.0.0.1:7777/#dotfiles")
  })

  test("uses the tailnet URL when configured", () => {
    setKanbanPublicURL("http://asohailik12.taila5c1b8.ts.net:7778")
    expect(boardURL("dotfiles")).toBe("http://asohailik12.taila5c1b8.ts.net:7778/#dotfiles")
  })
})

describe("parseServeStatus", () => {
  test("finds the board proxy and returns the tailnet URL", () => {
    const status = {
      Web: {
        "asohailik12.taila5c1b8.ts.net:15002": {
          Handlers: { "/": { Proxy: "http://127.0.0.1:15002" } },
        },
        "asohailik12.taila5c1b8.ts.net:7778": {
          Handlers: { "/": { Proxy: "http://127.0.0.1:7779" } },
        },
      },
    }
    expect(parseServeStatus(status)).toBe("http://asohailik12.taila5c1b8.ts.net:7778")
  })

  test("ignores unrelated proxies", () => {
    const status = {
      Web: {
        "asohailik12.taila5c1b8.ts.net:15002": {
          Handlers: { "/": { Proxy: "http://127.0.0.1:15002" } },
        },
      },
    }
    expect(parseServeStatus(status)).toBeUndefined()
  })

  test("uses https for the 443 serve port", () => {
    const status = {
      Web: {
        "board.example.ts.net": {
          Handlers: { "/": { Proxy: "http://127.0.0.1:7777" } },
        },
      },
    }
    expect(parseServeStatus(status)).toBe("https://board.example.ts.net")
  })
})

describe("listProjects", () => {
  test("reads the project list", async () => {
    fakeFetch(() => json({ auth: false, projects: [{ id: "demo", name: "demo", dir: "/work/demo", created: 1 }] }))
    expect(await listProjects()).toEqual([{ id: "demo", name: "demo", dir: "/work/demo", created: 1 }])
  })
})

describe("resolveProject", () => {
  test("matches the longest directory prefix", async () => {
    fakeFetch(() =>
      json({
        auth: false,
        projects: [
          { id: "work", name: "work", dir: "/work", created: 1 },
          { id: "demo", name: "demo", dir: "/work/demo", created: 1 },
        ],
      }),
    )
    const project = await resolveProject("/work/demo/src")
    expect(project.id).toBe("demo")
  })

  test("resolves a requested project by name", async () => {
    fakeFetch(() =>
      json({
        auth: false,
        projects: [{ id: "demo", name: "Demo", dir: "/work/demo", created: 1 }],
      }),
    )
    expect((await resolveProject("/elsewhere", "Demo")).id).toBe("demo")
  })

  test("registers an unknown directory", async () => {
    const calls = fakeFetch((call) => {
      if (call.url.endsWith("/api/projects")) {
        return json({ auth: false, projects: [] })
      }
      return json({ id: "new", name: "new", dir: "/work/new", created: 1 })
    })
    const project = await resolveProject("/work/new")
    expect(project.id).toBe("new")
    expect(calls[1].url.endsWith("/api/projects/add")).toBe(true)
    expect(calls[1].init?.method).toBe("POST")
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ name: "new", dir: "/work/new" })
  })

  test("rejects an unknown requested project", async () => {
    fakeFetch(() => json({ auth: false, projects: [] }))
    await expect(resolveProject("/work/demo", "nope")).rejects.toThrow('unknown kanban project "nope"')
  })
})

describe("getBoard", () => {
  test("reads one project board", async () => {
    const calls = fakeFetch(() => json({ project: { id: "demo" }, columns: [], tasks: [] }))
    const board = await getBoard("demo")
    expect(board.project.id).toBe("demo")
    expect(calls[0].url.endsWith("/api/p/demo/board")).toBe(true)
  })

  test("surfaces the server error body", async () => {
    fakeFetch(() => json({ error: "unknown label" }, 400))
    await expect(getBoard("demo")).rejects.toThrow("agent-kanban 400: unknown label")
  })
})

describe("postOp", () => {
  test("posts JSON to the project operation", async () => {
    const calls = fakeFetch(() => json({ ok: true }))
    await postOp("demo", "move_task", { id: "KB-1", column: "doing" })
    expect(calls[0].url.endsWith("/api/p/demo/move_task")).toBe(true)
    expect(calls[0].init?.method).toBe("POST")
    expect(calls[0].init?.headers).toEqual({ "Content-Type": "application/json" })
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ id: "KB-1", column: "doing" })
  })
})

describe("KanbanError", () => {
  test("is used for transport errors", async () => {
    setKanbanFetch((async () => {
      throw new Error("connect ECONNREFUSED")
    }) as unknown as typeof fetch)
    await expect(listProjects()).rejects.toBeInstanceOf(KanbanError)
  })
})
