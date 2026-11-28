// Desktop notifications for OpenCode v2.
//
// ntfy publishing lives in the server part (index.ts): the server is the only
// place that sees each event once, so moving ntfy there removes the duplicate
// posts from every connected TUI. This part keeps the native macOS
// notification, which is only available from the TUI process.
//
// Events differ from V2's docs in one important way: the question tool does not
// emit `question.asked`. It creates a form (`form.created`) whose
// `metadata.kind` is `"question"`. Permission prompts still emit
// `permission.asked`.
//
// Native notifications and sounds go through the `attention` API on macOS only;
// on Linux they are skipped.

import { Plugin } from "@opencode/plugin/tui"
import { projectLabel, subagentLabel } from "./labels"

export function desktopNotifyEnabled(platform: string): boolean {
  return platform === "darwin"
}

type Event = {
  location?: { directory?: string }
  data?: Record<string, any>
}

type Session = {
  parentID?: string
  projectID?: string
  location?: { directory?: string }
}

export default Plugin.define({
  id: "ntfy.tui",
  setup(context) {
    if (!desktopNotifyEnabled(process.platform)) return

    const projectFor = (projectID: string) =>
      context.data.project.get(projectID) ??
      context.data.project.list().find((project) => project.id === projectID)

    const sessionFor = async (sessionID: string | undefined): Promise<Session | undefined> => {
      if (!sessionID) return undefined
      const cached = context.data.session.get(sessionID)
      if (cached) return cached
      try {
        return await context.client.session.get({ sessionID })
      } catch (error) {
        console.warn("[ntfy] session lookup failed:", error)
        return undefined
      }
    }

    const labelFor = async (sessionID: string | undefined, event: Event): Promise<string> => {
      const session = await sessionFor(sessionID)
      const project = session?.projectID ? projectFor(session.projectID) : undefined
      const label = projectLabel({
        name: project?.name,
        directory: event.location?.directory ?? session?.location?.directory,
      })
      return subagentLabel(label, session)
    }

    const alert = async (input: {
      title: (label: string) => string
      message: (label: string) => string
      sound: "question" | "permission" | "done" | "error"
      sessionID?: string
      event: Event
    }) => {
      const label = await labelFor(input.sessionID, input.event)
      try {
        await context.attention.notify({
          title: input.title(label),
          message: input.message(label),
          notification: { when: "blurred" },
          sound: { name: input.sound, when: "blurred" },
        })
      } catch (error) {
        console.warn("[ntfy] notification failed:", error)
      }
    }

    const stopSucceeded = context.data.on("session.execution.succeeded", (event) => {
      const data = event.data as { sessionID?: string } | undefined
      if (!data?.sessionID) return
      void alert({
        title: (label) => `Opencode - ${label}`,
        message: (label) => `Your task in ${label} has been completed`,
        sound: "done",
        sessionID: data.sessionID,
        event: event as unknown as Event,
      })
    })

    const stopFailed = context.data.on("session.execution.failed", (event) => {
      const data = event.data as { sessionID?: string; error?: { message?: string } } | undefined
      if (!data?.sessionID) return
      void alert({
        title: (label) => `Opencode - ${label}`,
        message: (label) => `Your task in ${label} has failed: ${data.error?.message ?? "unknown error"}`,
        sound: "error",
        sessionID: data.sessionID,
        event: event as unknown as Event,
      })
    })

    const stopPermission = context.data.on("permission.asked", (event) => {
      const data = event.data as
        | { id?: string; sessionID?: string; action?: string; resources?: readonly string[] }
        | undefined
      if (!data?.sessionID) return
      const detail = data.action
        ? `${data.action}${data.resources?.length ? `: ${data.resources.join(", ")}` : ""}`.slice(0, 120)
        : "Waiting for your approval"
      void alert({
        title: (label) => `Permission needed in ${label}`,
        message: () => detail,
        sound: "permission",
        sessionID: data.sessionID,
        event: event as unknown as Event,
      })
    })

    const stopForm = context.data.on("form.created", (event) => {
      const form = event.data?.form as
        { id?: string; sessionID?: string; metadata?: { kind?: string } } | undefined
      if (form?.metadata?.kind !== "question") return
      if (!form.sessionID) return
      void alert({
        title: (label) => `Question from ${label}`,
        message: () => "Waiting for your input",
        sound: "question",
        sessionID: form.sessionID,
        event: event as unknown as Event,
      })
    })

    return () => {
      stopSucceeded()
      stopFailed()
      stopPermission()
      stopForm()
    }
  },
})
