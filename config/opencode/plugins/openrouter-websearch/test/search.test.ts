import { describe, expect, test } from "bun:test"
import { buildRequest, ENDPOINT, extractCitations, searchWeb, type FetchFn } from "../src/search.ts"

describe("buildRequest", () => {
  test("enables the OpenRouter web_search server tool with Exa defaults", () => {
    const body = buildRequest({ query: "latest Bun release" })

    expect(body.model).toBe("deepseek/deepseek-v4.1-flash-1214")
    expect(body.tools).toEqual([
      {
        type: "openrouter:web_search",
        parameters: { engine: "exa", max_results: 5, max_uses: 1 },
      },
    ])
    expect(body.provider).toEqual({
      order: ["stepfun", "fireworks", "deepseek"],
      max_price: { prompt: 0.16, completion: 0.65 },
      allow_fallbacks: true,
    })
    expect(body.messages[0]?.content).toContain("latest Bun release")
  })
})

describe("extractCitations", () => {
  test("maps url_citation annotations to websearch results", () => {
    const payload = {
      choices: [
        {
          message: {
            annotations: [
              {
                type: "url_citation",
                url_citation: {
                  url: "https://bun.com/blog/bun-v1.5",
                  title: "Bun 1.5 | Bun Blog",
                  content: "Highlights from Bun 1.5",
                },
              },
            ],
          },
        },
      ],
    }

    expect(extractCitations(payload)).toEqual([
      {
        url: "https://bun.com/blog/bun-v1.5",
        title: "Bun 1.5 | Bun Blog",
        content: "Highlights from Bun 1.5",
        time: {},
      },
    ])
  })

  test("ignores non-citation annotations and duplicate URLs", () => {
    const payload = {
      choices: [
        {
          message: {
            annotations: [
              { type: "image", url_citation: { url: "https://ignored.example" } },
              { type: "url_citation", url_citation: { url: "https://a.example", title: "A" } },
              { type: "url_citation", url_citation: { url: "https://a.example", title: "A again" } },
              { type: "url_citation", url_citation: { title: "No URL" } },
            ],
          },
        },
      ],
    }

    expect(extractCitations(payload)).toEqual([
      { url: "https://a.example", title: "A", time: {} },
    ])
  })

  test("returns an empty list for malformed responses", () => {
    expect(extractCitations(null)).toEqual([])
    expect(extractCitations({})).toEqual([])
    expect(extractCitations({ choices: [{ message: { annotations: "nope" } }] })).toEqual([])
  })
})

describe("searchWeb", () => {
  test("posts the server tool request and returns citations", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init })
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                annotations: [
                  {
                    type: "url_citation",
                    url_citation: { url: "https://example.com", title: "Example", content: "Snippet" },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )
    }) as FetchFn

    const results = await searchWeb({ query: "example query", apiKey: "test-key", fetchFn })

    expect(results).toEqual([{ url: "https://example.com", title: "Example", content: "Snippet", time: {} }])
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe(ENDPOINT)
    expect(calls[0]?.init?.method).toBe("POST")
    expect((calls[0]?.init?.headers as Record<string, string>)["Authorization"]).toBe("Bearer test-key")
    expect((calls[0]?.init?.headers as Record<string, string>)["Content-Type"]).toBe("application/json")
    const body = JSON.parse(String(calls[0]?.init?.body))
    expect(body.tools[0].type).toBe("openrouter:web_search")
    expect(body.messages[0].content).toContain("example query")
  })

  test("throws an actionable error on HTTP failure without leaking the key", async () => {
    const fetchFn = (async () =>
      new Response("insufficient credits", { status: 402 })) as FetchFn

    await expect(searchWeb({ query: "q", apiKey: "secret-key", fetchFn })).rejects.toThrow(
      'OpenRouter web search failed for query "q": HTTP 402 insufficient credits',
    )
    try {
      await searchWeb({ query: "q", apiKey: "secret-key", fetchFn })
    } catch (error) {
      expect(String(error)).not.toContain("secret-key")
    }
  })

  test("throws when the response has no citations", async () => {
    const fetchFn = (async () =>
      new Response(JSON.stringify({ choices: [{ message: {} }] }), { status: 200 })) as FetchFn

    await expect(searchWeb({ query: "q", apiKey: "k", fetchFn })).rejects.toThrow(
      'OpenRouter web search returned no citations for query "q"',
    )
  })

  test("passes the abort signal to fetch", async () => {
    const controller = new AbortController()
    let received: AbortSignal | undefined
    const fetchFn = (async (_input: string | URL | Request, init?: RequestInit) => {
      received = init?.signal ?? undefined
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                annotations: [{ type: "url_citation", url_citation: { url: "https://example.com" } }],
              },
            },
          ],
        }),
        { status: 200 },
      )
    }) as FetchFn

    await searchWeb({ query: "q", apiKey: "k", fetchFn, signal: controller.signal })

    expect(received).toBe(controller.signal)
  })
})
