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
  /** Part of the six-repository bundle that CloudStream Pro seeds on first install. */
  proDefault?: boolean;
}

export const SUGGESTED_REPOSITORIES: SuggestedRepository[] = [
  {
    url: "https://raw.githubusercontent.com/phisher98/cloudstream-extensions-phisher/builds/repo.json",
    name: "Phisher Repo",
    description: "Large multilingual repository with English, Hindi and regional providers.",
    language: "Multilingual",
    pluginCount: 94,
    proDefault: true,
  },
  {
    url: "https://raw.githubusercontent.com/self-similarity/MegaRepo/builds/repo.json",
    name: "MegaRepo",
    description: "CloudStream Pro's bundled community repository.",
    language: "Multilingual",
    pluginCount: 1,
    proDefault: true,
  },
  {
    url: "https://raw.githubusercontent.com/CranberrySoup/AniyomiCompatExtension/master/repo.json",
    name: "Aniyomi Compat",
    description: "Runs compatible Aniyomi/Mihon extensions inside CloudStream.",
    language: "Anime",
    pluginCount: 1,
    proDefault: true,
  },
  {
    url: "https://raw.githubusercontent.com/SaurabhKaperwan/CSX/builds/CS.json",
    name: "CSX / Desi",
    description: "Indian and Bollywood providers, seeded by CloudStream Pro.",
    language: "Hindi",
    pluginCount: 5,
    proDefault: true,
  },
  {
    url: "https://raw.githubusercontent.com/mouradchaouche/cloudstream-frenchrepo/main/repo.json",
    name: "AMSC French",
    description: "French-language films and series providers.",
    language: "French",
    pluginCount: 7,
    proDefault: true,
  },
  {
    url: "https://raw.githubusercontent.com/Gian-Fr/ItalianProvider/builds/repo.json",
    name: "Italian providers",
    description: "Italian film and series providers.",
    language: "Italian",
    pluginCount: 2,
    proDefault: true,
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
    pluginCount: 82,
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
  {
    url: "https://raw.githubusercontent.com/admknight/CloudstreamExtensions/master/repo.json",
    name: "Adam Knight Mega Repo",
    description:
      "Automatically updated mega collection spanning Indian, Arabic, Asian and Western providers.",
    language: "Multilingual",
    pluginCount: 543,
  },
  {
    url: "https://raw.githubusercontent.com/Asm0d3usX/CloudX/builds/repo.json",
    name: "CloudX",
    description: "General-purpose English and multilingual movie and series providers.",
    language: "Multilingual",
    pluginCount: 18,
  },
  {
    url: "https://raw.githubusercontent.com/Saloo1575/SalooRepo/main/repo.json",
    name: "SalooRepo",
    description: "Turkish and anime providers, including a Blender Studio source.",
    language: "Turkish",
    pluginCount: 7,
  },
  {
    url: "https://raw.githubusercontent.com/baristomruk-max/BTVault/main/repo.json",
    name: "BTVault",
    description: "Turkish film, series, anime and documentary providers.",
    language: "Turkish",
    pluginCount: 31,
  },
  {
    url: "https://raw.githubusercontent.com/Wiojelt/TurkSpor/main/repo.json",
    name: "TurkSpor",
    description: "Turkish live sports and broadcast providers.",
    language: "Turkish",
    pluginCount: 46,
  },
  {
    url: "https://raw.githubusercontent.com/anisector/Anz/main/repo.json",
    name: "Anizium",
    description: "Anime-focused provider repository.",
    language: "Anime",
    pluginCount: 1,
  },
  {
    url: "https://raw.githubusercontent.com/Sushan64/NetMirror-Extension/refs/heads/builds/Netflix.json",
    name: "NetMirror",
    description: "Single-provider extension for Netflix-style catalogue browsing.",
    language: "Multilingual",
    pluginCount: 1,
  },
  {
    url: "https://raw.githubusercontent.com/KSHITIJ8473/raghav/builds/repo.json",
    name: "Raghav Repo",
    description: "Hindi and English movie providers plus anime sources.",
    language: "Hindi",
    pluginCount: 38,
  },
  {
    url: "https://eclipsia.dpdns.org/repo.json",
    name: "Eclipsia",
    description: "Compact multilingual repository for movies, series and anime.",
    language: "Multilingual",
    pluginCount: 5,
  },
  {
    url: "https://raw.githubusercontent.com/dipender98/Indflix/builds/repo.json",
    name: "Indflix",
    description: "Indian film providers including IndStream and Vegamovies mirrors.",
    language: "Hindi",
    pluginCount: 2,
  },
  {
    url: "https://raw.githubusercontent.com/doGior/doGiorsHadEnough/refs/heads/builds/repo.json",
    name: "doGior's Had Enough",
    description: "Italian streaming and anime providers.",
    language: "Italian",
    pluginCount: 15,
  },
  {
    url: "https://raw.githubusercontent.com/redblacker8/storm-ext/refs/heads/builds/repo.json",
    name: "Storm Extension Fork",
    description: "Latin American and Spanish movies, series and live TV.",
    language: "Spanish",
    pluginCount: 39,
  },
  {
    url: "https://raw.githubusercontent.com/Reflex755/ReflexRepo/refs/heads/builds/repo.json",
    name: "Reflex Repo",
    description: "Small English repository of community movie providers.",
    language: "English",
    pluginCount: 2,
  },
  {
    url: "https://raw.githubusercontent.com/FlummoxGamer/FLUMMOX-Repo/builds/repo.json",
    name: "FLUMMOX Repo",
    description: "General English and anime providers.",
    language: "English",
    pluginCount: 2,
  },
  {
    url: "https://raw.githubusercontent.com/kotlinsyd/plaviohd/builds/repo.json",
    name: "PlavioHD",
    description: "Large English and multilingual movie and series collection.",
    language: "Multilingual",
    pluginCount: 46,
  },
  {
    url: "https://raw.githubusercontent.com/redowan99/Redowan-CloudStream/master/repo.json",
    name: "Redowan's BDIX Repo",
    description: "Bangladeshi BDIX servers streaming movies, series and live TV.",
    language: "Bengali",
    pluginCount: 14,
  },
  {
    url: "https://raw.githubusercontent.com/techmind09/hungrysturdy/main/repo.json",
    name: "Hungry Birds Extensions",
    description: "Arabic and English movie and series providers.",
    language: "Arabic",
    pluginCount: 4,
  },
  {
    url: "https://raw.githubusercontent.com/Abodabodd/re-3arabi/main/repo.json",
    name: "3rabi",
    description: "Arabic movie and series providers with subtitles.",
    language: "Arabic",
    pluginCount: 46,
  },
  {
    url: "https://raw.githubusercontent.com/mo7AmMeD64/cs-ar/main/repo/repo.json",
    name: "CS-AR",
    description: "Arabic streaming providers for films, series and anime.",
    language: "Arabic",
    pluginCount: 36,
  },
  {
    url: "https://raw.githubusercontent.com/mehdigm4life/mehdigm-stream/main/Mehdi.json",
    name: "Mehdi GM",
    description: "Arabic destination repository bundling film, series and anime providers.",
    language: "Arabic",
    pluginCount: 27,
  },
  {
    url: "https://raw.githubusercontent.com/yorik100/Cloudstream/refs/heads/builds/repo.json",
    name: "French Providers Repository",
    description: "French-language streaming providers.",
    language: "French",
    pluginCount: 5,
  },
  {
    url: "https://raw.githubusercontent.com/Bnyro/GermanProviders/refs/heads/master/repo.json",
    name: "German Providers",
    description: "German public and private broadcast archives and streaming sites.",
    language: "German",
    pluginCount: 25,
  },
  {
    url: "https://raw.githubusercontent.com/NivinCNC/CNCVerse-Cloud-Stream-Extension/refs/heads/builds/CNC.json",
    name: "CNCVerse",
    description: "All-language provider bundle maintained by CNCVerse.",
    language: "Multilingual",
    pluginCount: 47,
  },
  {
    url: "https://raw.githubusercontent.com/ManusClawAI/CloudStream-MegaRepo/main/repo.json",
    name: "ManusClaw MegaRepo",
    description: "Large repository indexing hundreds of community providers.",
    language: "Multilingual",
    pluginCount: 352,
  },
  {
    url: "https://raw.githubusercontent.com/med1245/cartoonyrepo/builds/repo.json",
    name: "Cartoony Repo",
    description: "Arabic cartoons and children's shows.",
    language: "Arabic",
    pluginCount: 12,
  },
  {
    url: "https://raw.githubusercontent.com/F0Rextasy/bigbullapp-cs/refs/heads/master/repo.json",
    name: "BigBullApp",
    description: "Large Indian repository covering Hindi, Tamil, Telugu and English releases.",
    language: "Hindi",
    pluginCount: 136,
  },
];
