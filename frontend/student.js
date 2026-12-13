const loginPanel = document.querySelector("#student-login");
const dashboardPanel = document.querySelector("#student-dashboard");
const loginError = document.querySelector("#student-login-error");
const pageError = document.querySelector("#student-page-error");
const monthInput = document.querySelector("#student-attendance-month");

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
  const { records, summary } = await request(
    `/api/student/attendance?month=${encodeURIComponent(monthInput.value)}`
  );
  document.querySelector("#student-present-count").textContent = summary.present;
  document.querySelector("#student-absent-count").textContent = summary.absent;
  document.querySelector("#student-marked-count").textContent = summary.marked;
  document.querySelector("#student-attendance-table").innerHTML = records.length
    ? `<table>
        <thead><tr><th>Date</th><th>Status</th></tr></thead>
        <tbody>${records.map((record) => `
          <tr>
            <td>${escapeHtml(formatDate(record.date))}</td>
            <td><span class="status-pill ${record.status === "Present" ? "present" : ""}">${escapeHtml(record.status)}</span></td>
          </tr>`).join("")}</tbody>
      </table>`
    : '<div class="table-empty">Is mahine abhi attendance mark nahi hui hai.</div>';
}

function renderStudentProfile(student) {
  const detailsContainer = document.querySelector("#student-profile-details");
  if (!detailsContainer) return;
  const joinedOn = student.createdAt ? formatDate(String(student.createdAt).slice(0, 10)) : "—";
  const rows = [
    ["Full Name", student.firstName || "—"],
    ["Student ID", student.studentId || "—"],
    ["Roll Number", student.rollNumber || "—"],
    ["Class", student.classNumber ? `Class ${student.classNumber}` : "—"],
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
    : '<div class="empty-state">Abhi koi notice publish nahi hua hai.</div>';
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
  const profileElement = document.querySelector("#student-profile");
  if (profileElement) {
    profileElement.textContent =
      `${student.firstName} · Student ID: ${student.studentId} · Roll no: ${student.rollNumber} · Class ${student.classNumber}`;
  }
  renderStudentProfile(student);
  monthInput.value = today.slice(0, 7);
  monthInput.max = today.slice(0, 7);
  loginPanel.classList.add("hidden");
  dashboardPanel.classList.remove("hidden");
  if (new URLSearchParams(window.location.search).get("embed") === "1") {
    document.body.classList.add("embedded-role-portal");
  }
  setStudentPage("attendance");
  await loadAttendance();
}

document.querySelectorAll("[data-student-page]").forEach((button) => {
  button.addEventListener("click", () => setStudentPage(button.dataset.studentPage));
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
