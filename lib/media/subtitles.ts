export function decodeSubtitleBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

export function srtToVtt(input: string): string {
  const normalized = input
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/^WEBVTT.*$/m, "")
    .trim();

  const converted = normalized
    .replace(
      /(^|\n)(\d{1,2}:\d{2}:\d{2}),(\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}),(\d{1,3})([^\n]*)/g,
      "$1$2.$3 --> $4.$5$6",
    )
    .replace(
      /(^|\n)(\d{1,2}:\d{2}),(\d{1,3})\s*-->\s*(\d{1,2}:\d{2}),(\d{1,3})([^\n]*)/g,
      "$1$2:$3.000 --> $4:$5.000$6",
    );

  return `WEBVTT\n\n${converted}\n`;
}

export function toWebVtt(input: string): string {
  if (/^\uFEFF?WEBVTT/.test(input.trimStart())) {
    return input.replace(/^\uFEFF/, "");
  }
  return srtToVtt(input);
}
