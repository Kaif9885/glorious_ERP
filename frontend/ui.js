function createSectionHeadingIcon() {
  const span = document.createElement("span");
  span.className = "student-attendance-icon";
  span.setAttribute("aria-hidden", "true");
  span.innerHTML = `<svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="18" cy="11" r="6" fill="#f4b52f33"></circle>
    <path d="M12 19h12l2 12-8-3-8 3 2-12Z" fill="#f4b52f24"></path>
    <path d="M15 23l2 2 4-4"></path>
  </svg>`;
  return span;
}

function decorateSchoolHeadings() {
  document.querySelectorAll(".page-heading h1, .page-heading h2").forEach((heading) => {
    if (
      heading.dataset.noHeadingIcon === "1" ||
      heading.closest(".login-view, .coaching-login-view, .modal-card, .school-dashboard-title") ||
      heading.querySelector(".student-attendance-icon")
    ) {
      return;
    }
    heading.classList.add("section-heading-with-icon");
    heading.prepend(createSectionHeadingIcon());
  });
}

function attachPasswordToggles() {
  document.querySelectorAll('input[type="password"]').forEach((input) => {
    if (input.dataset.passwordToggleReady === "1") return;
    input.dataset.passwordToggleReady = "1";

    const parent = input.parentNode;
    if (!parent) return;

    const wrap = document.createElement("div");
    wrap.className = "password-field-wrap";
    parent.insertBefore(wrap, input);
    wrap.appendChild(input);

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "password-toggle-btn";
    toggle.textContent = "Show";
    toggle.setAttribute("aria-label", "Show password");
    toggle.addEventListener("click", () => {
      const hidden = input.type === "password";
      input.type = hidden ? "text" : "password";
      toggle.textContent = hidden ? "Hide" : "Show";
      toggle.setAttribute("aria-label", hidden ? "Hide password" : "Show password");
    });
    wrap.appendChild(toggle);
  });
}

function enhanceTablesWithSearch() {
  document.querySelectorAll(".table-card").forEach((card) => {
    if (card.dataset.noSearch === "1") return;
    const table = card.querySelector("table");
    const tbody = table?.querySelector("tbody");
    if (!table || !tbody) return;

    const rows = Array.from(tbody.querySelectorAll("tr"));
    const existingWrap = card.querySelector(".table-search-wrap");
    if (rows.length < 4) {
      if (existingWrap) existingWrap.remove();
      return;
    }

    if (existingWrap) {
      const countEl = existingWrap.querySelector(".table-search-count");
      const searchInput = existingWrap.querySelector(".table-search-input");
      const nextCount = searchInput?.value.trim()
        ? countEl?.textContent || `${rows.length} rows`
        : `${rows.length} rows`;
      if (countEl && countEl.textContent !== nextCount) {
        countEl.textContent = nextCount;
      }
      return;
    }

    const wrap = document.createElement("div");
    wrap.className = "table-search-wrap";

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.className = "table-search-input";
    searchInput.placeholder = "Quick search in table...";
    searchInput.setAttribute("aria-label", "Quick search in table");

    const countEl = document.createElement("span");
    countEl.className = "table-search-count";
    countEl.textContent = `${rows.length} rows`;

    searchInput.addEventListener("input", () => {
      const q = searchInput.value.trim().toLowerCase();
      let visible = 0;
      Array.from(tbody.querySelectorAll("tr")).forEach((row) => {
        const matches = !q || row.textContent.toLowerCase().includes(q);
        row.style.display = matches ? "" : "none";
        if (matches) visible += 1;
      });
      countEl.textContent = q ? `${visible} of ${rows.length} matching` : `${rows.length} rows`;
    });

    wrap.appendChild(searchInput);
    wrap.appendChild(countEl);
    card.prepend(wrap);
  });
}

function enableModalEscapeClose() {
  if (document.body.dataset.escapeModalReady === "1") return;
  document.body.dataset.escapeModalReady = "1";
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const openModal = document.querySelector(".modal:not(.hidden), .modal-backdrop:not(.hidden)");
    if (!openModal) return;
    const cancelBtn = openModal.querySelector('[id^="cancel-"], [id^="close-"], .modal-close');
    if (cancelBtn) {
      cancelBtn.click();
    }
  });
}

function runUiEnhancements() {
  decorateSchoolHeadings();
  attachPasswordToggles();
  enhanceTablesWithSearch();
}

runUiEnhancements();
enableModalEscapeClose();

const uiObserver = new MutationObserver(() => {
  uiObserver.disconnect();
  try {
    runUiEnhancements();
  } finally {
    uiObserver.observe(document.body, { childList: true, subtree: true });
  }
});

uiObserver.observe(document.body, { childList: true, subtree: true });
