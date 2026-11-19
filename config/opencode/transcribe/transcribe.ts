import { execFile } from "node:child_process";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);

const RECORDING_EXTENSIONS = new Set([
  ".aac",
  ".aif",
  ".aiff",
  ".caf",
  ".flac",
  ".m4a",
  ".mov",
  ".mp3",
  ".mp4",
  ".oga",
  ".ogg",
  ".opus",
  ".wav",
  ".webm",
]);

const MIME_EXTENSIONS: Record<string, string> = {
  "audio/aac": ".aac",
  "audio/aiff": ".aiff",
  "audio/flac": ".flac",
  "audio/mp4": ".m4a",
  "audio/mpeg": ".mp3",
  "audio/ogg": ".ogg",
  "audio/opus": ".opus",
  "audio/wav": ".wav",
  "audio/webm": ".webm",
  "audio/x-m4a": ".m4a",
  "audio/x-wav": ".wav",
  "video/quicktime": ".mov",
  "video/mp4": ".mp4",
};

export interface Attachment {
  readonly uri: string;
  readonly name?: string;
  readonly description?: string;
}

export interface TranscribeOptions {
  readonly command: readonly string[];
  readonly ffmpeg: string;
  readonly timeoutMs: number;
  readonly maxBytes: number;
}

export interface Transcript {
  readonly name: string;
  readonly text: string;
}

const dataMime = (uri: string): string => {
  const head = uri.slice("data:".length).split(";")[0] ?? "";
  return head.toLowerCase();
};

const localPath = (uri: string): string | undefined => {
  if (uri.startsWith("file:")) return fileURLToPath(uri);
  if (uri.startsWith("/")) return uri;
  return undefined;
};

export const isRecording = (file: Attachment): boolean => {
  if (RECORDING_EXTENSIONS.has(extname(file.name ?? "").toLowerCase())) return true;
  if (file.uri.startsWith("data:")) return dataMime(file.uri) in MIME_EXTENSIONS;
  const path = localPath(file.uri);
  return path !== undefined && RECORDING_EXTENSIONS.has(extname(path).toLowerCase());
};

export const displayName = (file: Attachment): string => {
  if (file.name?.trim()) return file.name.trim();
  const path = file.uri.startsWith("data:") ? undefined : localPath(file.uri);
  return path ? basename(path) : "recording";
};

// The transcriber is the only backend-specific part. Hex answers
// {"status":"transcript","text":"…"} for --json; a plain-text command still works.
export const parseTranscript = (stdout: string): string => {
  const trimmed = stdout.trim();
  if (!trimmed) throw new Error("transcriber returned no text");
  if (trimmed.startsWith("{")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed === "object" && parsed !== null && "text" in parsed) {
      const text = (parsed as { text: unknown }).text;
      if (typeof text !== "string") throw new Error("transcriber returned a non-string text field");
      if (!text.trim()) throw new Error("transcriber heard no speech");
      return text.trim();
    }
  }
  return trimmed;
};

export const transcriptBlock = (transcripts: readonly Transcript[]): string =>
  transcripts.map(({ name, text }) => `Transcript of ${name}:\n${text}`).join("\n\n");

const materialize = async (file: Attachment, dir: string): Promise<string> => {
  if (file.uri.startsWith("data:")) {
    const separator = file.uri.indexOf(",");
    if (separator === -1) throw new Error("attachment data URL has no payload");
    const payload = file.uri.slice(separator + 1);
    const extension = MIME_EXTENSIONS[dataMime(file.uri)] ?? ".bin";
    const path = join(dir, `input${extension}`);
    await writeFile(path, Buffer.from(payload, "base64"));
    return path;
  }
  const path = localPath(file.uri);
  if (!path) throw new Error(`unsupported attachment URL: ${file.uri.slice(0, 48)}`);
  return path;
};

const failure = (stage: string, cause: unknown): Error => {
  const error = cause as { stderr?: string; killed?: boolean };
  if (error.killed) return new Error(`${stage} timed out`, { cause });
  const detail = (error.stderr ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-2)
    .join(" ");
  return new Error(detail ? `${stage} failed: ${detail}` : `${stage} failed`, { cause });
};

const convert = async (input: string, output: string, options: TranscribeOptions): Promise<void> => {
  try {
    await exec(
      options.ffmpeg,
      ["-hide_banner", "-loglevel", "error", "-y", "-i", input, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", output],
      { timeout: options.timeoutMs, maxBuffer: 8 * 1024 * 1024 },
    );
  } catch (cause) {
    throw failure("ffmpeg", cause);
  }
};

const transcribeWav = async (wav: string, options: TranscribeOptions): Promise<string> => {
  const [binary, ...args] = options.command;
  if (!binary) throw new Error("transcribe.command is empty");
  try {
    const { stdout } = await exec(binary, [...args, wav], {
      timeout: options.timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
    });
    return parseTranscript(stdout);
  } catch (cause) {
    throw failure(binary, cause);
  }
};

export const transcribeAttachment = async (file: Attachment, options: TranscribeOptions): Promise<Transcript> => {
  const dir = await mkdtemp(join(tmpdir(), "opencode-transcribe-"));
  try {
    const source = await materialize(file, dir);
    const info = await stat(source);
    if (info.size > options.maxBytes) {
      throw new Error(
        `${displayName(file)} is ${(info.size / 1024 / 1024).toFixed(1)} MiB; the limit is ${(options.maxBytes / 1024 / 1024).toFixed(0)} MiB`,
      );
    }
    const wav = join(dir, "audio.wav");
    await convert(source, wav, options);
    return { name: displayName(file), text: await transcribeWav(wav, options) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};
