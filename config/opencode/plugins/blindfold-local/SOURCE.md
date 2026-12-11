# blindfold-local

Copy of [`opencode-blindfold` 0.5.1](https://www.npmjs.com/package/opencode-blindfold) (MIT).

The only change from upstream is in `server.js`: after each `shell` tool call,
`scrubShellCapture` rewrites recent `~/.local/share/opencode/shell/**/*.out`
files with the in-memory redactor. Upstream redacts the tool result, but the
shell capture file is written before that hook runs.

Keep the rest of the copy in sync with upstream when updating. `rpc.js`,
`redact.js`, and `gui-experimental.cjs` are unmodified.
