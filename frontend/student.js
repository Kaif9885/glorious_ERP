const loginPanel = document.querySelector("#student-login");
const dashboardPanel = document.querySelector("#student-dashboard");
const loginError = document.querySelector("#student-login-error");
const pageError = document.querySelector("#student-page-error");
const fromDateInput = document.querySelector("#student-attendance-from");
const toDateInput = document.querySelector("#student-attendance-to");
const attendanceResults = document.querySelector("#student-attendance-results");
const attendanceEmpty = document.querySelector("#student-attendance-empty");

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

function formatDate(value) {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC"
  });
}

function showLogin() {
  dashboardPanel.classList.add("hidden");
  loginPanel.classList.remove("hidden");
}

async function loadAttendance() {
  pageError.textContent = "";
  const from = fromDateInput?.value.trim() || "";
  const to = toDateInput?.value.trim() || "";
  if (!from || !to) {
    throw new Error("Select both FROM and To dates.");
  }
  if (from > to) {
    throw new Error("FROM date cannot be after To date.");
  }
  const { records, summary } = await request(
    `/api/student/attendance?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
  );
  document.querySelector("#student-present-count").textContent = summary.present;
  document.querySelector("#student-absent-count").textContent = summary.absent;
  document.querySelector("#student-marked-count").textContent = summary.marked;
  if (!records.length) {
    attendanceResults?.classList.add("hidden");
    attendanceEmpty?.classList.remove("hidden");
    document.querySelector("#student-attendance-table").innerHTML = "";
    return;
  }
  attendanceEmpty?.classList.add("hidden");
  attendanceResults?.classList.remove("hidden");
  document.querySelector("#student-attendance-table").innerHTML = `<table>
      <thead><tr><th>Date</th><th>Status</th></tr></thead>
      <tbody>${records.map((record) => `
        <tr>
          <td>${escapeHtml(formatDate(record.date))}</td>
          <td><span class="status-pill ${record.status === "Present" ? "present" : ""}">${escapeHtml(record.status)}</span></td>
        </tr>`).join("")}</tbody>
    </table>`;
}

function renderStudentProfile(student) {
  const detailsContainer = document.querySelector("#student-profile-details");
  if (!detailsContainer) return;
  const joinedOn = student.createdAt ? formatDate(String(student.createdAt).slice(0, 10)) : "—";
  const rows = [
    ["Full Name", student.firstName || "—"],
    ["Student ID", student.studentId || "—"],
    ["Roll Number", student.rollNumber || "—"],
    ["Class", student.classNumber === null || student.classNumber === undefined ? "—" : studentClassLabel(student.classNumber)],
    ["Mobile Number", student.phone || "Not set"],
    ["Class Mentor", student.mentorName || "Not assigned"],
    ["School Code", student.schoolCode || "—"],
    ["Joined On", joinedOn]
  ];
  detailsContainer.innerHTML = rows.map(([label, value]) => `
    <div class="profile-detail-item">
      <dt>${escapeHtml(label)}</dt>
      <dd>${escapeHtml(value)}</dd>
    </div>
  `).join("");
}

function studentClassLabel(value) {
  return Number(value) === -2 ? "Nursery"
    : Number(value) === -1 ? "LKG"
      : Number(value) === 0 ? "UKG"
        : `Class ${value}`;
}

async function loadStudentNotices() {
  pageError.textContent = "";
  const { notices } = await request("/api/student/notices");
  const container = document.querySelector("#student-notice-list");
  if (!container) return;
  container.innerHTML = notices.length
    ? notices.map((notice) => `
        <article class="notice-card">
          <h3>${escapeHtml(notice.title)} <span class="notice-date">${escapeHtml(formatDate(String(notice.createdAt || "").slice(0, 10)))}</span></h3>
          <p>${escapeHtml(notice.message)}</p>
        </article>
      `).join("")
    : '<div class="empty-state">No notices have been published yet.</div>';
}

function setStudentPage(pageName) {
  const activePage = ["profile", "notices"].includes(pageName) ? pageName : "attendance";
  document.querySelector("#student-attendance-page")?.classList.toggle("hidden", activePage !== "attendance");
  document.querySelector("#student-notices-page")?.classList.toggle("hidden", activePage !== "notices");
  document.querySelector("#student-profile-page")?.classList.toggle("hidden", activePage !== "profile");
  document.querySelectorAll("[data-student-page]").forEach((button) => {
    button.classList.toggle("active", button.dataset.studentPage === activePage);
  });
  if (activePage === "notices") {
    loadStudentNotices().catch((error) => {
      pageError.textContent = error.message;
    });
  }
}

async function showStudentPortal() {
  const { student, today } = await request("/api/student/me");
  const welcomeElement = document.querySelector("#student-welcome");
  if (welcomeElement) {
    const displayName = String(student.firstName || "").trim() || "Student";
    const displayId = String(student.studentId || "").trim();
    welcomeElement.innerHTML = displayId
      ? `Welcome <strong class="sidebar-welcome-name">${escapeHtml(displayName)}</strong> <span class="sidebar-welcome-id">[${escapeHtml(displayId)}]</span>`
      : `Welcome <strong class="sidebar-welcome-name">${escapeHtml(displayName)}</strong>`;
    welcomeElement.classList.remove("hidden");
  }
  const profileElement = document.querySelector("#student-profile");
  if (profileElement) {
    profileElement.textContent =
      `${student.firstName} · Student ID: ${student.studentId} · Roll no: ${student.rollNumber} · ${studentClassLabel(student.classNumber)}`;
  }
  renderStudentProfile(student);
  if (fromDateInput) fromDateInput.max = today;
  if (toDateInput) toDateInput.max = today;
  attendanceResults?.classList.add("hidden");
  attendanceEmpty?.classList.add("hidden");
  loginPanel.classList.add("hidden");
  dashboardPanel.classList.remove("hidden");
  if (new URLSearchParams(window.location.search).get("embed") === "1") {
    document.body.classList.add("embedded-role-portal");
  }
  setStudentPage("profile");
}

document.querySelectorAll("[data-student-page]").forEach((button) => {
  button.addEventListener("click", () => {
    setStudentPage(button.dataset.studentPage);
    closeStudentNavigation();
  });
});

const studentNavigation = document.querySelector(".role-student-page .role-sidebar");
const studentMenuToggle = document.querySelector(".role-student-page .portal-menu-toggle");
function closeStudentNavigation() {
  studentNavigation?.classList.remove("menu-open");
  studentMenuToggle?.setAttribute("aria-expanded", "false");
  studentMenuToggle?.setAttribute("aria-label", "Open navigation");
}
studentMenuToggle?.addEventListener("click", () => {
  const open = studentNavigation?.classList.toggle("menu-open") ?? false;
  studentMenuToggle.setAttribute("aria-expanded", String(open));
  studentMenuToggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
});
studentNavigation?.addEventListener("click", (event) => {
  if (event.target === studentNavigation) closeStudentNavigation();
});

document.querySelector("#student-attendance-filter").addEventListener("submit", (event) => {
  event.preventDefault();
  loadAttendance().catch((error) => {
    pageError.textContent = error.message;
  });
});

document.querySelector("#student-logout").addEventListener("click", async () => {
  try {
    await request("/api/student/logout", { method: "POST" });
    (window.top || window).location.assign("/student");
  } catch (error) {
    pageError.textContent = error.message;
  }
});

request("/api/student/me")
  .then(showStudentPortal)
  .catch((error) => {
    if (error.status === 401) {
      (window.top || window).location.replace("/student");
    } else {
      loginError.textContent = error.message;
      showLogin();
    }
  });
