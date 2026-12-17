import { describe, expect, it } from "vitest";
import { movieBoxPlayQuery } from "@/lib/providers/moviebox-play";

describe("MovieBox play query", () => {
  it("declares codec support and signing mode so dub subjects return streams", () => {
    const query = movieBoxPlayQuery({
      subjectId: "960568213295846248",
      detailPath: "avengers-doomsday-hindi-cam-M0SiZ3ApX81",
      season: 0,
      episode: 0,
    });
    const params = new URLSearchParams(query);
    expect(params.get("subjectId")).toBe("960568213295846248");
    expect(params.get("detailPath")).toBe("avengers-doomsday-hindi-cam-M0SiZ3ApX81");
    expect(params.get("se")).toBe("0");
    expect(params.get("ep")).toBe("0");
    expect(params.get("streamSignType")).toBe("1");
    expect(params.get("supportCodecs[hevc]")).toBe("1");
    expect(params.get("supportCodecs[h264]")).toBe("1");
  });

  it("encodes detail paths and keeps episode selection", () => {
    const params = new URLSearchParams(
      movieBoxPlayQuery({
        subjectId: "42",
        detailPath: "show/path?x=1",
        season: 2,
        episode: 5,
      }),
    );
    expect(params.get("detailPath")).toBe("show/path?x=1");
    expect(params.get("se")).toBe("2");
    expect(params.get("ep")).toBe("5");
  });
});
