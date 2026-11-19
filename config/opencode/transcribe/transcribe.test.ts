import { describe, expect, test } from "bun:test";
import { displayName, isRecording, parseTranscript, transcriptBlock } from "./transcribe.js";

describe("isRecording", () => {
  test("accepts a named audio file", () => {
    expect(isRecording({ uri: "file:///tmp/x", name: "meeting.m4a" })).toBe(true);
  });

  test("accepts a data URL by media type", () => {
    expect(isRecording({ uri: "data:audio/webm;base64,AAAA" })).toBe(true);
  });

  test("accepts a file URL by extension", () => {
    expect(isRecording({ uri: "file:///tmp/note%20one.wav" })).toBe(true);
  });

  test("rejects text and images", () => {
    expect(isRecording({ uri: "file:///tmp/README.md", name: "README.md" })).toBe(false);
    expect(isRecording({ uri: "data:image/png;base64,AAAA" })).toBe(false);
  });

  test("rejects an unknown URL", () => {
    expect(isRecording({ uri: "https://example.com/x.wav" })).toBe(false);
  });
});

describe("displayName", () => {
  test("prefers the attachment name", () => {
    expect(displayName({ uri: "file:///tmp/a.wav", name: "take two.wav" })).toBe("take two.wav");
  });

  test("falls back to the file name", () => {
    expect(displayName({ uri: "file:///tmp/note%20one.wav" })).toBe("note one.wav");
  });

  test("names an unnamed data URL", () => {
    expect(displayName({ uri: "data:audio/wav;base64,AAAA" })).toBe("recording");
  });
});

describe("parseTranscript", () => {
  test("reads the Hex JSON reply", () => {
    expect(parseTranscript('{"version":4,"status":"transcript","text":" Ship it. "}')).toBe("Ship it.");
  });

  test("accepts a plain-text transcriber", () => {
    expect(parseTranscript("Ship it.\n")).toBe("Ship it.");
  });

  test("rejects an empty reply", () => {
    expect(() => parseTranscript("   ")).toThrow("no text");
  });

  test("rejects an empty transcript", () => {
    expect(() => parseTranscript('{"text":"  "}')).toThrow("no speech");
  });
});

describe("transcriptBlock", () => {
  test("labels one transcript", () => {
    expect(transcriptBlock([{ name: "a.wav", text: "Hello." }])).toBe("Transcript of a.wav:\nHello.");
  });

  test("separates several transcripts", () => {
    const block = transcriptBlock([
      { name: "a.wav", text: "One." },
      { name: "b.m4a", text: "Two." },
    ]);
    expect(block).toBe("Transcript of a.wav:\nOne.\n\nTranscript of b.m4a:\nTwo.");
  });
});
