# OpenCode Artifacts Resources

## Knowledge

- [OpenCode v2.2.4 release notes](https://github.com/anomalyco/opencode/releases/tag/v2.2.4)
  Primary announcement. Use for: what shipped, the config flag, the four tools, and the provider seam.
- [Artifact service source](https://github.com/anomalyco/opencode/blob/v2.2.4/packages/core/src/artifact.ts)
  Canonical behavior. Use for: local provider storage, entry resolution, path validation, project scoping, and errors.
- [Artifact HTTP handler](https://github.com/anomalyco/opencode/blob/v2.2.4/packages/server/src/handlers/artifact.ts)
  Canonical serving behavior. Use for: the view route, `308` slash redirect, CSP header, and location resolution.
- [Artifact tool definitions](https://github.com/anomalyco/opencode/blob/v2.2.4/packages/core/src/tool/plugin/artifact.ts)
  Exact tool inputs, outputs, and descriptions. Use for: what the model can and cannot pass.
- [Artifact API schema](https://github.com/anomalyco/opencode/blob/v2.2.4/packages/protocol/src/groups/artifact.ts)
  Endpoint list and errors. Use for: `list`, `create`, `get`, `update`, `delete`, and `view`.
- [Plugin server API](https://opencode.ai/docs/build/plugins/server)
  Use for: `ctx.experimental.artifact.transform`, provider registration, and the default provider.
- [OpenCode plugin RPC](https://opencode.ai/docs/build/plugins/rpc)
  Use for: exposing artifact URLs and events to TUI, Desktop, or external clients.
- [Claude Code artifacts](https://code.claude.com/docs/en/artifacts)
  Best comparison product. Use for: stable URLs, gallery, versions, comments, and the publishing gate.
- [web-artefacts](https://github.com/lbug/web-artefacts)
  Prior art. Use for: two-origin sandbox, element-pinned comments, `wait_for_comments`, JS error capture.
- [agent-canvas](https://github.com/batteryshark/agent-canvas)
  Prior art. Use for: OpenCode plugin + Tailscale, revisions, delivery states.
- [OpenChamber Canvas](https://github.com/P4rthPat3l/openchamber-canvas)
  Prior art. Use for: project gallery, preview before publish, restore versions.

## Wisdom (Communities)

- [OpenCode GitHub Discussions](https://github.com/anomalyco/opencode/discussions)
  Maintainers and plugin authors. Use for: API questions, plugin design critique, experimental-feature reports.
- [OpenCode Discord](https://opencode.ai/discord)
  Fast feedback. Use for: “is this artifact behavior expected?” and plugin help.
- [r/opencode](https://reddit.com/r/opencode)
  User workflows. Use for: seeing how others organize reports and evidence; verify activity before relying on it.

## Gaps

- No official docs page for artifacts as of 2026-12-07. Source and OpenAPI are the source of truth.
- No built-in gallery, list tool, comments, or versions. Those are plugin territory.
- No official guidance on binary assets. The built-in `files` map is UTF-8 only.
