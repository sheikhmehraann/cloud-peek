import { describe, expect, it } from "vitest";
import {
  parsePeerTubeItemId,
  peerTubeDetails,
  peerTubeItemId,
  peerTubeSources,
  peerTubeSubtitles,
  peerTubeSummary,
  type PeerTubeInstance,
  type PeerTubeVideo,
} from "@/lib/providers/peertube-parse";

const instance: PeerTubeInstance = {
  host: "video.blender.org",
  label: "Blender open movies",
  homeQuery: "open movie",
  homeSort: "-match",
};

const video: PeerTubeVideo = {
  uuid: "3d95fb3d-c866-42c8-9db1-fe82f48ccb95",
  name: "Spring - Blender Open Movie",
  description: "Blender Studio's open movie about a shepherd girl.",
  duration: 464,
  publishedAt: "2019-04-04T10:00:00.000Z",
  thumbnailPath: "/lazy-static/thumbnails/spring.jpg",
  previewPath: "/lazy-static/previews/spring.jpg",
  category: { label: "Art" },
  tags: ["animation", "blender"],
  channel: { displayName: "Blender" },
  files: [
    {
      fileUrl: "https://video.blender.org/object-storage/web_videos/spring-360.mp4",
      size: 12_000_000,
      resolution: { id: 360, label: "360p" },
    },
    {
      fileUrl: "https://video.blender.org/object-storage/web_videos/spring-1080.mp4",
      size: 348_000_000,
      resolution: { id: 1080, label: "1080p" },
    },
    {
      fileUrl: "https://video.blender.org/object-storage/web_videos/spring-audio.mp3",
      size: 4_000_000,
      resolution: { id: 0, label: "Audio only" },
    },
  ],
  streamingPlaylists: [
    {
      playlistUrl:
        "https://video.blender.org/object-storage/streaming_playlists/hls/spring/master.m3u8",
    },
  ],
  captions: [
    {
      captionPath: "/lazy-static/captions/spring-en.vtt",
      language: { id: "en", label: "English" },
    },
  ],
};

describe("PeerTube mapping", () => {
  it("round-trips instance and uuid through the item id", () => {
    const itemId = peerTubeItemId("video.blender.org", video.uuid!);
    expect(parsePeerTubeItemId(itemId)).toEqual({
      host: "video.blender.org",
      uuid: video.uuid,
    });
    expect(parsePeerTubeItemId("no-separator")).toBeNull();
    expect(parsePeerTubeItemId("https://bad.host|short")).toBeNull();
  });

  it("builds a summary with absolute poster and year", () => {
    const summary = peerTubeSummary(video, instance);
    expect(summary).toMatchObject({
      itemId: peerTubeItemId("video.blender.org", video.uuid!),
      title: "Spring - Blender Open Movie",
      type: "movie",
      year: 2019,
      poster: "https://video.blender.org/lazy-static/thumbnails/spring.jpg",
    });
  });

  it("orders video files by resolution and appends the HLS playlist", () => {
    const sources = peerTubeSources(video, instance);
    expect(sources.map((source) => source.quality)).toEqual(["1080p", "360p", "Auto"]);
    expect(sources[0]).toMatchObject({
      type: "mp4",
      kind: "http",
      url: "https://video.blender.org/object-storage/web_videos/spring-1080.mp4",
      note: "video.blender.org · 332 MB",
    });
    expect(sources[2]?.type).toBe("hls");
    expect(sources.some((source) => source.url.endsWith(".mp3"))).toBe(false);
  });

  it("maps captions to WebVTT subtitle sources", () => {
    const subtitles = peerTubeSubtitles(video, instance);
    expect(subtitles).toHaveLength(1);
    expect(subtitles[0]).toMatchObject({
      language: "en",
      label: "English",
      format: "vtt",
      url: "https://video.blender.org/lazy-static/captions/spring-en.vtt",
    });
  });

  it("encodes playable sources in streamData and derives runtime", () => {
    const details = peerTubeDetails(video, instance);
    expect(details?.runtimeMinutes).toBe(8);
    expect(details?.genres).toEqual(["Art", "animation", "blender"]);
    expect(details?.cast).toEqual(["Blender"]);
    const streamData = JSON.parse(details!.streamData!);
    expect(streamData.sources).toHaveLength(3);
    expect(streamData.subtitles).toHaveLength(1);
  });

  it("drops a video with no playable file", () => {
    const audioOnly: PeerTubeVideo = {
      ...video,
      files: [video.files![2]],
      streamingPlaylists: [],
    };
    expect(peerTubeDetails(audioOnly, instance)).toBeNull();
  });
});
