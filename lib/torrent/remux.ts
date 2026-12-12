import "server-only";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";

let cachedPath: string | null | undefined;

/**
 * Locate an ffmpeg binary. Preference order:
 *  1. FFMPEG_PATH environment variable
 *  2. the bundled `ffmpeg-static` package
 *  3. a project-local .tools/ffmpeg download
 *  4. `ffmpeg` on PATH
 */
export async function resolveFfmpeg(): Promise<string | null> {
  if (cachedPath !== undefined) return cachedPath;

  const configured = process.env.FFMPEG_PATH?.trim();
  if (configured && existsSync(configured)) {
    cachedPath = configured;
    return cachedPath;
  }

  try {
    const imported = (await import("ffmpeg-static")) as unknown as {
      default?: string | null;
    };
    if (imported.default && existsSync(imported.default)) {
      cachedPath = imported.default;
      return cachedPath;
    }
  } catch {
    // Package not installed; try the other locations.
  }

  const local = path.join(
    process.cwd(),
    ".tools",
    "ffmpeg",
    "bin",
    process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg",
  );
  if (existsSync(local)) {
    cachedPath = local;
    return cachedPath;
  }

  cachedPath = "ffmpeg";
  return cachedPath;
}

export interface RemuxHandle {
  stream: Readable;
  process: ChildProcessWithoutNullStreams;
}

/**
 * Remux an MKV/AVI torrent stream to fragmented MP4 so Chromium and Safari can
 * play it. Video is copied untouched (no quality loss, cheap CPU); audio is
 * converted to AAC because browsers cannot decode AC3/DTS.
 */
export function remuxToFragmentedMp4(
  input: Readable,
  ffmpeg: string,
  options: { realtime?: boolean } = {},
): RemuxHandle {
  const args = [
    "-hide_banner",
    "-loglevel",
    "error",
    // VOD must buffer ahead of playback. Pacing the input with `-re` capped
    // output at 1x, so a two-second network hiccup drained the buffer and
    // stalled the player; read as fast as the swarm allows instead.
    ...(options.realtime === true ? ["-re"] : []),
    // Probe just enough to identify the streams. The default 5 s / 5 MB
    // analysis delays the first byte of a remux, especially on a cold swarm.
    "-analyzeduration",
    "0",
    "-probesize",
    "1500000",
    "-fflags",
    "+genpts",
    "-i",
    "pipe:0",
    "-map",
    "0:v:0",
    "-map",
    "0:a:0?",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-ac",
    "2",
    "-movflags",
    "frag_keyframe+empty_moov+default_base_moof",
    "-f",
    "mp4",
    "pipe:1",
  ];
  const child = spawn(ffmpeg, args, { stdio: ["pipe", "pipe", "pipe"] });
  input.pipe(child.stdin);
  input.on("error", () => {
    child.kill("SIGKILL");
  });
  // Drain stderr so the process never blocks on a full pipe.
  child.stderr.resume();
  return { stream: child.stdout, process: child };
}
