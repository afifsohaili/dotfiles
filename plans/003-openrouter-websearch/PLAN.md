# OpenRouter web search

Status: Shipped. Live search verified through OpenCode's `/api/websearch`.

## Goal

Let OpenCode's built-in `websearch` tool run searches through OpenRouter's `openrouter:web_search` server tool instead of the Ollama websearch MCP.

## Decisions

- Wiring: local OpenCode plugin registering a `websearch` provider. Built-in tool, permissions, and UI stay in use. Rejected: MCP wrapper (extra process/tool) and injecting `tools` through `providers.openrouter.body` (clobbers OpenCode tools, only applies to OpenRouter models).
- Provider ID: `openrouter`; selected with `"websearch": { "provider": "openrouter" }`.
- Helper model: `deepseek/deepseek-v4.1-flash-1214` (~$0.0001/search tokens).
- Engine: Exa `auto` ($0.007/search, up to 5 results, `max_uses: 1`, adaptive highlight sizes).
- Results come from OpenRouter `url_citation` annotations (`url`, `title`, `content`).
- Credential: resolved from OpenCode's stored OpenRouter connection per query, with `OPENROUTER_API_KEY` fallback.
- Provider routing for `deepseek/deepseek-v4.1-flash-1214` in both OpenCode config and plugin request: `order: ["stepfun", "fireworks", "deepseek"]`, `max_price: { prompt: 0.16, completion: 0.65 }`, `allow_fallbacks: true`. `quantizations: ["fp8", "fp4"]` was dropped because Fireworks and DeepSeek endpoints report `unknown` quantization and were filtered out, leaving only StepFun.
- Ollama `websearch` MCP disabled only; files kept for rollback. Command prompts updated to reference the `websearch` tool.

## Shipped

| Path | Purpose |
|---|---|
| `config/opencode/plugins/openrouter-websearch/src/index.ts` | Registers `openrouter` websearch provider; resolves credential |
| `config/opencode/plugins/openrouter-websearch/src/search.ts` | Request builder, citation parser, fetch error handling |
| `config/opencode/plugins/openrouter-websearch/test/search.test.ts` | 8 tests (request shape, parsing, dedupe, errors, signal) |
| `config/opencode/opencode.json` | Loads plugin, selects provider, disables Ollama MCP |
| `config/opencode/commands/justshow.md` | References `websearch` tool |
| `config/opencode/commands/elaborate.md` | References `websearch` tool |

## Verification

- `bun test`: 8 pass.
- `tsc --noEmit`: pass.
- `opencode api post /api/websearch --data '{"query":"latest Bun release notes"}'`: returned `providerID: "openrouter"`, 5 results.
- Direct OpenRouter routing check: order StepFun → Fireworks → DeepSeek with max_price served StepFun; without quantizations Fireworks served when StepFun skipped.
