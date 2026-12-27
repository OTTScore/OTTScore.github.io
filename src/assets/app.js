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
  const cards = Array.from(grid.querySelectorAll(".movie-card"));
  let searchTimer = null;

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
    mobileFilterToggle.setAttribute("aria-expanded", String(Boolean(isOpen)));
  });

  function applyFiltersAndSort() {
    const query = (searchInput?.value || "").trim().toLowerCase();
    const ott = ottSelect?.value || "all";
    const minRating = Number(ratingSelect?.value || 0);
    const lang = langSelect?.value || "all";
    const type = typeSelect?.value || "all";
    const sortBy = sortSelect?.value || "rating";

    const matching = [];

    for (const card of cards) {
      const searchBlob = card.dataset.search || "";
      const cardOtt = card.dataset.ott || "";
      const cardLang = card.dataset.lang || "";
      const cardType = card.dataset.type || "";
      const cardRating = Number(card.dataset.rating || 0);

      const ottMatch = ott === "all" || cardOtt === ott;
      const ratingMatch = minRating <= 0 || cardRating >= minRating;
      const langMatch = lang === "all" || cardLang === lang;
      const typeMatch = type === "all" || cardType === type;
      const queryMatch = !query || searchBlob.includes(query);

      const visible = ottMatch && ratingMatch && langMatch && typeMatch && queryMatch;
      card.hidden = !visible;
      if (visible) matching.push(card);
    }

    matching.sort((a, b) => {
      if (sortBy === "newest") {
        return (b.dataset.date || "").localeCompare(a.dataset.date || "");
      }
      if (sortBy === "votes") {
        return Number(b.dataset.votes || 0) - Number(a.dataset.votes || 0);
      }
      if (sortBy === "title") {
        return (a.dataset.title || "").localeCompare(b.dataset.title || "");
      }
      const diff = Number(b.dataset.rating || 0) - Number(a.dataset.rating || 0);
      if (diff !== 0) return diff;
      return Number(b.dataset.votes || 0) - Number(a.dataset.votes || 0);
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

  applyFiltersAndSort();
}
