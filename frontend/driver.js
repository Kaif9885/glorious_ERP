const driverError = document.querySelector("#driver-error");

async function request(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || "Request could not be completed.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function renderNotices(notices) {
  if (!notices.length) return '<div class="empty-state">Abhi koi notice nahi hai.</div>';
  return notices.map((notice) => `
    <article class="notice-card">
      <h3>${escapeHtml(notice.title)}</h3>
      <p>${escapeHtml(notice.message)}</p>
    </article>`).join("");
}

async function loadDriverDashboard() {
  const [{ driver }, { notices }] = await Promise.all([
    request("/api/driver/me"),
    request("/api/driver/notices")
  ]);
  document.querySelector("#driver-profile").textContent =
    `${driver.fullName} · Mobile: ${driver.phone}`;
  document.querySelector("#driver-notices").innerHTML = renderNotices(notices);
  if (new URLSearchParams(window.location.search).get("embed") === "1") {
    document.body.classList.add("embedded-role-portal");
  }
  document.querySelector(".role-dashboard").classList.remove("hidden");
}

document.querySelector("#driver-logout").addEventListener("click", async () => {
  try {
    await request("/api/driver/logout", { method: "POST" });
    window.location.assign("/?role=driver");
  } catch (error) {
    driverError.textContent = error.message;
  }
});

loadDriverDashboard().catch((error) => {
  if (error.status === 401) {
    window.location.replace("/?role=driver");
  } else {
    driverError.textContent = error.message;
  }
});
