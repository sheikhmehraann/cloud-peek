import { encodeMediaKey } from "@/lib/media/id";
import type {
  Episode,
  MediaDetails,
  MediaSummary,
  Provider,
  PublicDetails,
  PublicEpisode,
  PublicSeason,
  PublicSummary,
} from "@/lib/providers/types";

export function toPublicSummary(provider: Provider, item: MediaSummary): PublicSummary {
  return {
    key: encodeMediaKey(provider.manifest.id, item.itemId),
    provider: { id: provider.manifest.id, name: provider.manifest.name },
    title: item.title,
    type: item.type,
    year: item.year ?? null,
    poster: item.poster ?? null,
    rating: item.rating ?? null,
  };
}

function toPublicEpisode(episode: Episode): PublicEpisode {
  return {
    id: episode.id,
    title: episode.title,
    season: episode.season,
    number: episode.number,
    poster: episode.poster ?? null,
    durationSeconds: episode.durationSeconds ?? null,
  };
}

function toPublicSeasons(details: MediaDetails): PublicSeason[] | undefined {
  if (!details.seasons || details.seasons.length === 0) return undefined;
  return details.seasons.map((season) => ({
    number: season.number,
    episodes: season.episodes.map(toPublicEpisode),
  }));
}

export function toPublicDetails(provider: Provider, details: MediaDetails): PublicDetails {
  return {
    key: encodeMediaKey(provider.manifest.id, details.itemId),
    provider: { id: provider.manifest.id, name: provider.manifest.name },
    title: details.title,
    type: details.type,
    year: details.year ?? null,
    poster: details.poster ?? null,
    backdrop: details.backdrop ?? null,
    description: details.description ?? null,
    genres: details.genres ?? [],
    cast: details.cast ?? [],
    rating: details.rating ?? null,
    runtimeMinutes: details.runtimeMinutes ?? null,
    seasons: toPublicSeasons(details),
  };
}

export function findEpisode(
  details: MediaDetails,
  seasonNumber?: number,
  episodeNumber?: number,
): Episode | null {
  if (!details.seasons || details.seasons.length === 0) return null;
  // Cinemeta lists "Specials" as season 0, so a POST without a season used to
  // resolve to a making-of clip and return almost no torrents. Default to the
  // first real season, and only fall back to specials when nothing else exists.
  const season =
    (seasonNumber !== undefined
      ? details.seasons.find((entry) => entry.number === seasonNumber)
      : undefined) ??
    details.seasons.find((entry) => entry.number > 0) ??
    details.seasons[0];
  if (!season || season.episodes.length === 0) return null;
  const episode = season.episodes.find((entry) => entry.number === episodeNumber) ?? season.episodes[0];
  return episode ?? null;
}

export function findNextEpisode(details: MediaDetails, current: Episode): PublicEpisode | null {
  if (!details.seasons) return null;
  const flat: Episode[] = [...details.seasons]
    .sort((a, b) => a.number - b.number)
    .flatMap((season) => [...season.episodes].sort((a, b) => a.number - b.number));
  const index = flat.findIndex(
    (entry) => entry.season === current.season && entry.number === current.number,
  );
  if (index === -1 || index >= flat.length - 1) return null;
  return toPublicEpisode(flat[index + 1]);
}

export { toPublicEpisode };
