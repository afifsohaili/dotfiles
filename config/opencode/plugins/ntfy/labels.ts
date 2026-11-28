import path from "node:path"

const MACHINE_LABELS: Record<string, string> = {
  afifsohailig4: "g4",
  "afifs-macbook-pro": "mac",
}

export function machineLabel(hostname: string): string {
  const short = hostname.split(".")[0].toLowerCase()
  return MACHINE_LABELS[short] ?? short
}

export function projectLabel(input: { name?: string; directory?: string }): string {
  const name = input.name || (input.directory ? path.basename(input.directory) : "")
  return (name || "opencode").toLowerCase()
}

export function subagentLabel(label: string, session: { parentID?: string } | undefined): string {
  return session?.parentID ? `${label} (subagent)` : label
}
