# OTTScore — GitHub Pages (`https://ottscore.github.io/`)

A simple static site for **OTTScore: Movies and Web Series Ratings** covering Indian & global OTT releases with IMDb ratings and streaming platforms, plus optional Firebase Analytics.

---

## Preview locally

```bash
node scripts/build-site.mjs
npm run preview
```

Open `http://localhost:4173`.

---

## Deploy to `https://ottscore.github.io/`

1. Use the **`OTTScore/OTTScore.github.io`** repository (`main` branch).
2. In GitHub, go to **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Push changes to `main` — the workflow builds `data/movies.json` into `dist/` and deploys to `https://ottscore.github.io/`.

---

## Updating titles

- **Manual updates:** Edit `data/movies.json` and push to `main`. Every title gets a static page at `/movies/<slug>.html` and updates `sitemap.xml`.
- **Optional auto-updates later:** Add `TMDB_API_KEY` and `OMDB_API_KEY` under **Settings → Secrets and variables → Actions**.

---

## Firebase Analytics (optional)

Edit [`src/assets/config.js`](src/assets/config.js), set `firebase.enabled: true`, and paste your Firebase web config to track page views, movie clicks, and filter usage.
