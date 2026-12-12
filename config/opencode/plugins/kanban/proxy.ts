const target = (process.env.AGENT_KANBAN_TARGET ?? "http://127.0.0.1:7777").replace(/\/+$/, "")
const hostname = process.env.AGENT_KANBAN_PROXY_HOST ?? "127.0.0.1"
const port = Number(process.env.AGENT_KANBAN_PROXY_PORT ?? "7779")
const upstream = new URL(target)

function requestHeaders(request: Request) {
  const headers = new Headers(request.headers)
  headers.set("host", upstream.host)
  headers.delete("connection")
  headers.delete("content-length")
  return headers
}

function responseHeaders(response: Response) {
  const headers = new Headers(response.headers)
  headers.delete("connection")
  headers.delete("content-encoding")
  headers.delete("content-length")
  headers.delete("transfer-encoding")
  return headers
}

Bun.serve({
  hostname,
  port,
  idleTimeout: 255,
  async fetch(request) {
    const url = new URL(request.url)
    const body =
      request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer()

    let response: Response
    try {
      response = await fetch(`${target}${url.pathname}${url.search}`, {
        method: request.method,
        headers: requestHeaders(request),
        body,
        redirect: "manual",
      })
    } catch (error) {
      return new Response(`kanban proxy: ${target} is unavailable\n${error}`, { status: 502 })
    }

    return new Response(response.body, {
      status: response.status,
      headers: responseHeaders(response),
    })
  },
})

console.log(`kanban proxy ${hostname}:${port} -> ${target}`)
