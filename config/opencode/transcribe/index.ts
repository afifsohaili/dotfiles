// Audio recordings attached to a prompt are transcribed before admission, so
// the model reads text instead of OpenCode's "unsupported attachment" note.
// The prompt hook is the only surface: no GUI, no send button, no auto-submit.
import { Plugin } from "@opencode/plugin";
import {
  isRecording,
  transcribeAttachment,
  transcriptBlock,
  type TranscribeOptions,
} from "./transcribe.js";

const DEFAULT_COMMAND = ["hex", "transcribe", "--json"];
const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;

const strings = (value: unknown, fallback: readonly string[]): readonly string[] => {
  if (!Array.isArray(value)) return fallback;
  const parts = value.filter((part): part is string => typeof part === "string" && part.length > 0);
  return parts.length > 0 ? parts : fallback;
};

const positive = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;

export default Plugin.define({
  id: "transcribe",
  async setup(ctx) {
    const options: TranscribeOptions = {
      command: strings(ctx.options.command, DEFAULT_COMMAND),
      ffmpeg: typeof ctx.options.ffmpeg === "string" ? ctx.options.ffmpeg : "ffmpeg",
      timeoutMs: positive(ctx.options.timeoutMs, DEFAULT_TIMEOUT_MS),
      maxBytes: positive(ctx.options.maxBytes, DEFAULT_MAX_BYTES),
    };
    const debug = ctx.options.debug === true;
    const dryRun = ctx.options.dryRun === true;

    await ctx.session.hook("prompt", async (event) => {
      const files = event.prompt.files ?? [];
      const recordings = files.filter(isRecording);
      if (recordings.length === 0) return;

      if (debug || dryRun) {
        const seen = recordings.map((file) => `${file.name ?? "?"} ${file.uri.slice(0, 64)}`).join(" | ");
        console.error(`[transcribe] ${recordings.length} recording(s): ${seen}`);
      }
      if (dryRun) return;

      const transcripts = [];
      for (const file of recordings) transcripts.push(await transcribeAttachment(file, options));

      event.prompt.files = files.filter((file) => !recordings.includes(file));
      const block = transcriptBlock(transcripts);
      const text = event.prompt.text.trim();
      event.prompt.text = text ? `${text}\n\n${block}` : block;
    });
  },
});
