(() => {
  const STORAGE_KEY = "ghsc_guide_seen_v1";
  const path = window.location.pathname;

  const PAGE_KEY = path === "/" || path === "/index.html"
    ? "home"
    : path.startsWith("/student/dashboard") || path === "/student.html"
      ? "student"
      : null;

  if (!PAGE_KEY) return;

  const STEPS_BY_PAGE = {
    home: [
      {
        selector: ".role-selector",
        title: "Choose your portal",
        body: "Tap your role card — Student, Teacher, Driver, School Management, Founder, Coaching, or Visitor — to continue."
      },
      {
        selector: "a.role-option[href='/student']",
        title: "Student Login",
        body: "Students tap here to sign in with Student ID, password, and the Security Code."
      },
      {
        selector: ".glori-launcher",
        title: "Need help? Ask Glori",
        body: "Tap this icon anytime to chat in English or Hindi. Glori helps students use the portal."
      }
    ],
    student: [
      {
        selector: ".student-portal-header",
        title: "Welcome bar & menu",
        body: "On mobile, tap the menu button at the top-left to switch between your pages."
      },
      {
        selector: "#student-navigation, .role-sidebar",
        title: "Your sections",
        body: "Open My Profile to view details, My Attendance to check dates, and Notices for school updates."
      },
      {
        selector: ".glori-launcher",
        title: "Ask Glori anytime",
        body: "Stuck? Tap Ask Glori, choose English or Hindi, and share your Student ID if you need your mentor's name."
      }
    ]
  };

  const style = document.createElement("style");
  style.textContent = `
    .ghsc-guide-overlay{position:fixed;inset:0;z-index:2000;background:rgba(7,16,12,.58);pointer-events:auto}
    .ghsc-guide-highlight{position:relative;z-index:2001!important;outline:3px solid #f4b52f!important;outline-offset:4px;border-radius:12px}
    .ghsc-guide-card{position:fixed;z-index:2002;width:min(340px,calc(100vw - 28px));padding:14px 16px;border-radius:14px;border:1px solid #f4b52f88;background:#10211a;color:#eef4f0;box-shadow:0 18px 42px rgba(0,0,0,.45);font-family:inherit}
    .ghsc-guide-step{font-size:11px;font-weight:700;color:#f4b52f;letter-spacing:.04em;text-transform:uppercase}
    .ghsc-guide-title{margin:4px 0 6px;font-size:16px;font-weight:700;color:#fff}
    .ghsc-guide-body{margin:0 0 12px;font-size:13px;line-height:1.45;color:#cbd7d0}
    .ghsc-guide-actions{display:flex;align-items:center;justify-content:space-between;gap:8px}
    .ghsc-guide-btn{border:1px solid #395044;background:#183026;color:#eef4f0;border-radius:9px;padding:7px 12px;font:inherit;font-size:12px;font-weight:600;cursor:pointer}
    .ghsc-guide-btn-primary{border-color:#f4b52f;background:#f4b52f;color:#10211a}
    .ghsc-guide-replay{position:fixed;left:max(14px,env(safe-area-inset-left));bottom:max(14px,env(safe-area-inset-bottom));z-index:1199;border:1px solid #395044;background:#10211ae6;color:#f4b52f;border-radius:999px;padding:8px 13px;font:inherit;font-size:12px;font-weight:700;cursor:pointer;box-shadow:0 8px 20px rgba(0,0,0,.28)}
    .ghsc-guide-replay:hover{border-color:#f4b52f}
  `;
  document.head.append(style);

  const replayBtn = document.createElement("button");
  replayBtn.type = "button";
  replayBtn.className = "ghsc-guide-replay";
  replayBtn.textContent = "? Guide";
  replayBtn.setAttribute("aria-label", "Open user guide");
  document.body.append(replayBtn);

  let overlay = null;
  let card = null;
  let highlighted = null;
  let currentStep = 0;

  function seenMap() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    } catch {
      return {};
    }
  }

  function markSeen() {
    try {
      const next = seenMap();
      next[PAGE_KEY] = true;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors (private browsing)
    }
  }

  function clearHighlight() {
    if (highlighted) {
      highlighted.classList.remove("ghsc-guide-highlight");
      highlighted = null;
    }
  }

  function closeGuide(markDone = true) {
    clearHighlight();
    overlay?.remove();
    card?.remove();
    overlay = null;
    card = null;
    if (markDone) markSeen();
  }

  function positionCard(target) {
    if (!card) return;
    if (!target) {
      card.style.left = "50%";
      card.style.top = "50%";
      card.style.transform = "translate(-50%, -50%)";
      return;
    }
    const rect = target.getBoundingClientRect();
    const margin = 12;
    const cardW = card.offsetWidth || 320;
    const cardH = card.offsetHeight || 160;
    let left = Math.min(Math.max(margin, rect.left), window.innerWidth - cardW - margin);
    let top = rect.bottom + margin;
    if (top + cardH > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - cardH - margin);
    }
    card.style.transform = "none";
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }

  function renderStep() {
    const steps = STEPS_BY_PAGE[PAGE_KEY].filter((s) => document.querySelector(s.selector));
    if (!steps.length) {
      closeGuide(true);
      return;
    }
    if (currentStep >= steps.length) currentStep = steps.length - 1;
    if (currentStep < 0) currentStep = 0;

    clearHighlight();
    const step = steps[currentStep];
    const target = document.querySelector(step.selector);
    if (target) {
      highlighted = target;
      target.classList.add("ghsc-guide-highlight");
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    const isFirst = currentStep === 0;
    const isLast = currentStep === steps.length - 1;
    card.innerHTML = `
      <div class="ghsc-guide-step">Step ${currentStep + 1} of ${steps.length}</div>
      <div class="ghsc-guide-title"></div>
      <p class="ghsc-guide-body"></p>
      <div class="ghsc-guide-actions">
        <button type="button" class="ghsc-guide-btn" data-guide-action="skip">Skip</button>
        <div style="display:flex;gap:6px;">
          ${isFirst ? "" : '<button type="button" class="ghsc-guide-btn" data-guide-action="back">Back</button>'}
          <button type="button" class="ghsc-guide-btn ghsc-guide-btn-primary" data-guide-action="${isLast ? "done" : "next"}">${isLast ? "Done" : "Next"}</button>
        </div>
      </div>`;
    card.querySelector(".ghsc-guide-title").textContent = step.title;
    card.querySelector(".ghsc-guide-body").textContent = step.body;
    positionCard(target);
  }

  function startGuide() {
    closeGuide(false);
    currentStep = 0;
    overlay = document.createElement("div");
    overlay.className = "ghsc-guide-overlay";
    overlay.addEventListener("click", () => closeGuide(true));
    card = document.createElement("div");
    card.className = "ghsc-guide-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "First-time user guide");
    card.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-guide-action]");
      if (!btn) return;
      const action = btn.dataset.guideAction;
      if (action === "next") { currentStep += 1; renderStep(); }
      else if (action === "back") { currentStep -= 1; renderStep(); }
      else closeGuide(true);
    });
    document.body.append(overlay, card);
    renderStep();
  }

  replayBtn.addEventListener("click", startGuide);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && overlay) closeGuide(true);
  });

  if (!seenMap()[PAGE_KEY]) {
    window.setTimeout(startGuide, 500);
  }
})();
