import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_CONFIG } from "../src/assets/config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SRC_ASSETS = path.join(ROOT, "src", "assets");
const DATA_DIR = path.join(ROOT, "data");
const DIST_DIR = path.join(ROOT, "dist");
const TITLES_OUT_DIR = path.join(DIST_DIR, "movies");
const OMDB_CACHE_PATH = path.join(DATA_DIR, "omdb-cache.json");
const MOVIES_JSON_PATH = path.join(DATA_DIR, "movies.json");
const SAMPLE_JSON_PATH = path.join(DATA_DIR, "movies.sample.json");

const TMDB_API_KEY = (process.env.TMDB_API_KEY || "").trim();
const OMDB_API_KEY = (process.env.OMDB_API_KEY || "").trim();
const TMDB_REGION = (process.env.TMDB_REGION || SITE_CONFIG.defaultRegion || "IN").trim();
const MAX_MOVIES = Number.parseInt(process.env.MAX_MOVIES || "40", 10) || 40;
const RAW_SITE_URL = (process.env.SITE_URL || SITE_CONFIG.siteUrl || "").trim();
const SITE_URL = RAW_SITE_URL.replace(/\/+$/, "");

const OMDB_TTL_RECENT_MS = 1 * 24 * 60 * 60 * 1000; // < 60 days old: refresh daily
const OMDB_TTL_ARCHIVE_MS = 7 * 24 * 60 * 60 * 1000; // 2-12 months old: refresh weekly
const OMDB_TTL_CLASSIC_MS = 30 * 24 * 60 * 60 * 1000; // > 1 year old: refresh monthly

function getOmdbTtlMs(releaseDate) {
  if (!releaseDate) return OMDB_TTL_RECENT_MS;
  const parsed = Date.parse(`${releaseDate}T00:00:00Z`);
  if (Number.isNaN(parsed)) return OMDB_TTL_RECENT_MS;
  const ageDays = (Date.now() - parsed) / (24 * 60 * 60 * 1000);
  if (ageDays > 365) return OMDB_TTL_CLASSIC_MS;
  if (ageDays >= 60) return OMDB_TTL_ARCHIVE_MS;
  return OMDB_TTL_RECENT_MS;
}

const STATUS_LABELS = {
  now_playing: "Now Streaming",
  upcoming: "Upcoming",
  popular: "Popular",
};

const OTT_BRANDS = SITE_CONFIG.ottBrands || {
  Netflix: { color: "#E50914" },
  JioHotstar: { color: "#1F80E0" },
  "Prime Video": { color: "#00A8E1" },
  SonyLIV: { color: "#A855F7" },
  ZEE5: { color: "#EC4899" },
};

const PROVIDER_MATCHERS = [
  { key: "Netflix", match: /netflix/i },
  { key: "JioHotstar", match: /jiohotstar|hotstar|jiocinema/i },
  { key: "Prime Video", match: /amazon prime video|prime video/i },
  { key: "SonyLIV", match: /sonyliv|sony liv/i },
  { key: "ZEE5", match: /zee5|zee 5/i },
];

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeXml(value) {
  return escapeHtml(value);
}

function safeUrl(raw) {
  if (!raw || typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (trimmed.startsWith("./") || trimmed.startsWith("../")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href;
    }
  } catch {
    return "";
  }
  return "";
}

function safeJsonLd(obj) {
  return JSON.stringify(obj).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e");
}

function slugify(text) {
  return String(text || "title")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72) || "title";
}

function getYear(dateStr) {
  const match = /^(\d{4})/.exec(String(dateStr || ""));
  return match ? match[1] : "";
}

function formatDate(dateStr) {
  if (!dateStr) return "TBA";
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return new Intl.DateTimeFormat("en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

function formatRuntime(minutes, type = "Movie") {
  const mins = Number(minutes);
  if (!Number.isFinite(mins) || mins <= 0) return "";
  if (type === "Series") return `${mins}m/ep`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function parseVoteCount(votesStr) {
  if (!votesStr) return null;
  const raw = String(votesStr).trim().toUpperCase().replaceAll(",", "").replaceAll("+", "");
  const match = /^(\d+(?:\.\d+)?)\s*([KM])?$/.exec(raw);
  if (match) {
    const base = Number.parseFloat(match[1]);
    const mult = match[2] === "M" ? 1_000_000 : match[2] === "K" ? 1_000 : 1;
    const num = Math.round(base * mult);
    return Number.isFinite(num) && num > 0 ? num : null;
  }
  const digits = raw.replace(/[^\d]/g, "");
  const num = Number.parseInt(digits, 10);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function formatCompactVotes(votesStr) {
  const num = parseVoteCount(votesStr);
  if (!num) return String(votesStr || "");
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (num >= 10_000) return `${Math.round(num / 1_000)}K`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(num);
}

function parseRatingValue(ratingStr) {
  if (!ratingStr || ratingStr === "N/A") return null;
  const num = Number.parseFloat(ratingStr);
  return Number.isFinite(num) && num >= 0 && num <= 10 ? num : null;
}

function getRatingTier(scoreValue) {
  const num = Number.parseFloat(scoreValue);
  if (!Number.isFinite(num) || num <= 0) return "unrated";
  if (num >= 7.5) return "high";
  if (num >= 6.0) return "mid";
  return "low";
}

function hueFromId(id) {
  const n = Number(id) || 0;
  return (n * 53) % 360;
}

function languageName(code) {
  if (!code) return "";
  if (code.length > 3) return code;
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) || code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

function detectOttProvider(watchProvidersObj, region) {
  const regionData = watchProvidersObj?.results?.[region] || watchProvidersObj?.results?.IN;
  if (!regionData) return null;
  const list = [
    ...(regionData.flatrate || []),
    ...(regionData.free || []),
    ...(regionData.ads || []),
    ...(regionData.rent || []),
  ];
  for (const matcher of PROVIDER_MATCHERS) {
    if (list.some((p) => matcher.match.test(p?.provider_name || ""))) {
      return matcher.key;
    }
  }
  return list[0]?.provider_name || null;
}

function getOttColor(ott) {
  return OTT_BRANDS[ott]?.color || "#F59E0B";
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url.replace(/api_key=[^&]+|apikey=[^&]+/gi, "KEY_REDACTED")}`);
  }
  return res.json();
}

async function loadOmdbCache() {
  try {
    return JSON.parse(await fs.readFile(OMDB_CACHE_PATH, "utf8"));
  } catch {
    return {};
  }
}

async function saveOmdbCache(cache) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(OMDB_CACHE_PATH, `${JSON.stringify(cache, null, 2)}\n`, "utf8");
}

async function fetchOmdbData(imdbId, cache, releaseDate = "") {
  if (!OMDB_API_KEY || !imdbId) return null;

  const existing = cache[imdbId];
  const now = Date.now();
  const ttlMs = getOmdbTtlMs(releaseDate);
  if (existing && typeof existing.fetchedAt === "number" && now - existing.fetchedAt < ttlMs && existing.data) {
    return existing.data;
  }

  const url = `https://www.omdbapi.com/?i=${encodeURIComponent(imdbId)}&apikey=${encodeURIComponent(OMDB_API_KEY)}`;
  try {
    const data = await fetchJson(url);
    if (data && data.Response !== "False") {
      const rtEntry = Array.isArray(data.Ratings)
        ? data.Ratings.find((r) => r.Source === "Rotten Tomatoes")
        : null;
      const normalized = {
        imdbRating: data.imdbRating && data.imdbRating !== "N/A" ? data.imdbRating : null,
        imdbVotes: data.imdbVotes && data.imdbVotes !== "N/A" ? data.imdbVotes : null,
        metascore: data.Metascore && data.Metascore !== "N/A" ? data.Metascore : null,
        rottenTomatoes: rtEntry?.Value && rtEntry.Value !== "N/A" ? rtEntry.Value : null,
        rated: data.Rated && data.Rated !== "N/A" ? data.Rated : null,
      };
      cache[imdbId] = { fetchedAt: now, data: normalized };
      return normalized;
    }
  } catch (err) {
    console.warn(`OMDb lookup failed for ${imdbId}: ${err.message}`);
  }
  return existing?.data || null;
}

async function enrichExistingMovies() {
  const raw = JSON.parse(await fs.readFile(MOVIES_JSON_PATH, "utf8"));
  const movies = Array.isArray(raw?.movies) ? raw.movies : [];
  const base = "https://api.themoviedb.org/3";
  const omdbCache = OMDB_API_KEY ? await loadOmdbCache() : {};
  let tmdbSkipped = 0;
  let tmdbUpdated = 0;
  let omdbUpdated = 0;

  for (const movie of movies) {
    if (TMDB_API_KEY) {
      if (movie.posterUrl) {
        tmdbSkipped++;
      } else {
        const endpoint = movie.type === "Series" ? "tv" : "movie";
        const year = getYear(movie.releaseDate);
        const query = encodeURIComponent(movie.originalTitle || movie.title);
        const yearParam = year ? (endpoint === "tv" ? `&first_air_date_year=${year}` : `&year=${year}`) : "";
        const expectedLang = (movie.langCode || "").toLowerCase();

        const pickBestHit = (results) => {
          if (!Array.isArray(results) || results.length === 0) return null;
          if (expectedLang) {
            const langMatch =
              results.find((r) => r.original_language === expectedLang && r.poster_path) ||
              results.find((r) => r.original_language === expectedLang);
            if (langMatch) return langMatch;
            if (["ml", "ta", "te", "hi", "kn"].includes(expectedLang)) return null;
          }
          return results.find((r) => r.poster_path) || results[0];
        };

        try {
          let search = await fetchJson(
            `${base}/search/${endpoint}?api_key=${encodeURIComponent(TMDB_API_KEY)}&query=${query}${yearParam}&language=en-US`
          );
          let hit = pickBestHit(search.results);

          if (!hit && yearParam) {
            search = await fetchJson(
              `${base}/search/${endpoint}?api_key=${encodeURIComponent(TMDB_API_KEY)}&query=${query}&language=en-US`
            );
            hit = pickBestHit(search.results);
          }

          if (hit) {
            if (hit.poster_path) movie.posterUrl = `https://image.tmdb.org/t/p/w500${hit.poster_path}`;
            if (hit.backdrop_path && !movie.backdropUrl) {
              movie.backdropUrl = `https://image.tmdb.org/t/p/w1280${hit.backdrop_path}`;
            }
            if (!movie.imdbId) {
              const ext = await fetchJson(
                `${base}/${endpoint}/${hit.id}/external_ids?api_key=${encodeURIComponent(TMDB_API_KEY)}`
              );
              if (ext?.imdb_id) movie.imdbId = ext.imdb_id;
            }
            tmdbUpdated++;
          }
        } catch (err) {
          console.warn(`TMDB poster lookup skipped for "${movie.title}": ${err.message}`);
        }
      }
    }

    if (OMDB_API_KEY && movie.imdbId) {
      const omdb = await fetchOmdbData(movie.imdbId, omdbCache, movie.releaseDate);
      if (omdb) {
        if (omdb.imdbRating) movie.imdbRating = omdb.imdbRating;
        if (omdb.imdbVotes) movie.imdbVotes = omdb.imdbVotes;
        if (omdb.rottenTomatoes) movie.rottenTomatoes = omdb.rottenTomatoes;
        if (omdb.metascore) movie.metascore = omdb.metascore;
        if (omdb.rated) movie.rated = omdb.rated;
        omdbUpdated++;
      }
    }
  }

  if (OMDB_API_KEY) {
    await saveOmdbCache(omdbCache);
  }

  const dataset = {
    ...raw,
    isSample: false,
    generatedAt: new Date().toISOString(),
    movies,
  };
  await fs.writeFile(MOVIES_JSON_PATH, `${JSON.stringify(dataset, null, 2)}\n`, "utf8");
  if (TMDB_API_KEY) console.log(`TMDB enrich: skipped ${tmdbSkipped} (already have posters), updated ${tmdbUpdated}.`);
  if (OMDB_API_KEY) console.log(`OMDb enrich: updated ${omdbUpdated} titles (cached in data/omdb-cache.json for 3 days).`);
  return dataset;
}

async function loadExistingMoviesMap() {
  const byId = new Map();
  const byTitle = new Map();
  try {
    const raw = JSON.parse(await fs.readFile(MOVIES_JSON_PATH, "utf8"));
    for (const m of raw?.movies || []) {
      const mediaType = m.type === "Series" ? "tv" : "movie";
      if (m.id) byId.set(`${mediaType}:${m.id}`, m);
      if (m.title) byTitle.set(`${mediaType}:${slugify(m.title)}`, m);
    }
  } catch {
    // No existing movies.json yet
  }
  return { byId, byTitle };
}

async function fetchLiveTitles() {
  console.log(`Fetching latest movies & series from TMDB (region: ${TMDB_REGION}, max: ${MAX_MOVIES})...`);
  const base = "https://api.themoviedb.org/3";
  const q = `api_key=${encodeURIComponent(TMDB_API_KEY)}&language=en-US&region=${encodeURIComponent(TMDB_REGION)}`;
  const forceRefresh = process.env.FORCE_REFRESH === "true";
  const existingMap = await loadExistingMoviesMap();

  const [nowPlaying, upcoming, popularMovies, onAirTv, popularTv] = await Promise.all([
    fetchJson(`${base}/movie/now_playing?${q}&page=1`),
    fetchJson(`${base}/movie/upcoming?${q}&page=1`),
    fetchJson(`${base}/movie/popular?${q}&page=1`),
    fetchJson(`${base}/tv/on_the_air?api_key=${encodeURIComponent(TMDB_API_KEY)}&language=en-US&page=1`),
    fetchJson(`${base}/tv/popular?api_key=${encodeURIComponent(TMDB_API_KEY)}&language=en-US&page=1`),
  ]);

  const targets = [];
  const seen = new Set();
  const addItems = (items, mediaType, status, limit) => {
    let added = 0;
    for (const item of items || []) {
      const title = item?.title || item?.name;
      if (!item?.id || !title) continue;
      const key = `${mediaType}:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push({ id: item.id, title, mediaType, status });
      added++;
      if (added >= limit) break;
    }
  };

  addItems(nowPlaying.results, "movie", "now_playing", 14);
  addItems(onAirTv.results, "tv", "now_playing", 10);
  addItems(upcoming.results, "movie", "upcoming", 8);
  addItems(popularMovies.results, "movie", "popular", 8);
  addItems(popularTv.results, "tv", "popular", 8);

  const selected = targets.slice(0, MAX_MOVIES);
  const omdbCache = await loadOmdbCache();
  const usedSlugs = new Set();
  const movies = [];
  let reusedCount = 0;
  let fetchedCount = 0;

  for (const target of selected) {
    try {
      const isTv = target.mediaType === "tv";
      const existing =
        existingMap.byId.get(`${target.mediaType}:${target.id}`) ||
        existingMap.byTitle.get(`${target.mediaType}:${slugify(target.title)}`);

      // Skip TMDB detail API call if we already have this title's full data + poster
      if (!forceRefresh && existing && existing.posterUrl && existing.overview) {
        const omdb = existing.imdbId ? await fetchOmdbData(existing.imdbId, omdbCache, existing.releaseDate) : null;
        let slug = existing.slug || slugify(existing.title);
        if (usedSlugs.has(slug)) slug = `${slug}-${target.mediaType}-${existing.id}`;
        usedSlugs.add(slug);
        movies.push({
          ...existing,
          slug,
          status: target.status,
          imdbRating: omdb?.imdbRating || existing.imdbRating || null,
          imdbVotes: omdb?.imdbVotes || existing.imdbVotes || null,
          rottenTomatoes: omdb?.rottenTomatoes || existing.rottenTomatoes || null,
          metascore: omdb?.metascore || existing.metascore || null,
          rated: omdb?.rated || existing.rated || null,
        });
        reusedCount++;
        continue;
      }

      const detail = await fetchJson(
        `${base}/${target.mediaType}/${target.id}?api_key=${encodeURIComponent(TMDB_API_KEY)}&language=en-US&append_to_response=credits,videos,external_ids,watch/providers`
      );
      fetchedCount++;
      const title = detail.title || detail.name;
      const originalTitle = detail.original_title || detail.original_name || title;
      const releaseDate = detail.release_date || detail.first_air_date || "";
      const imdbId = detail.imdb_id || detail.external_ids?.imdb_id || null;
      const omdb = await fetchOmdbData(imdbId, omdbCache, releaseDate);

      const year = getYear(releaseDate);
      let slug = year ? `${slugify(title)}-${year}` : slugify(title);
      if (usedSlugs.has(slug)) {
        slug = `${slug}-${target.mediaType}-${detail.id}`;
      }
      usedSlugs.add(slug);

      const directorObj = Array.isArray(detail.credits?.crew)
        ? detail.credits.crew.find((c) => c.job === "Director" || c.job === "Executive Producer")
        : null;
      const creatorName = Array.isArray(detail.created_by) && detail.created_by[0]?.name
        ? detail.created_by[0].name
        : "";
      const cast = Array.isArray(detail.credits?.cast)
        ? detail.credits.cast.slice(0, 6).map((c) => c.name).filter(Boolean)
        : [];
      const videos = Array.isArray(detail.videos?.results) ? detail.videos.results : [];
      const trailer =
        videos.find((v) => v.site === "YouTube" && v.type === "Trailer" && v.official) ||
        videos.find((v) => v.site === "YouTube" && v.type === "Trailer") ||
        videos.find((v) => v.site === "YouTube");

      const runtime = isTv
        ? (Array.isArray(detail.episode_run_time) ? detail.episode_run_time[0] : null)
        : (detail.runtime || null);
      const langCode = (detail.original_language || "").toUpperCase();
      const tmdbFallbackRating =
        typeof detail.vote_average === "number" && detail.vote_average > 0
          ? detail.vote_average.toFixed(1)
          : null;

      movies.push({
        id: detail.id,
        slug,
        imdbId,
        title,
        originalTitle,
        tagline: detail.tagline || "",
        overview: detail.overview || "Synopsis coming soon.",
        releaseDate,
        status: target.status,
        type: isTv ? "Series" : "Movie",
        ott: detectOttProvider(detail["watch/providers"], TMDB_REGION),
        runtime: runtime || null,
        genres: Array.isArray(detail.genres) ? detail.genres.map((g) => g.name).filter(Boolean) : [],
        imdbRating: omdb?.imdbRating || null,
        imdbVotes: omdb?.imdbVotes || null,
        tmdbRating: tmdbFallbackRating,
        rottenTomatoes: omdb?.rottenTomatoes || null,
        metascore: omdb?.metascore || null,
        rated: omdb?.rated || null,
        director: directorObj?.name || creatorName || "",
        cast,
        language: languageName(detail.original_language),
        langCode,
        posterUrl: detail.poster_path ? `https://image.tmdb.org/t/p/w500${detail.poster_path}` : null,
        backdropUrl: detail.backdrop_path ? `https://image.tmdb.org/t/p/w1280${detail.backdrop_path}` : null,
        trailerUrl: trailer?.key ? `https://www.youtube.com/watch?v=${trailer.key}` : null,
        accentHue: hueFromId(detail.id),
      });
    } catch (err) {
      console.warn(`Skipping ${target.mediaType} ID ${target.id}: ${err.message}`);
    }
  }

  if (OMDB_API_KEY) {
    await saveOmdbCache(omdbCache);
  } else {
    console.warn("OMDB_API_KEY not set — IMDb ratings will remain blank until OMDb secret is added.");
  }

  const dataset = {
    isSample: false,
    region: TMDB_REGION,
    generatedAt: new Date().toISOString(),
    movies,
  };

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(MOVIES_JSON_PATH, `${JSON.stringify(dataset, null, 2)}\n`, "utf8");
  console.log(`Reused ${reusedCount} cached titles, fetched ${fetchedCount} new titles from TMDB, saved data/movies.json.`);
  return dataset;
}

async function loadDataset() {
  if (TMDB_API_KEY || OMDB_API_KEY) {
    if (TMDB_API_KEY && process.env.DISCOVER === "true") {
      return fetchLiveTitles();
    }
    try {
      await fs.access(MOVIES_JSON_PATH);
      return enrichExistingMovies();
    } catch {
      if (TMDB_API_KEY) return fetchLiveTitles();
    }
  }

  try {
    const existing = JSON.parse(await fs.readFile(MOVIES_JSON_PATH, "utf8"));
    if (Array.isArray(existing?.movies) && existing.movies.length > 0) {
      console.log(`TMDB_API_KEY not set — using cached data/movies.json (${existing.movies.length} titles).`);
      return existing;
    }
  } catch {
    // Fall back to sample data below
  }

  const sample = JSON.parse(await fs.readFile(SAMPLE_JSON_PATH, "utf8"));
  console.log(`TMDB_API_KEY not set — using sample preview data (${sample.movies.length} titles).`);
  return sample;
}

function renderPosterArt(movie, sizeClass = "") {
  const poster = safeUrl(movie.posterUrl);
  if (poster) {
    const isHero = sizeClass.includes("poster-detail");
    return `<img class="poster-img ${sizeClass}" src="${escapeHtml(poster)}" alt="${escapeHtml(movie.title)} poster" loading="${isHero ? "eager" : "lazy"}"${isHero ? ' fetchpriority="high"' : ""} decoding="async" />`;
  }
  const hue = Number.isFinite(movie.accentHue) ? movie.accentHue : hueFromId(movie.id);
  const year = getYear(movie.releaseDate);
  const primaryGenre = movie.genres?.[0] || movie.type || "Cinema";
  return `
    <div class="poster-fallback ${sizeClass}" style="--poster-hue: ${hue};" aria-hidden="true">
      <span class="poster-fallback-genre">${escapeHtml(primaryGenre)}</span>
      <span class="poster-fallback-title">${escapeHtml(movie.title)}</span>
      ${year ? `<span class="poster-fallback-year">${escapeHtml(year)}</span>` : ""}
    </div>
  `;
}

function renderRatingPill(movie) {
  const displayScore = movie.imdbRating || movie.tmdbRating;
  const tier = getRatingTier(displayScore);
  if (movie.imdbRating) {
    return `<span class="rating-pill rating-${tier}" title="IMDb rating"><span class="star" aria-hidden="true">★</span> ${escapeHtml(movie.imdbRating)}</span>`;
  }
  if (movie.tmdbRating) {
    return `<span class="rating-pill rating-${tier}" title="TMDB rating"><span class="star" aria-hidden="true">★</span> ${escapeHtml(movie.tmdbRating)} <small>TMDB</small></span>`;
  }
  return `<span class="rating-pill rating-unrated">NR</span>`;
}

const OTT_LOGO_FILES = {
  Netflix: "netflix.png",
  "Prime Video": "prime-video.png",
  SonyLIV: "sonyliv.png",
  ZEE5: "zee5.png",
  JioHotstar: "jiohotstar.png",
};

function getOttWatchUrl(movie) {
  const direct = safeUrl(movie.ottUrl);
  if (direct) return direct;
  const q = encodeURIComponent(movie.title || "");
  switch (movie.ott) {
    case "Netflix":
      return `https://www.netflix.com/search?q=${q}`;
    case "Prime Video":
      return `https://www.primevideo.com/search/ref=atv_nb_sr?phrase=${q}`;
    case "JioHotstar":
      return `https://www.hotstar.com/in/explore?search_query=${q}`;
    case "SonyLIV":
      return `https://www.sonyliv.com/search?q=${q}`;
    case "ZEE5":
      return `https://www.zee5.com/search?q=${q}`;
    default:
      return "";
  }
}

function renderOttLogoOnly(movie, prefix = "./") {
  const ott = movie?.ott;
  if (!ott) return "";
  const logoFile = OTT_LOGO_FILES[ott];
  const inner = logoFile
    ? `<img class="ott-logo-img" src="${prefix}assets/ott/${escapeHtml(logoFile)}" alt="${escapeHtml(ott)}" loading="lazy" decoding="async" />`
    : escapeHtml(ott);
  const watchUrl = getOttWatchUrl(movie);
  if (!watchUrl) return inner;
  return `<a class="ott-watch-link" href="${escapeHtml(watchUrl)}" target="_blank" rel="noopener noreferrer" title="Watch ${escapeHtml(movie.title)} on ${escapeHtml(ott)}">${inner}<span class="ott-watch-arrow" aria-hidden="true">↗</span></a>`;
}

function renderOttBadge(ott, prefix = "./") {
  if (!ott) return "";
  const logoFile = OTT_LOGO_FILES[ott];
  if (logoFile) {
    return `<span class="ott-streaming"><span class="ott-streaming-label">Streaming on</span><img class="ott-logo-img" src="${prefix}assets/ott/${escapeHtml(logoFile)}" alt="${escapeHtml(ott)}" loading="lazy" decoding="async" /></span>`;
  }
  const color = getOttColor(ott);
  return `<span class="ott-streaming"><span class="ott-streaming-label">Streaming on</span><span class="ott-badge" style="--ott-color: ${escapeHtml(color)};"><span class="ott-dot" aria-hidden="true"></span><span>${escapeHtml(ott)}</span></span></span>`;
}

function renderSiteHeader(prefix = "./") {
  const ottApp = SITE_CONFIG.ottAppPromo;
  const appBtn =
    ottApp?.enabled && safeUrl(ottApp.playStoreUrl)
      ? `<a class="nav-app-pill" href="${escapeHtml(safeUrl(ottApp.playStoreUrl))}" target="_blank" rel="noopener noreferrer" data-promo-placement="header" data-promo-dest="ottscore_android">Get App</a>`
      : "";
  return `
    <header class="site-header">
      <div class="container header-inner">
        <a class="brand" href="${prefix}index.html" aria-label="${escapeHtml(SITE_CONFIG.siteName)} home">
          <img class="brand-logo" src="${prefix}assets/logo.jpg" alt="" width="44" height="44" />
          <span class="brand-wordmark"><span class="brand-ott">OTT</span>Score: Movies and Web Series Ratings</span>
        </a>
        <nav class="site-nav" aria-label="Main navigation">
          <a href="${prefix}index.html#movies">Explore</a>
          ${appBtn}
        </nav>
      </div>
    </header>
  `;
}

function renderSiteFooter(dataset) {
  const updated = dataset.generatedAt ? formatDate(dataset.generatedAt.slice(0, 10)) : "Recently";
  return `
    <footer class="site-footer">
      <div class="container footer-inner">
        <p class="footer-note"><strong>${escapeHtml(SITE_CONFIG.siteName)}</strong> · Last updated ${escapeHtml(updated)} · This website uses the <a href="https://www.themoviedb.org/" target="_blank" rel="noopener noreferrer">TMDB</a> API but is not endorsed or certified by TMDB.</p>
      </div>
    </footer>
  `;
}

function renderLayout({ title, description, canonicalUrl, ogImage, jsonLd, prefix, bodyContent, dataset, showHeader = true, extraScripts = "" }) {
  const fullCanonical = canonicalUrl ? `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />` : "";
  const ogUrl = canonicalUrl ? `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />` : "";
  const ogImg = ogImage ? `<meta property="og:image" content="${escapeHtml(ogImage)}" />` : "";
  const twitterCard = ogImage ? "summary_large_image" : "summary";
  const ldBlock = jsonLd ? `<script type="application/ld+json">${safeJsonLd(jsonLd)}</script>` : "";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  ${fullCanonical}
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${escapeHtml(SITE_CONFIG.siteName)}" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  ${ogUrl}
  ${ogImg}
  <meta name="twitter:card" content="${twitterCard}" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <meta name="theme-color" content="#0d0f14" />
  <link rel="icon" type="image/jpeg" href="${prefix}assets/logo.jpg" />
  <link rel="apple-touch-icon" href="${prefix}assets/logo.jpg" />
  <link rel="stylesheet" href="${prefix}assets/style.css" />
  ${ldBlock}
</head>
<body>
  ${showHeader ? renderSiteHeader(prefix) : ""}
  <main class="container">
    ${bodyContent}
  </main>
  ${renderSiteFooter(dataset)}
  <script type="module" src="${prefix}assets/analytics.js"></script>
  ${extraScripts}
</body>
</html>
`;
}

function renderIndexPage(dataset) {
  const ottOptionsList = Array.from(
    new Set(dataset.movies.map((m) => m.ott).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b));

  const langCodes = Array.from(
    new Set(
      dataset.movies.flatMap((m) =>
        Array.isArray(m.langCodes) && m.langCodes.length ? m.langCodes : (m.langCode ? [m.langCode] : [])
      )
    )
  ).sort((a, b) => a.localeCompare(b));

  const sampleBanner = dataset.isSample
    ? `<div class="sample-banner" role="note">
         <strong>Preview mode:</strong> Showing sample OTTScore picks. Add <code>TMDB_API_KEY</code> and <code>OMDB_API_KEY</code> in GitHub Repository Secrets to auto-sync live Indian &amp; global releases every day.
       </div>`
    : "";

  const movieCards = dataset.movies
    .map((movie) => {
      const year = getYear(movie.releaseDate);
      const statusLabel = STATUS_LABELS[movie.status] || "Title";
      const typeLabel = movie.type || "Movie";
      const langCode = movie.langCode || "";
      const langCodes = Array.isArray(movie.langCodes) && movie.langCodes.length
        ? movie.langCodes
        : (langCode ? [langCode] : []);
      const languagesList = Array.isArray(movie.languages) && movie.languages.length
        ? movie.languages
        : (movie.language ? [movie.language] : []);
      const ratingNum = movie.imdbRating || movie.tmdbRating || "0";
      const searchBlob = [movie.title, movie.originalTitle, movie.ott, movie.type, ...languagesList, ...langCodes, movie.director, ...(movie.genres || []), ...(movie.cast || [])]
        .join(" ")
        .toLowerCase();
      const sortDate = movie.latestSeasonDate || movie.releaseDate || "";
      const displayYear = getYear(movie.latestSeasonDate || movie.releaseDate);
      const seasonChip = movie.latestSeason ? `<span class="season-chip">${escapeHtml(movie.latestSeason)}</span>` : "";
      return `
        <article
          class="movie-card"
          data-title="${escapeHtml(movie.title)}"
          data-search="${escapeHtml(searchBlob)}"
          data-status="${escapeHtml(movie.status)}"
          data-ott="${escapeHtml(movie.ott || "")}"
          data-langs="${escapeHtml(langCodes.join("|"))}"
          data-type="${escapeHtml(typeLabel)}"
          data-genres="${escapeHtml((movie.genres || []).join("|"))}"
          data-rating="${escapeHtml(ratingNum)}"
          data-date="${escapeHtml(sortDate)}"
          data-votes="${escapeHtml(String(parseVoteCount(movie.imdbVotes) || 0))}"
        >
          <a
            class="movie-card-link"
            href="./movies/${escapeHtml(movie.slug)}.html"
            data-movie-title="${escapeHtml(movie.title)}"
            data-imdb-id="${escapeHtml(movie.imdbId || "")}"
            data-movie-status="${escapeHtml(movie.status)}"
          >
            <div class="poster-wrap">
              ${renderPosterArt(movie)}
              <div class="poster-top-row">
                <span class="status-badge status-${escapeHtml(movie.status)}">${escapeHtml(statusLabel)}</span>
                ${renderRatingPill(movie)}
              </div>
            </div>
            <div class="movie-card-body">
              <h3 class="movie-title">${escapeHtml(movie.title)}</h3>
              <p class="movie-meta">
                <span>${escapeHtml(displayYear || "TBA")}</span>
                <span>·</span>
                <span>${escapeHtml(typeLabel)}</span>
                ${seasonChip}
              </p>
              <div class="card-bottom-row">
                ${renderOttBadge(movie.ott, "./")}
                ${movie.rottenTomatoes ? `<span class="rt-mini" title="Rotten Tomatoes">🍅 ${escapeHtml(movie.rottenTomatoes)}</span>` : ""}
              </div>
            </div>
          </a>
        </article>
      `;
    })
    .join("\n");

  const ottOptions = ottOptionsList.map((o) => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join("");
  const langOptions = langCodes.map((l) => `<option value="${escapeHtml(l)}">${escapeHtml(languageName(l.toLowerCase()))}</option>`).join("");

  const bodyContent = `
    ${sampleBanner}
    <section class="hero">
      <div class="hero-brand-row">
        <img class="hero-logo" src="./assets/logo.jpg" alt="${escapeHtml(SITE_CONFIG.siteName)}" width="72" height="72" />
        <h1>${escapeHtml(SITE_CONFIG.siteTitle || `${SITE_CONFIG.siteName}: Movies and Web Series Ratings`)}</h1>
      </div>
    </section>

    <div class="toolbar toolbar-sticky" id="movies">
      <div class="toolbar-main-row">
        <label class="sr-only" for="movie-search">Search movies or web series</label>
        <input
          id="movie-search"
          class="search-input"
          type="search"
          placeholder="Search movies, series, OTT…"
          autocomplete="off"
        />
        <button
          type="button"
          id="mobile-filter-toggle"
          class="filter-toggle-btn"
          aria-expanded="true"
          aria-controls="filter-selects"
        >
          Filters
        </button>
      </div>

      <div class="select-group open" id="filter-selects">
        <label class="sr-only" for="ott-filter">Filter by OTT platform</label>
        <select id="ott-filter" class="select-control">
          <option value="all">All OTTs</option>
          ${ottOptions}
        </select>

        <label class="sr-only" for="rating-filter">Minimum IMDb rating</label>
        <select id="rating-filter" class="select-control">
          <option value="0">All Ratings</option>
          <option value="6">6.0+ IMDb</option>
          <option value="7">7.0+ IMDb</option>
          <option value="8">8.0+ IMDb</option>
        </select>

        <label class="sr-only" for="lang-filter">Filter by language</label>
        <select id="lang-filter" class="select-control">
          <option value="all">All Langs</option>
          ${langOptions}
        </select>

        <label class="sr-only" for="type-filter">Filter by type</label>
        <select id="type-filter" class="select-control">
          <option value="all">All Types</option>
          <option value="Movie">Movies</option>
          <option value="Series">Series</option>
        </select>

        <label class="sr-only" for="sort-select">Sort titles</label>
        <select id="sort-select" class="select-control">
          <option value="newest" selected>Newest</option>
          <option value="rating">Top Rated</option>
          <option value="votes">Most Votes</option>
          <option value="title">Title A–Z</option>
        </select>
      </div>
    </div>
    <div class="results-row">
      <p class="results-count" id="results-count">Showing ${dataset.movies.length} titles</p>
      <button type="button" class="reset-link" id="reset-filters" hidden>Reset filters</button>
    </div>

    <section class="movie-grid" id="movie-grid" aria-label="Movies and web series">
      ${movieCards}
    </section>
    <p class="empty-state" id="empty-state" hidden>No movies or series match your current filters.</p>
  `;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `${SITE_CONFIG.siteName} — Latest OTT & Movie IMDb Ratings`,
    numberOfItems: dataset.movies.length,
    itemListElement: dataset.movies.slice(0, 20).map((m, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: m.title,
      url: SITE_URL ? `${SITE_URL}/movies/${m.slug}.html` : undefined,
    })),
  };

  return renderLayout({
    title: SITE_CONFIG.siteTitle || `${SITE_CONFIG.siteName}: Movies and Web Series Ratings`,
    description: SITE_CONFIG.siteTagline,
    canonicalUrl: SITE_URL ? `${SITE_URL}/` : "",
    ogImage: safeUrl(dataset.movies.find((m) => m.backdropUrl)?.backdropUrl || "") || (SITE_URL ? `${SITE_URL}/assets/logo.jpg` : ""),
    jsonLd,
    prefix: "./",
    bodyContent,
    dataset,
    showHeader: false,
    extraScripts: `<script type="module" src="./assets/app.js"></script>`,
  });
}

function renderMoviePage(movie, dataset) {
  const year = getYear(movie.releaseDate);
  const titleWithYear = year ? `${movie.title} (${year})` : movie.title;
  const ratingSnippet = movie.imdbRating ? `IMDb ${movie.imdbRating}/10` : movie.tmdbRating ? `TMDB ${movie.tmdbRating}/10` : "Rating TBA";
  const ottSnippet = movie.ott ? ` · ${movie.ott}` : "";
  const pageTitle = `${titleWithYear} — ${ratingSnippet}${ottSnippet} | ${SITE_CONFIG.siteName}`;
  const description = `${titleWithYear}: ${ratingSnippet}${ottSnippet}. ${movie.overview}`.slice(0, 160);

  const canonicalUrl = SITE_URL ? `${SITE_URL}/movies/${movie.slug}.html` : "";
  const imdbUrl = movie.imdbId ? `https://www.imdb.com/title/${encodeURIComponent(movie.imdbId)}/` : "";
  const trailerUrl = safeUrl(movie.trailerUrl);
  const backdropUrl = safeUrl(movie.backdropUrl);
  const typeLabel = movie.type || "Movie";
  const runtimeLabel = formatRuntime(movie.runtime, typeLabel);
  const statusLabel = STATUS_LABELS[movie.status] || typeLabel;
  const tier = getRatingTier(movie.imdbRating || movie.tmdbRating);

  const movieGenres = new Set(movie.genres || []);
  const related = dataset.movies
    .filter((m) => m.slug !== movie.slug)
    .map((m) => ({
      movie: m,
      score:
        (m.genres || []).filter((g) => movieGenres.has(g)).length * 4 +
        (m.ott && m.ott === movie.ott ? 1 : 0) +
        (m.langCode && m.langCode === movie.langCode ? 1 : 0),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((entry) => entry.movie);

  const relatedHtml = related
    .map((m) => {
      const y = getYear(m.releaseDate);
      return `
        <article class="movie-card">
          <a
            class="movie-card-link"
            href="./${escapeHtml(m.slug)}.html"
            data-movie-title="${escapeHtml(m.title)}"
            data-imdb-id="${escapeHtml(m.imdbId || "")}"
            data-movie-status="${escapeHtml(m.status)}"
          >
            <div class="poster-wrap">
              ${renderPosterArt(m)}
              <div class="poster-top-row">
                ${renderRatingPill(m)}
              </div>
            </div>
            <div class="movie-card-body">
              <h3 class="movie-title">${escapeHtml(m.title)}</h3>
              <p class="movie-meta">${escapeHtml(y || "TBA")}${m.type ? ` · ${escapeHtml(m.type)}` : ""}</p>
              <div class="card-bottom-row">${renderOttBadge(m.ott, "../")}</div>
            </div>
          </a>
        </article>
      `;
    })
    .join("\n");

  const ratingsRow = [
    movie.imdbRating
      ? `<div class="score-box score-tier-${tier}">
           <span class="score-label">IMDb Rating</span>
           <span class="score-value"><span class="star">★</span> ${escapeHtml(movie.imdbRating)}<small>/10</small></span>
           ${movie.imdbVotes ? `<span class="score-sub">${escapeHtml(formatCompactVotes(movie.imdbVotes))} votes</span>` : ""}
         </div>`
      : "",
    movie.rottenTomatoes
      ? `<div class="score-box">
           <span class="score-label">Rotten Tomatoes</span>
           <span class="score-value">🍅 ${escapeHtml(movie.rottenTomatoes)}</span>
           <span class="score-sub">${Number.parseInt(movie.rottenTomatoes, 10) >= 70 ? "Fresh" : "Mixed"}</span>
         </div>`
      : "",
    movie.metascore
      ? `<div class="score-box">
           <span class="score-label">Metascore</span>
           <span class="score-value">${escapeHtml(movie.metascore)}</span>
           <span class="score-sub">Out of 100</span>
         </div>`
      : "",
    !movie.imdbRating && movie.tmdbRating
      ? `<div class="score-box score-tier-${tier}">
           <span class="score-label">TMDB Rating</span>
           <span class="score-value"><span class="star">★</span> ${escapeHtml(movie.tmdbRating)}<small>/10</small></span>
           <span class="score-sub">User score</span>
         </div>`
      : "",
  ]
    .filter(Boolean)
    .join("");

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": typeLabel === "Series" ? "TVSeries" : "Movie",
    name: movie.title,
    description: movie.overview,
    datePublished: movie.releaseDate || undefined,
    genre: movie.genres?.length ? movie.genres : undefined,
    image: safeUrl(movie.posterUrl) || undefined,
    director: movie.director ? { "@type": "Person", name: movie.director } : undefined,
    actor: movie.cast?.length ? movie.cast.map((name) => ({ "@type": "Person", name })) : undefined,
    sameAs: imdbUrl || undefined,
  };

  const numericRating = parseRatingValue(movie.imdbRating);
  const numericVotes = parseVoteCount(movie.imdbVotes);
  if (numericRating && numericVotes) {
    jsonLd.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: numericRating,
      bestRating: 10,
      worstRating: 1,
      ratingCount: numericVotes,
    };
  }

  const bodyContent = `
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <a href="../index.html">← All Titles</a>
      <span aria-hidden="true">/</span>
      <span>${escapeHtml(movie.title)}</span>
    </nav>

    <article class="movie-detail">
      ${backdropUrl ? `<div class="detail-backdrop" style="background-image: linear-gradient(110deg, rgba(13,15,20,0.82) 0%, rgba(13,15,20,0.46) 58%, rgba(13,15,20,0.78) 100%), url('${escapeHtml(backdropUrl)}');"></div>` : ""}
      <div class="detail-layout">
        <div class="detail-poster">
          ${renderPosterArt(movie, "poster-detail")}
        </div>
        <div class="detail-content">
          <div class="detail-badges">
            <span class="status-badge status-${escapeHtml(movie.status)}">${escapeHtml(statusLabel)}</span>
            ${movie.latestSeason ? `<span class="season-chip">${escapeHtml(movie.latestSeason)}</span>` : ""}
            <span class="meta-chip">${escapeHtml(typeLabel)}</span>
            ${runtimeLabel ? `<span class="meta-chip">${escapeHtml(runtimeLabel)}</span>` : ""}
          </div>

          <h1>${escapeHtml(movie.title)} ${year ? `<span class="title-year">(${escapeHtml(year)})</span>` : ""}</h1>
          ${movie.tagline ? `<p class="detail-tagline">${escapeHtml(movie.tagline)}</p>` : ""}

          ${ratingsRow ? `<div class="score-grid">${ratingsRow}</div>` : ""}

          <div class="genre-list">
            ${(movie.genres || []).map((g) => `<span class="genre-chip">${escapeHtml(g)}</span>`).join("")}
          </div>

          <h2>Overview</h2>
          <p class="detail-overview">${escapeHtml(movie.overview)}</p>

          <dl class="detail-facts">
            ${movie.latestSeason && movie.latestSeasonDate ? `<div><dt>Latest Season</dt><dd>${escapeHtml(movie.latestSeason)} (${escapeHtml(formatDate(movie.latestSeasonDate))})</dd></div>` : ""}
            <div>
              <dt>${movie.latestSeason ? "First Aired" : "OTT Release Date"}</dt>
              <dd>${escapeHtml(formatDate(movie.releaseDate))}</dd>
            </div>
            ${movie.ott ? `<div><dt>Where to Stream</dt><dd>${renderOttLogoOnly(movie, "../")}</dd></div>` : ""}
            ${(Array.isArray(movie.languages) && movie.languages.length ? movie.languages.join(", ") : movie.language) ? `<div><dt>Languages</dt><dd>${escapeHtml(Array.isArray(movie.languages) && movie.languages.length ? movie.languages.join(", ") : movie.language)}</dd></div>` : ""}
            ${movie.director ? `<div><dt>${typeLabel === "Series" ? "Creator / Director" : "Director"}</dt><dd>${escapeHtml(movie.director)}</dd></div>` : ""}
            ${movie.cast?.length ? `<div><dt>Top Cast</dt><dd>${escapeHtml(movie.cast.join(", "))}</dd></div>` : ""}
          </dl>

          <div class="detail-actions">
            ${imdbUrl ? `<a class="btn btn-primary" href="${escapeHtml(imdbUrl)}" target="_blank" rel="noopener noreferrer">View on IMDb</a>` : ""}
            ${trailerUrl ? `<a class="btn btn-secondary" href="${escapeHtml(trailerUrl)}" target="_blank" rel="noopener noreferrer">Watch Trailer</a>` : ""}
          </div>
        </div>
      </div>
    </article>

    <section class="related-section" aria-labelledby="related-heading">
      <h2 id="related-heading">More to watch</h2>
      <div class="movie-grid related-grid">
        ${relatedHtml}
      </div>
    </section>
  `;

  return renderLayout({
    title: pageTitle,
    description,
    canonicalUrl,
    ogImage: backdropUrl || safeUrl(movie.posterUrl),
    jsonLd,
    prefix: "../",
    bodyContent,
    dataset,
  });
}

function renderSitemap(dataset) {
  const base = SITE_URL || "https://YOUR_USERNAME.github.io/YOUR_REPO";
  const lastmod = (dataset.generatedAt || new Date().toISOString()).slice(0, 10);
  const urls = [
    { loc: `${base}/`, priority: "1.0" },
    ...dataset.movies.map((m) => ({
      loc: `${base}/movies/${m.slug}.html`,
      priority: "0.8",
    })),
  ];

  const entries = urls
    .map(
      (u) => `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <lastmod>${escapeXml(lastmod)}</lastmod>
    <priority>${u.priority}</priority>
  </url>`
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>
`;
}

function renderRobots() {
  const lines = ["User-agent: *", "Allow: /"];
  if (SITE_URL) lines.push(`Sitemap: ${SITE_URL}/sitemap.xml`);
  return `${lines.join("\n")}\n`;
}

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(srcPath, destPath);
    } else {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function main() {
  const dataset = await loadDataset();

  await fs.rm(DIST_DIR, { recursive: true, force: true });
  await fs.mkdir(TITLES_OUT_DIR, { recursive: true });

  await copyDir(SRC_ASSETS, path.join(DIST_DIR, "assets"));
  await fs.writeFile(path.join(DIST_DIR, "movies.json"), `${JSON.stringify(dataset, null, 2)}\n`, "utf8");
  await fs.writeFile(path.join(DIST_DIR, "index.html"), renderIndexPage(dataset), "utf8");

  for (const movie of dataset.movies) {
    await fs.writeFile(path.join(TITLES_OUT_DIR, `${movie.slug}.html`), renderMoviePage(movie, dataset), "utf8");
  }

  await fs.writeFile(path.join(DIST_DIR, "sitemap.xml"), renderSitemap(dataset), "utf8");
  await fs.writeFile(path.join(DIST_DIR, "robots.txt"), renderRobots(), "utf8");
  await fs.writeFile(path.join(DIST_DIR, ".nojekyll"), "", "utf8");

  console.log(`Built ${dataset.movies.length} static OTTScore pages + index.html + sitemap.xml into dist/.`);
}

main().catch((err) => {
  console.error("Build failed:", err);
  process.exit(1);
});
