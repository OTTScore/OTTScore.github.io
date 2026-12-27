// Edit this single file to customize OTTScore branding, Pairway Puzzles promo links,
// and optional Firebase Analytics configuration.

export const SITE_CONFIG = {
  siteName: "OTTScore",
  siteTagline:
    "Latest Indian & global movies and web series with IMDb ratings and where to stream.",
  siteUrl: "https://ottscore.github.io",

  // Default region for TMDB releases & watch providers ("IN" = India)
  defaultRegion: "IN",

  // OTT platform brand tokens
  ottBrands: {
    Netflix: { color: "#E50914" },
    JioHotstar: { color: "#1F80E0" },
    "Prime Video": { color: "#00A8E1" },
    SonyLIV: { color: "#A855F7" },
    ZEE5: { color: "#EC4899" },
  },

  // Pairway Puzzles promo (connect-the-same-color-balls game)
  appPromo: {
    name: "Pairway Puzzles",
    badge: "Free Puzzle Game",
    headline: "Love connecting matching color balls?",
    description:
      "Take a quick break between watches — connect matching color balls without crossing paths in Pairway Puzzles.",
    playStoreUrl:
      "https://play.google.com/store/apps/details?id=YOUR.PAIRWAY.PACKAGE&utm_source=github_pages&utm_medium=ottscore_web&utm_campaign=promo_banner",
    appStoreUrl: "",
    ctaLabel: "Play Pairway Puzzles",
  },

  // Optional: enable later when OTTScore Android is on Google Play
  ottAppPromo: {
    enabled: false,
    name: "OTTScore Android",
    playStoreUrl:
      "https://play.google.com/store/apps/details?id=YOUR.OTTSCORE.PACKAGE&utm_source=github_pages&utm_medium=ottscore_web&utm_campaign=ott_app",
  },

  // Set enabled: true and paste your Firebase Web App config to track page views
  // and custom events (title clicks, filter usage, promo clicks, puzzle plays).
  firebase: {
    enabled: false,
    apiKey: "",
    authDomain: "",
    projectId: "",
    storageBucket: "",
    messagingSenderId: "",
    appId: "",
    measurementId: "",
  },
};
