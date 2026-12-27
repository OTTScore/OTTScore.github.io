import { trackEvent } from "./analytics.js";

const grid = document.getElementById("movie-grid");
const searchInput = document.getElementById("movie-search");
const ottSelect = document.getElementById("ott-filter");
const ratingSelect = document.getElementById("rating-filter");
const langSelect = document.getElementById("lang-filter");
const typeSelect = document.getElementById("type-filter");
const sortSelect = document.getElementById("sort-select");
const resultsCount = document.getElementById("results-count");
const resetBtn = document.getElementById("reset-filters");
const emptyState = document.getElementById("empty-state");
const mobileFilterToggle = document.getElementById("mobile-filter-toggle");
const filterSelects = document.getElementById("filter-selects");

if (grid) {
  const STORAGE_KEY = "ottscore_filters_v1";
  const SCROLL_KEY = "ottscore_scroll_y";
  const cards = Array.from(grid.querySelectorAll(".movie-card"));
  let searchTimer = null;
  let lastScrollY = window.scrollY;
  let manuallyClosed = false;

  function saveFilters() {
    try {
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          q: searchInput?.value || "",
          ott: ottSelect?.value || "all",
          rating: ratingSelect?.value || "0",
          lang: langSelect?.value || "all",
          type: typeSelect?.value || "all",
          sort: sortSelect?.value || "newest",
        })
      );
    } catch {
      // Ignore storage errors in private mode
    }
  }

  function restoreFilters() {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (searchInput && typeof saved.q === "string") searchInput.value = saved.q;
      if (ottSelect && saved.ott) ottSelect.value = saved.ott;
      if (ratingSelect && saved.rating) ratingSelect.value = saved.rating;
      if (langSelect && saved.lang) langSelect.value = saved.lang;
      if (typeSelect && saved.type) typeSelect.value = saved.type;
      if (sortSelect && saved.sort) sortSelect.value = saved.sort;
    } catch {
      // Ignore storage errors
    }
  }

  function openMobileFilters() {
    if (filterSelects?.classList.contains("open")) return;
    filterSelects?.classList.add("open");
    mobileFilterToggle?.setAttribute("aria-expanded", "true");
  }

  function closeMobileFilters() {
    if (!filterSelects?.classList.contains("open")) return;
    filterSelects.classList.remove("open");
    mobileFilterToggle?.setAttribute("aria-expanded", "false");
  }

  function hasActiveFilters() {
    return Boolean(
      (searchInput?.value || "").trim() ||
        (ottSelect?.value || "all") !== "all" ||
        Number(ratingSelect?.value || 0) > 0 ||
        (langSelect?.value || "all") !== "all" ||
        (typeSelect?.value || "all") !== "all"
    );
  }

  function countActiveSelectFilters() {
    let n = 0;
    if ((ottSelect?.value || "all") !== "all") n++;
    if (Number(ratingSelect?.value || 0) > 0) n++;
    if ((langSelect?.value || "all") !== "all") n++;
    if ((typeSelect?.value || "all") !== "all") n++;
    return n;
  }

  function updateFilterToggleLabel() {
    if (!mobileFilterToggle) return;
    const count = countActiveSelectFilters();
    mobileFilterToggle.textContent = count > 0 ? `Filters (${count})` : "Filters";
    mobileFilterToggle.classList.toggle("has-active", count > 0);
  }

  mobileFilterToggle?.addEventListener("click", () => {
    const isOpen = filterSelects?.classList.toggle("open");
    manuallyClosed = !isOpen;
    mobileFilterToggle.setAttribute("aria-expanded", String(Boolean(isOpen)));
  });

  function applyFiltersAndSort() {
    const query = (searchInput?.value || "").trim().toLowerCase();
    const ott = ottSelect?.value || "all";
    const minRating = Number(ratingSelect?.value || 0);
    const lang = langSelect?.value || "all";
    const type = typeSelect?.value || "all";
    const sortBy = sortSelect?.value || "newest";

    const matching = [];

    for (const card of cards) {
      const searchBlob = card.dataset.search || "";
      const cardOtt = card.dataset.ott || "";
      const cardLangs = (card.dataset.langs || "").split("|").filter(Boolean);
      const cardType = card.dataset.type || "";
      const cardRating = Number(card.dataset.rating || 0);

      const ottMatch = ott === "all" || cardOtt === ott;
      const ratingMatch = minRating <= 0 || cardRating >= minRating;
      const langMatch = lang === "all" || cardLangs.includes(lang);
      const typeMatch = type === "all" || cardType === type;
      const queryMatch = !query || searchBlob.includes(query);

      const visible = ottMatch && ratingMatch && langMatch && typeMatch && queryMatch;
      card.hidden = !visible;
      if (visible) matching.push(card);
    }

    matching.sort((a, b) => {
      if (sortBy === "rating") {
        const diff = Number(b.dataset.rating || 0) - Number(a.dataset.rating || 0);
        if (diff !== 0) return diff;
        return Number(b.dataset.votes || 0) - Number(a.dataset.votes || 0);
      }
      if (sortBy === "votes") {
        return Number(b.dataset.votes || 0) - Number(a.dataset.votes || 0);
      }
      if (sortBy === "title") {
        return (a.dataset.title || "").localeCompare(b.dataset.title || "");
      }
      // Default: newest OTT / season release first, tie-break by rating
      const dateDiff = (b.dataset.date || "").localeCompare(a.dataset.date || "");
      if (dateDiff !== 0) return dateDiff;
      return Number(b.dataset.rating || 0) - Number(a.dataset.rating || 0);
    });

    for (const card of matching) {
      grid.appendChild(card);
    }

    if (resultsCount) {
      resultsCount.textContent = `Showing ${matching.length} of ${cards.length} titles`;
    }
    if (resetBtn) {
      resetBtn.hidden = !hasActiveFilters();
    }
    updateFilterToggleLabel();
    saveFilters();
    if (emptyState) {
      emptyState.hidden = matching.length > 0;
    }
  }

  for (const [el, name] of [
    [ottSelect, "ott"],
    [ratingSelect, "min_rating"],
    [langSelect, "lang"],
    [typeSelect, "type"],
    [sortSelect, "sort"],
  ]) {
    el?.addEventListener("change", () => {
      applyFiltersAndSort();
      trackEvent("filter_movies", { filter_type: name, filter_value: el.value });
    });
  }

  resetBtn?.addEventListener("click", () => {
    if (searchInput) searchInput.value = "";
    if (ottSelect) ottSelect.value = "all";
    if (ratingSelect) ratingSelect.value = "0";
    if (langSelect) langSelect.value = "all";
    if (typeSelect) typeSelect.value = "all";
    applyFiltersAndSort();
    trackEvent("filter_movies", { filter_type: "reset", filter_value: "all" });
  });

  searchInput?.addEventListener("input", () => {
    applyFiltersAndSort();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const len = searchInput.value.trim().length;
      if (len >= 2) {
        trackEvent("search_movies", { query_length: len });
      }
    }, 600);
  });

  window.addEventListener(
    "scroll",
    () => {
      const currentY = window.scrollY;
      if (currentY > lastScrollY + 18 && currentY > 80) {
        closeMobileFilters();
      } else if (currentY <= 20 && !manuallyClosed) {
        openMobileFilters();
      }
      lastScrollY = Math.max(0, currentY);
    },
    { passive: true }
  );

  function restoreScrollPosition() {
    try {
      const raw = sessionStorage.getItem(SCROLL_KEY);
      if (raw === null) return;
      sessionStorage.removeItem(SCROLL_KEY);
      const targetY = Number.parseInt(raw, 10);
      if (!Number.isFinite(targetY) || targetY <= 0) return;
      if (targetY > 80) closeMobileFilters();
      requestAnimationFrame(() => {
        window.scrollTo({ top: targetY, behavior: "instant" });
      });
    } catch {
      // Ignore storage errors
    }
  }

  window.addEventListener("pageshow", () => {
    restoreFilters();
    applyFiltersAndSort();
    restoreScrollPosition();
  });

  restoreFilters();
  applyFiltersAndSort();
  restoreScrollPosition();
}
