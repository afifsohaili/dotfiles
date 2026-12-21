import { Plugin } from "@opencode/plugin"
import { searchWeb } from "./search.ts"

export default Plugin.define({
  id: "openrouter-websearch",
  async setup(ctx) {
    const resolveApiKey = async () => {
      const connection = await ctx.integration.connection.active("openrouter")
      const credential = connection ? await ctx.integration.connection.resolve(connection) : undefined
      if (credential?.type === "key") return credential.key
      const envKey = process.env.OPENROUTER_API_KEY
      return envKey && envKey.length > 0 ? envKey : undefined
    }

    await ctx.websearch.transform((editor) => {
      editor.add({
        id: "openrouter",
        name: "OpenRouter",
        execute: async ({ query }, { signal }) => {
          const apiKey = await resolveApiKey()
          if (!apiKey) {
            throw new Error(
              'OpenRouter web search is not connected: no OpenRouter credential found. Run `opencode auth login openrouter`, then retry.',
            )
          }
          return searchWeb({ query, apiKey, signal })
        },
      })
    })
  },
})
