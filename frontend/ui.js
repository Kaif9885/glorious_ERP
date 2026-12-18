function decorateSchoolHeadings() {
  document.querySelectorAll("h1, h2").forEach((heading) => {
    if (heading.dataset.noHeadingIcon === "1" || heading.querySelector(".heading-icon")) return;
    const headingText = heading.textContent.trim();
    if (/^(💰|⏳)/u.test(headingText)) return;
    const label = headingText.toLowerCase();
    const icon = label.includes("student") ? "🎓"
      : label.includes("teacher") ? "👩‍🏫"
      : label.includes("attendance") ? "📅"
      : label.includes("driver") ? "🚌"
      : label.includes("fee") ? "💰"
      : label.includes("expense") ? "⏳"
      : label.includes("notice") ? "📢"
      : label.includes("mentor") ? "👥"
      : label.includes("leave") ? "🌿"
      : label.includes("referral") ? "🤝"
      : label.includes("resign") ? "📝"
      : label.includes("profile") ? "👤"
      : label.includes("dashboard") || label.includes("school") ? "🏫"
      : "";
    if (!icon) return;
    const iconElement = document.createElement("span");
    iconElement.className = "heading-icon";
    iconElement.setAttribute("aria-hidden", "true");
    iconElement.textContent = icon;
    heading.prepend(iconElement);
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
      if (countEl) countEl.textContent = `${rows.length} rows`;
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

decorateSchoolHeadings();
attachPasswordToggles();
enhanceTablesWithSearch();
enableModalEscapeClose();

const uiObserver = new MutationObserver(() => {
  decorateSchoolHeadings();
  attachPasswordToggles();
  enhanceTablesWithSearch();
});

uiObserver.observe(document.body, { childList: true, subtree: true });
