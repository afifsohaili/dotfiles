/** @jsxImportSource @opentui/solid */
import { Plugin, usePlugin } from "@opencode/plugin/tui"
import { Rpc } from "@opencode/plugin/rpc"
import type { PortableDefinition } from "@opencode/schema/rpc"
import { Show, createSignal } from "solid-js"

const request = {
  type: "object",
  properties: { requestID: { type: "string" } },
  required: ["requestID"],
  additionalProperties: false,
} as const

const reply = {
  type: "object",
  properties: { accepted: { type: "boolean" } },
  required: ["accepted"],
  additionalProperties: false,
} as const

const Blindfold = Rpc.define({
  id: "blindfold",
  methods: {
    submit: {
      input: {
        type: "object",
        properties: {
          requestID: { type: "string" },
          value: { type: "string", minLength: 1 },
        },
        required: ["requestID", "value"],
        additionalProperties: false,
      },
      output: reply,
    },
    ack: { input: request, output: reply },
    cancel: { input: request, output: reply },
  },
  events: {
    requested: {
      schema: {
        type: "object",
        properties: {
          requestID: { type: "string" },
          sessionID: { type: "string" },
          name: { type: "string" },
          reason: { type: "string" },
        },
        required: ["requestID", "sessionID", "name", "reason"],
        additionalProperties: false,
      },
    },
    resolved: { schema: request },
  },
} as const) as unknown as PortableDefinition

type SecretRequest = {
  requestID: string
  sessionID: string
  name: string
  reason: string
}

type Location = { directory: string }
type CallOptions = { location: Location } | undefined

type BlindfoldClient = {
  ack(input: { requestID: string }, options?: CallOptions): Promise<{ accepted: boolean }>
  submit(input: { requestID: string; value: string }, options?: CallOptions): Promise<{ accepted: boolean }>
  cancel(input: { requestID: string }, options?: CallOptions): Promise<{ accepted: boolean }>
  events: {
    on(name: "requested", handler: (event: { data: SecretRequest; location?: Location }) => void): () => void
    on(name: "resolved", handler: (event: { data: { requestID: string } }) => void): () => void
  }
}

export default Plugin.define({
  id: "blindfold.masked",
  setup(ctx) {
    const blindfold = ctx.client.rpc(Blindfold) as unknown as BlindfoldClient
    let active: string | undefined

    const ask = async (secret: SecretRequest, location?: Location) => {
      const options = location ? { location } : undefined
      const ack = await blindfold.ack({ requestID: secret.requestID }, options)
      if (!ack.accepted) return

      active = secret.requestID
      await new Promise<void>((resolve) => {
        let settled = false

        const cancel = async () => {
          if (settled) return
          settled = true
          active = undefined
          await blindfold.cancel({ requestID: secret.requestID }, options).catch(() => undefined)
          ctx.ui.dialog.clear()
          resolve()
        }

        const submit = async (value: string) => {
          if (settled) return
          settled = true
          active = undefined

          try {
            const result = await blindfold.submit({ requestID: secret.requestID, value }, options)
            if (result.accepted) {
              ctx.ui.toast.show({
                variant: "success",
                title: "Secret stored",
                message: `${secret.name} is available to this session.`,
              })
            } else {
              ctx.ui.toast.show({
                variant: "warning",
                title: "Secret request",
                message: "The request expired or was answered elsewhere.",
              })
            }
          } catch {
            await blindfold.cancel({ requestID: secret.requestID }, options).catch(() => undefined)
            ctx.ui.toast.show({
              variant: "error",
              title: "Secret request",
              message: `Could not send ${secret.name}.`,
            })
          }

          ctx.ui.dialog.clear()
          resolve()
        }

        ctx.ui.dialog.show(
          () => <SecretDialog name={secret.name} reason={secret.reason} onSubmit={submit} />,
          () => {
            if (!settled) {
              void cancel()
            }
          },
        )
        ctx.ui.dialog.set({ size: "medium", centered: true })
      })
    }

    const stopRequested = blindfold.events.on("requested", (event) => {
      void ask(event.data, event.location).catch(() => {
        ctx.ui.toast.show({
          variant: "error",
          title: "Secret request",
          message: "Could not open the secret dialog.",
        })
      })
    })

    const stopResolved = blindfold.events.on("resolved", (event) => {
      if ((active ?? "") !== event.data.requestID) return
      active = undefined
      ctx.ui.dialog.clear()
    })

    return () => {
      stopRequested()
      stopResolved()
    }
  },
})

function SecretDialog(props: {
  name: string
  reason: string
  onSubmit: (value: string) => void
}) {
  const ctx = usePlugin()
  const [value, setValue] = createSignal("")
  const [reveal, setReveal] = createSignal(false)
  const [error, setError] = createSignal("")

  const submit = () => {
    const secret = value()
    if (!secret) {
      setError("Enter a value.")
      return
    }
    props.onSubmit(secret)
  }

  return (
    <box flexDirection="column" gap={1} paddingLeft={2} paddingRight={2} paddingBottom={1}>
      <box flexDirection="row" justifyContent="space-between" flexShrink={0}>
        <text>
          <b>Enter {props.name}</b>
        </text>
        <text>esc</text>
      </box>
      <text>{props.reason}</text>
      <box
        flexDirection="row"
        border={["left"]}
        paddingLeft={1}
        paddingRight={1}
        paddingTop={1}
        paddingBottom={1}
        overflow="hidden"
      >
        <Show when={value().length > 0}>
          <text flexShrink={1} minWidth={0} wrapMode="none">
            {reveal() ? value() : "•".repeat(Math.min(value().length, 200))}
          </text>
        </Show>
        <input
          focused
          flexShrink={0}
          maxLength={16384}
          placeholder="Paste or type secret"
          textColor="transparent"
          focusedTextColor="transparent"
          backgroundColor="transparent"
          focusedBackgroundColor="transparent"
          onInput={(text) => {
            setValue(text.replace(/[\r\n]/g, ""))
            setError("")
          }}
          onSubmit={submit}
          onKeyDown={(key) => {
            if (key.name !== "tab") return
            key.preventDefault()
            setReveal(!reveal())
          }}
        />
      </box>
      <Show when={error()}>
        <text fg={ctx.theme.text.feedback.error.base}>{error()}</text>
      </Show>
      <box flexDirection="row" gap={3} flexShrink={0}>
        <text>
          <span>enter</span> submit
        </text>
        <text>
          <span>tab</span> {reveal() ? "hide" : "show"}
        </text>
        <text>
          <span>esc</span> cancel
        </text>
      </box>
    </box>
  )
}
