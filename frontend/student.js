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
  if (!response.ok) throw new Error(data.error || "Request could not be completed.");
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

async function showStudentPortal() {
  const { student, today } = await request("/api/student/me");
  document.querySelector("#student-profile").textContent =
    `${student.firstName} · Student ID: ${student.studentId} · Roll no: ${student.rollNumber} · Class ${student.classNumber}`;
  monthInput.value = today.slice(0, 7);
  monthInput.max = today.slice(0, 7);
  loginPanel.classList.add("hidden");
  dashboardPanel.classList.remove("hidden");
  if (new URLSearchParams(window.location.search).get("embed") === "1") {
    document.body.classList.add("embedded-role-portal");
  }
  await loadAttendance();
}

document.querySelector("#student-attendance-filter").addEventListener("submit", (event) => {
  event.preventDefault();
  loadAttendance().catch((error) => {
    pageError.textContent = error.message;
  });
});

document.querySelector("#student-logout").addEventListener("click", async () => {
  try {
    await request("/api/student/logout", { method: "POST" });
    window.location.assign("/?role=student");
  } catch (error) {
    pageError.textContent = error.message;
  }
});

request("/api/student/me")
  .then(showStudentPortal)
  .catch((error) => {
    if (error.status === 401) {
      window.location.replace("/?role=student");
    } else {
      loginError.textContent = error.message;
      showLogin();
    }
  });
