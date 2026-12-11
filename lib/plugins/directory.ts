/**
 * A short, curated directory of public CloudStream-format repositories.
 *
 * These repositories publish Android `.cs3` extensions, which a browser cannot
 * execute. Cloud Peek reads their manifests so their catalogue is visible, and
 * installs only entries that point at a browser plugin (`webUrl`). The counts
 * are informational snapshots and change upstream.
 */
export interface SuggestedRepository {
  url: string;
  name: string;
  description: string;
  language: string;
  pluginCount: number;
}

export const SUGGESTED_REPOSITORIES: SuggestedRepository[] = [
  {
    url: "https://raw.githubusercontent.com/phisher98/cloudstream-extensions-phisher/builds/repo.json",
    name: "Phisher Repo",
    description: "Large multilingual repository with English, Hindi and regional providers.",
    language: "Multilingual",
    pluginCount: 93,
  },
  {
    url: "https://raw.githubusercontent.com/Kraptor123/Cs-Karma/master/repo.json",
    name: "cs-karma",
    description: "Mixed-genre community extensions collected by Kraptor123.",
    language: "Multilingual",
    pluginCount: 34,
  },
  {
    url: "https://raw.githubusercontent.com/CakesTwix/cloudstream-extensions-uk/master/repo.json",
    name: "CakesTwix",
    description: "Ukrainian films, series and animation providers.",
    language: "Ukrainian",
    pluginCount: 22,
  },
  {
    url: "https://raw.githubusercontent.com/HatsuneMikuUwU/AnimeX/master/repo.json",
    name: "AnimeX",
    description: "Anime-focused CloudStream extensions.",
    language: "Anime",
    pluginCount: 17,
  },
  {
    url: "https://raw.githubusercontent.com/ramailo1/arprov/main/repo.json",
    name: "Arabic CloudStream Repo",
    description: "Arabic-language films and series providers.",
    language: "Arabic",
    pluginCount: 25,
  },
  {
    url: "https://raw.githubusercontent.com/Emre-Kahveci/CloudStreamHub/main/repo.json",
    name: "CloudStream TR",
    description: "Turkish providers for films, series and live TV.",
    language: "Turkish",
    pluginCount: 25,
  },
  {
    url: "https://raw.githubusercontent.com/Latrixz/cloudstream-asian/code/repo.json",
    name: "CloudStream Asian",
    description: "Asian drama, anime and movie providers.",
    language: "Asian",
    pluginCount: 79,
  },
  {
    url: "https://raw.githubusercontent.com/JoeTinnySpace/cloudstream-extensions-hexated/main/repo.json",
    name: "Hexated providers",
    description: "Mirror of the popular hexated multilingual collection.",
    language: "Multilingual",
    pluginCount: 86,
  },
  {
    url: "https://raw.githubusercontent.com/Luna712/Luna712-CloudStream-Extensions/master/repo.json",
    name: "Luna712",
    description: "Small personal repository of community extensions.",
    language: "English",
    pluginCount: 2,
  },
];
