import type { WebSearch } from "@opencode/plugin"

export const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions"
export const MODEL = "deepseek/deepseek-v4.1-flash-1214"
export const ENGINE = "exa"
export const MAX_RESULTS = 5
export const PROVIDER_ROUTING = {
  order: ["stepfun", "fireworks", "deepseek"],
  max_price: { prompt: 0.16, completion: 0.65 },
  allow_fallbacks: true,
}

export interface SearchRequest {
  query: string
  model?: string
}

export type FetchFn = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export interface SearchOptions extends SearchRequest {
  apiKey: string
  signal?: AbortSignal
  fetchFn?: FetchFn
}

type Annotation = {
  type?: unknown
  url_citation?: {
    url?: unknown
    title?: unknown
    content?: unknown
  }
}

type ChatResponse = {
  choices?: Array<{
    message?: {
      annotations?: unknown
    }
  }>
}

export function buildRequest({ query, model = MODEL }: SearchRequest) {
  return {
    model,
    provider: PROVIDER_ROUTING,
    tools: [
      {
        type: "openrouter:web_search",
        parameters: { engine: ENGINE, max_results: MAX_RESULTS, max_uses: 1 },
      },
    ],
    messages: [
      {
        role: "user",
        content: `Use the web search tool to search for: ${query}\nAfter searching, reply with a one-sentence summary and the sources.`,
      },
    ],
  }
}

export function extractCitations(payload: unknown): readonly WebSearch.Result[] {
  if (!payload || typeof payload !== "object") return []
  const choices = (payload as ChatResponse).choices
  if (!Array.isArray(choices)) return []

  const seen = new Set<string>()
  const results: WebSearch.Result[] = []

  for (const choice of choices) {
    const annotations = choice?.message?.annotations
    if (!Array.isArray(annotations)) continue
    for (const raw of annotations) {
      if (!raw || typeof raw !== "object") continue
      const annotation = raw as Annotation
      if (annotation.type !== "url_citation") continue
      const citation = annotation.url_citation
      if (!citation || typeof citation.url !== "string" || citation.url.length === 0) continue
      if (seen.has(citation.url)) continue
      seen.add(citation.url)
      results.push({
        url: citation.url,
        ...(typeof citation.title === "string" ? { title: citation.title } : {}),
        ...(typeof citation.content === "string" ? { content: citation.content } : {}),
        time: {},
      })
    }
  }

  return results
}

export async function searchWeb({
  query,
  apiKey,
  signal,
  fetchFn = fetch,
  model,
}: SearchOptions): Promise<readonly WebSearch.Result[]> {
  const response = await fetchFn(ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(buildRequest({ query, ...(model ? { model } : {}) })),
    ...(signal ? { signal } : {}),
  })

  if (!response.ok) {
    const body = await response.text()
    throw new Error(
      `OpenRouter web search failed for query "${query}": HTTP ${response.status} ${body}. Check OpenRouter credits and the stored OpenRouter connection, then retry.`,
    )
  }

  const results = extractCitations(await response.json())
  if (results.length === 0) {
    throw new Error(
      `OpenRouter web search returned no citations for query "${query}". Check that the helper model supports tool calling, then retry.`,
    )
  }
  return results
}
