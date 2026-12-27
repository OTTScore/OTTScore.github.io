import { SITE_CONFIG } from "./config.js";

let analyticsInstance = null;
let logEventFn = null;
let readyPromise = null;

function canInitFirebase() {
  const fb = SITE_CONFIG?.firebase;
  return Boolean(fb && fb.enabled && fb.apiKey && fb.projectId && fb.measurementId);
}

async function initFirebase() {
  if (!canInitFirebase()) return null;
  try {
    const [{ initializeApp }, { getAnalytics, logEvent }] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/10.14.1/firebase-analytics.js"),
    ]);

    const app = initializeApp({
      apiKey: SITE_CONFIG.firebase.apiKey,
      authDomain: SITE_CONFIG.firebase.authDomain,
      projectId: SITE_CONFIG.firebase.projectId,
      storageBucket: SITE_CONFIG.firebase.storageBucket,
      messagingSenderId: SITE_CONFIG.firebase.messagingSenderId,
      appId: SITE_CONFIG.firebase.appId,
      measurementId: SITE_CONFIG.firebase.measurementId,
    });

    analyticsInstance = getAnalytics(app);
    logEventFn = logEvent;
    return analyticsInstance;
  } catch (err) {
    console.warn("Firebase Analytics failed to initialize:", err);
    return null;
  }
}

export function trackEvent(eventName, params = {}) {
  if (!readyPromise) {
    readyPromise = initFirebase();
  }
  readyPromise.then(() => {
    if (analyticsInstance && logEventFn) {
      try {
        logEventFn(analyticsInstance, eventName, params);
      } catch {
        // Never break UX on analytics errors
      }
    }
  });
}

// Auto-bind promo & movie card click tracking on every page
document.addEventListener("click", (event) => {
  const watchLink = event.target.closest("a.ott-watch-link");
  if (watchLink && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    // Same-tab navigation on mobile improves native OTT app handoff
    watchLink.removeAttribute("target");
  }

  const promoEl = event.target.closest("[data-promo-placement]");
  if (promoEl) {
    trackEvent("app_promo_click", {
      placement: promoEl.dataset.promoPlacement || "unknown",
      destination: promoEl.dataset.promoDest || "unknown",
      app_name: SITE_CONFIG.ottAppPromo?.name || "ottscore_app",
    });
    return;
  }

  const movieEl = event.target.closest("[data-movie-title]");
  if (movieEl) {
    try {
      sessionStorage.setItem("ottscore_scroll_y", String(window.scrollY || 0));
    } catch {
      // Ignore storage errors
    }
    trackEvent("movie_card_click", {
      movie_title: movieEl.dataset.movieTitle || "",
      imdb_id: movieEl.dataset.imdbId || "",
      status: movieEl.dataset.movieStatus || "",
    });
  }
});

// Kick off initialization on page load (no-op when disabled)
readyPromise = initFirebase();
