import { describe, expect, it } from "vitest";
import {
  decodeSubtitleBytes,
  srtToVtt,
  toWebVtt,
} from "@/lib/media/subtitles";

describe("subtitle conversion", () => {
  it("converts SRT timestamps and adds a WEBVTT header", () => {
    const srt = "1\n00:00:01,000 --> 00:00:03,500\nHello <i>world</i>\n\n2\n00:00:04,000 --> 00:00:06,000\nSecond\n";
    const vtt = srtToVtt(srt);
    expect(vtt.startsWith("WEBVTT\n\n")).toBe(true);
    expect(vtt).toContain("00:00:01.000 --> 00:00:03.500");
    expect(vtt).toContain("00:00:04.000 --> 00:00:06.000");
    expect(vtt).toContain("Hello <i>world</i>");
  });

  it("leaves an existing WebVTT file intact", () => {
    const vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nAlready text\n";
    expect(toWebVtt(vtt)).toBe(vtt);
  });

  it("strips a BOM and normalises CRLF", () => {
    const srt = "\uFEFF1\r\n00:00:01,000 --> 00:00:02,000\r\nHi\r\n";
    const vtt = srtToVtt(srt);
    expect(vtt.startsWith("WEBVTT")).toBe(true);
    expect(vtt).not.toContain("\r");
    expect(vtt).not.toContain("\uFEFF");
  });

  it("decodes UTF-16LE subtitle bytes", () => {
    const text = "WEBVTT\n\nhello\n";
    const buffer = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]);
    expect(decodeSubtitleBytes(new Uint8Array(buffer))).toBe(text);
  });

  it("decodes UTF-8 with BOM", () => {
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("WEBVTT\n")]);
    expect(decodeSubtitleBytes(new Uint8Array(bytes))).toBe("WEBVTT\n");
  });
});
