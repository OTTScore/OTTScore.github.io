# OTTScore — GitHub Pages PoC (`https://ottscore.github.io/`)

A simple static site for **OTTScore** that generates SEO-ready pages for Indian & global OTT movies and web series, with an embedded **Pairway Puzzles** color-ball mini game and optional Firebase Analytics.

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
2. Push this folder to the `main` branch:
   ```bash
   git init
   git branch -M main
   git add .
   git commit -m "Initial OTTScore PoC"
   git remote add origin https://github.com/OTTScore/OTTScore.github.io.git
   git push -u origin main
   ```
3. In GitHub, go to **Settings → Pages** and set **Source** to **GitHub Actions**.
4. The workflow builds `data/movies.json` into `dist/` and deploys it to `https://ottscore.github.io/` — **no API keys required** for the PoC.

---

## Updating titles

- **Simple manual PoC:** Update `data/movies.json` and push to `main`. Every title gets a static page at `/movies/<slug>.html` and updates `sitemap.xml`.
- **Optional auto-updates later:** Add `TMDB_API_KEY` and `OMDB_API_KEY` under **Settings → Secrets and variables → Actions** and the workflow will fetch live releases, posters, watch providers, and IMDb ratings automatically.

---

## Customize promo & Firebase Analytics

Edit [`src/assets/config.js`](src/assets/config.js):
- Update `appPromo.playStoreUrl` / `appStoreUrl` for **Pairway Puzzles**.
- Set `firebase.enabled: true` and paste your Firebase web config to track page views, movie clicks, filter usage, puzzle plays, and promo clicks.
