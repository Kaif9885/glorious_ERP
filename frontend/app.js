const contactView = document.querySelector("#contact-view");
const loginForm = document.querySelector("#login-form");
const loginError = document.querySelector("#login-error");
const appView = document.querySelector("#app-view");
const toast = document.querySelector("#toast");

let currentUser = null;
const schoolManagementRoles = new Set(["admin", "managing_director", "principal", "director"]);
let currentTeachers = [];
let currentDrivers = [];
let currentAdminReferrals = [];
let currentAdminResignations = [];
let currentAdminLeaveRequests = [];
let currentMentorAssignments = [];
let currentManagementStudents = [];
let editingManagementStudentId = null;
let mentorSelectionRequest = 0;
let editingTeacherId = null;
let editingDriverId = null;
let trackingDriverId = null;
let routeDriverId = null;
let warningDriverId = null;
let driverPollingTimer = null;
let editingReferralRewardId = null;
let editingResignationReviewId = null;
let currentFeePayments = [];
let currentFinanceStudents = [];
let toastTimer;

function formatClassName(value) {
  const number = Number(value);
  if (number === -2) return "Nursery";
  if (number === -1) return "LKG";
  if (number === 0) return "UKG";
  return `Class ${value}`;
}

async function loadSecurityCode() {
  const question = document.querySelector("#security-code-question");
  const challengeId = document.querySelector("#security-code-challenge-id");
  question.textContent = "Loading security code...";
  try {
    const challenge = await request("/api/security-code", { method: "POST" });
    question.textContent = challenge.question;
    challengeId.value = challenge.challengeId;
  } catch (error) {
    question.textContent = "Security code unavailable";
    loginError.textContent = error.message;
  }
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  let data;
  try {
    data = await response.json();
  } catch {
    const error = new Error("The server returned a webpage instead of API data. Check that the backend is running and refresh.");
    error.status = response.status;
    throw error;
  }

  if (!response.ok) {
    const error = new Error(data.error || "The request could not be completed.");
    error.status = response.status;
    throw error;
  }

  return data;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    };
    return entities[character];
  });
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add("hidden"), 3000);
}

function formatDate(value) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  });
}

function formatTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatDuration(loginTime, logoutTime) {
  if (!loginTime) return "—";
  if (!logoutTime) return "In progress";

  const duration = Date.parse(logoutTime) - Date.parse(loginTime);
  if (!Number.isFinite(duration) || duration < 0) return "—";
  const minutes = Math.floor(duration / 60000);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function formatSalary(value) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0
  }).format(Number(value));
}

function renderAppProfile(user) {
  const detailsContainer = document.querySelector("#admin-profile-details");
  if (!detailsContainer || !user) return;
  const isFounder = user.role === "founder";
  const profileDescription = document.querySelector("#account-profile-description");
  if (profileDescription) {
    profileDescription.textContent = isFounder
      ? "Your registered founder profile details."
      : "Your registered administrator profile details.";
  }
  const rows = [
    ["Full Name", user.fullName || (isFounder ? "School Founder" : "School Administrator")],
    [isFounder ? "Founder ID" : "Admin ID", user.username || "—"],
    ["Role", isFounder ? "Founder" : "School Administrator"],
    ["Mobile Number", user.phone || "Not set"],
    ["School Code", user.schoolCode || "GHSC"]
  ];
  detailsContainer.innerHTML = rows.map(([label, value]) => `
    <div class="profile-detail-item">
      <dt>${escapeHtml(label)}</dt>
      <dd>${escapeHtml(value)}</dd>
    </div>
  `).join("");
}

function setPage(pageName) {
  if (currentUser && !schoolManagementRoles.has(currentUser.role) && currentUser.role !== "founder") return;
  if (currentUser?.role === "founder" && !["profile", "founder-login", "founder-attendance", "fee-collection", "daily-expenses"].includes(pageName)) return;
  const attendancePageNames = new Set([
    "teacher-attendance",
    "my-attendance",
    "my-leave-balance",
    "leave-request",
    "referral",
    "resignation"
  ]);
  const attendanceNavigationOpen = attendancePageNames.has(pageName);
  const admissionNavigationOpen = pageName === "students";
  const teachersNavigationOpen = pageName === "teachers";
  const mentorNavigationOpen = false;
  const financeNavigationOpen = ["fee-collection", "daily-expenses"].includes(pageName);
  const founderNavigationOpen = ["founder-login", "founder-attendance", "fee-collection", "daily-expenses"].includes(pageName);
  const pageId = pageName === "my-attendance"
    ? "teacher-attendance-page"
    : `${pageName}-page`;

  document.querySelectorAll(".page-section").forEach((page) => {
    page.classList.toggle("hidden", page.id !== pageId);
  });
  const selectedAttendanceTab = pageName === "teacher-attendance" ? "login" : pageName;
  document.querySelectorAll("[data-attendance-tab]").forEach((button) => {
    const active = attendanceNavigationOpen && button.dataset.attendanceTab === selectedAttendanceTab;
    button.classList.toggle("active", active);
    if (active) {
      button.setAttribute("aria-current", "page");
    } else {
      button.removeAttribute("aria-current");
    }
  });
  document.querySelectorAll("[data-page]").forEach((button) => {
    button.classList.toggle(
      "active",
      button.dataset.page === pageName ||
        (button.dataset.page === "teacher-attendance" && attendanceNavigationOpen) ||
        (button.dataset.page === "fee-collection" && financeNavigationOpen)
    );
  });
  const financeNavigation = document.querySelector("#finance-nav");
  financeNavigation.querySelector(".sub-navigation").classList.toggle("hidden", !financeNavigationOpen);
  financeNavigation.querySelector("[data-page]").setAttribute("aria-expanded", String(financeNavigationOpen));
  document.querySelectorAll("[data-finance-tab]").forEach((button) => {
    const active = financeNavigationOpen && button.dataset.financeTab === pageName;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  const founderNavigation = document.querySelector("#founder-nav");
  founderNavigation.querySelector(".sub-navigation").classList.toggle("hidden", !founderNavigationOpen);
  const founderNavigationButton = founderNavigation.querySelector("#founder-nav-button");
  founderNavigationButton.classList.toggle("active", founderNavigationOpen);
  founderNavigationButton.setAttribute("aria-expanded", String(founderNavigationOpen));
  const mentorNavigation = document.querySelector("#mentor-nav");
  mentorNavigation.querySelector(".sub-navigation").classList.toggle("hidden", !mentorNavigationOpen);
  mentorNavigation.querySelector("[data-page]").setAttribute("aria-expanded", String(mentorNavigationOpen));
  const admissionNavigation = document.querySelector("#admission-nav");
  admissionNavigation.querySelector(".sub-navigation").classList.toggle("hidden", !admissionNavigationOpen);
  admissionNavigation.querySelector("[data-nav-parent]").setAttribute("aria-expanded", String(admissionNavigationOpen));
  admissionNavigation.querySelector("[data-nav-parent]").classList.toggle("active", admissionNavigationOpen);
  const teachersNavigation = document.querySelector("#teachers-nav");
  teachersNavigation.querySelector(".sub-navigation").classList.toggle("hidden", !teachersNavigationOpen);
  teachersNavigation.querySelector("[data-nav-parent]").setAttribute("aria-expanded", String(teachersNavigationOpen));
  teachersNavigation.querySelector("[data-nav-parent]").classList.toggle("active", teachersNavigationOpen);
  document.querySelectorAll("[data-mentor-tab]").forEach((button) => {
    button.classList.toggle("active", mentorNavigationOpen && button.dataset.mentorTab === pageName);
  });
  if (!attendanceNavigationOpen) closeMobileNavigation();


  const loaders = {
    profile: () => renderAppProfile(currentUser),
    dashboard: loadDashboard,
    teachers: loadTeachers,
    students: loadManagementStudents,
    "fee-collection": loadFeeCollection,
    "daily-expenses": loadDailyExpenses,
    "founder-login": loadFounderAttendance,
    "founder-attendance": loadFounderAttendance,
    "teacher-attendance": loadActiveAttendance,
    "my-attendance": loadMyAttendance,
    "my-leave-balance": loadMyLeaveBalance,
    "leave-request": loadLeaveRequestsPage,
    referral: loadReferralsPage,
    resignation: loadResignationsPage,
    "teacher-mentors": loadTeacherMentors,
    drivers: loadDrivers,
    referrals: loadAdminReferrals,
    resignations: loadAdminResignations,
    "leave-applications": loadAdminLeaveApplications,
    report: async () => {
      await loadTeachers();
      await loadReport();
    },
    notices: loadNotices
  };
  if (driverPollingTimer) {
    clearInterval(driverPollingTimer);
    driverPollingTimer = null;
  }
  if (pageName === "drivers") {
    driverPollingTimer = setInterval(() => {
      loadDrivers().catch(() => {});
    }, 10000);
  }
  Promise.resolve(loaders[pageName]?.()).catch((error) => showToast(error.message));
}

async function loadFounderAttendance() {
  const from = document.querySelector("#founder-attendance-from").value;
  const to = document.querySelector("#founder-attendance-to").value;
  if (!from || !to) throw new Error("Select both FROM and To dates.");
  if (from > to) throw new Error("FROM date cannot be after To date.");
  const { current, records } = await request(`/api/founder/attendance?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  const loginCard = document.querySelector("#founder-current-login");
  loginCard.innerHTML = current
    ? `<p><strong>${escapeHtml(current.date)}</strong> · ${escapeHtml(current.day)}</p><p>Login time: <strong>${escapeHtml(formatTime(current.loginTime))}</strong></p><p>Logout time: <strong>${escapeHtml(current.logoutTime ? formatTime(current.logoutTime) : "Currently logged in")}</strong></p>`
    : '<div class="table-empty">No login record found for this session.</div>';
  const table = document.querySelector("#founder-attendance-table");
  table.innerHTML = records.length
    ? `<table><thead><tr><th>Date</th><th>Day</th><th>Login time</th><th>Logout time</th><th>Total time</th><th>Status</th></tr></thead><tbody>${records.map((record) => `<tr><td>${escapeHtml(formatDate(record.date))}</td><td>${escapeHtml(record.day)}</td><td>${escapeHtml(formatTime(record.loginTime))}</td><td>${escapeHtml(record.logoutTime ? formatTime(record.logoutTime) : "—")}</td><td>${escapeHtml(record.totalMinutes === null ? "In progress" : `${Math.floor(record.totalMinutes / 60)}h ${record.totalMinutes % 60}m`)}</td><td>${escapeHtml(record.status)}</td></tr>`).join("")}</tbody></table>`
    : '<div class="table-empty">No founder attendance records found for this date range.</div>';
}

function setMobileNavigationOpen(isOpen) {
  const sidebar = document.querySelector("#main-sidebar");
  sidebar.classList.toggle("menu-open", isOpen);
  sidebar.inert = window.matchMedia("(max-width: 760px)").matches && !isOpen;
  document.querySelector("#navigation-backdrop").classList.toggle("hidden", !isOpen);
  const toggle = document.querySelector("#menu-toggle");
  toggle.setAttribute("aria-expanded", String(isOpen));
  toggle.setAttribute("aria-label", isOpen ? "Close navigation menu" : "Open navigation menu");
}

function closeMobileNavigation() {
  setMobileNavigationOpen(false);
}

function renderNotices(notices, showDelete = false) {
  if (!notices.length) {
    return '<div class="empty-state">No notices have been published yet.</div>';
  }

  return notices.map((notice) => {
    const deleteAction = showDelete
      ? `<div class="notice-actions"><button class="delete-button" type="button" data-delete-notice="${notice.id}">Delete</button></div>`
      : "";
    return `
      <article class="notice-card">
        <h3>${escapeHtml(notice.title)}<span class="notice-date">${escapeHtml(formatDate(notice.createdAt.slice(0, 10)))}</span></h3>
        ${notice.audience ? `<p class="muted">For ${notice.audience === "teachers" ? "teachers" : notice.audience === "drivers" ? "drivers" : "everyone"}</p>` : ""}
        <p>${escapeHtml(notice.message)}</p>
        ${deleteAction}
      </article>`;
  }).join("");
}

async function loadNotices() {
  const { notices } = await request("/api/notices");
  document.querySelector("#dashboard-notices").innerHTML =
    renderNotices(notices.slice(0, 3));
  document.querySelector("#notice-list").innerHTML =
    renderNotices(notices, true);
}

async function loadDashboard() {
  const [{ stats }, { notices }] = await Promise.all([
    request("/api/dashboard"),
    request("/api/notices")
  ]);
  document.querySelector("#teacher-count").textContent = stats.teacherCount;
  document.querySelector("#present-count").textContent =
    `${stats.presentCount}/${stats.teacherCount}`;
  document.querySelector("#absent-count").textContent = stats.absentCount;
  document.querySelector("#dashboard-notices").innerHTML =
    renderNotices(notices.slice(0, 3));
  document.querySelector("#notice-list").innerHTML =
    renderNotices(notices, true);
}

function localDateInputValue() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function makeWhatsAppUrl(phone, message) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 10) digits = `91${digits}`;
  if (digits.length < 11 || digits.length > 15) return "";
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

function getFeeReceiptMessage(payment) {
  const feePeriod = payment.feeMonth
    ? ` (${payment.feeMonth}${payment.feeMonthEnd && payment.feeMonthEnd !== payment.feeMonth ? ` to ${payment.feeMonthEnd}` : ""})`
    : "";
  return [
    "Glorious High-Tech School — Fee Receipt",
    `Receipt: ${payment.receiptNumber}`,
    `Student: ${payment.studentName} (${payment.studentId}), ${formatClassName(payment.classNumber)}`,
    `Fee: ${payment.feeTypes}${feePeriod}`,
    `Amount paid: ${formatSalary(payment.amount)}`,
    `Payment date: ${payment.paidOn}`,
    `Payment method: ${payment.paymentMethod}`,
    "Thank you."
  ].join("\n");
}

function renderFeePaymentTable(payments) {
  currentFeePayments = payments;
  if (!payments.length) return '<div class="table-empty">No fee payment records found yet.</div>';
  return `<table>
    <thead><tr><th>Student name</th><th>Class</th><th>Payment date</th><th>Fee</th><th>Months</th><th>Payment method</th><th>Amount</th><th>Receipt</th><th>WhatsApp</th></tr></thead>
    <tbody>${payments.map((payment) => `
      <tr>
        <td>${escapeHtml(payment.studentName)} <span class="muted">(${escapeHtml(payment.studentId)})</span></td>
        <td>${escapeHtml(payment.classNumber)}</td>
        <td>${escapeHtml(payment.paidOn)}</td>
        <td>${escapeHtml(payment.feeTypes)}</td>
        <td>${escapeHtml(payment.feeMonth
          ? (payment.feeMonthEnd && payment.feeMonthEnd !== payment.feeMonth
            ? `${payment.feeMonth} – ${payment.feeMonthEnd}`
            : payment.feeMonth)
          : "—")}</td>
        <td>${escapeHtml(payment.paymentMethod)}</td>
        <td>${escapeHtml(formatSalary(payment.amount))}</td>
        <td>${escapeHtml(payment.receiptNumber)}</td>
        <td>${payment.phone
          ? `<button class="edit-button" type="button" data-whatsapp-payment="${payment.id}">Send receipt</button>`
          : '<span class="muted">Phone missing</span>'}</td>
      </tr>`).join("")}</tbody>
  </table>`;
}

function renderFeeStudentSuggestions(searchText = "") {
  const suggestions = document.querySelector("#fee-student-suggestions");
  const query = searchText.trim().toLowerCase();
  const matches = query
    ? currentFinanceStudents.filter((student) =>
        `${student.fullName} ${student.studentId} ${student.classNumber}`.toLowerCase().includes(query)
      ).slice(0, 10)
    : [];
  suggestions.innerHTML = matches.length ? matches.map((student) => `
    <button class="fee-student-suggestion" type="button" role="option" data-fee-student-user-id="${student.id}">
      <strong>${escapeHtml(student.fullName)}</strong>
      <span>Class ${escapeHtml(student.classNumber)} · ${escapeHtml(student.studentId)}</span>
    </button>`).join("") : query
      ? '<span class="fee-student-empty">No student found with this name or ID.</span>'
      : "";
  suggestions.classList.toggle("hidden", !query);
}

async function loadFeeCollection() {
  const [{ students }, { payments, totals }] = await Promise.all([
    request("/api/finance/students"),
    request("/api/fee-payments")
  ]);
  currentFinanceStudents = students;
  const studentSearch = document.querySelector("#fee-student-search");
  if (studentSearch.value.trim()) renderFeeStudentSuggestions(studentSearch.value);
  document.querySelector("#fee-total-collected").textContent = formatSalary(totals.totalCollected);
  document.querySelector("#fee-month-collected").textContent = formatSalary(totals.monthCollected);
  document.querySelector("#fee-today-collected").textContent = formatSalary(totals.todayCollected);
  document.querySelector("#fee-payment-table").innerHTML = renderFeePaymentTable(payments);
}

function renderDailyExpenses(expenses) {
  if (!expenses.length) return '<div class="table-empty">No expense records found yet.</div>';
  return `<table>
    <thead><tr><th>Date</th><th>Category</th><th>Details</th><th>Amount</th><th>Payment method</th><th>Recorded by</th></tr></thead>
    <tbody>${expenses.map((expense) => `
      <tr>
        <td>${escapeHtml(expense.expenseDateEnd && expense.expenseDateEnd !== expense.expenseDate
          ? `${expense.expenseDate} – ${expense.expenseDateEnd}`
          : expense.expenseDate)}</td>
        <td>${escapeHtml(expense.category)}</td>
        <td>${escapeHtml(expense.description)}</td>
        <td>${escapeHtml(formatSalary(expense.amount))}</td>
        <td>${escapeHtml(expense.paymentMethod)}</td>
        <td>${escapeHtml(expense.recordedBy)}</td>
      </tr>`).join("")}</tbody>
  </table>`;
}

async function loadDailyExpenses() {
  const query = new URLSearchParams();
  const fromDate = document.querySelector("#expense-from-date").value;
  const toDate = document.querySelector("#expense-to-date").value;
  if (fromDate) query.set("from", fromDate);
  if (toDate) query.set("to", toDate);
  const suffix = query.size ? `?${query.toString()}` : "";
  const { expenses, totals } = await request(`/api/daily-expenses${suffix}`);
  document.querySelector("#expense-today-total").textContent = formatSalary(totals.todayTotal);
  document.querySelector("#expense-month-total").textContent = formatSalary(totals.monthTotal);
  document.querySelector("#daily-expense-table").innerHTML = renderDailyExpenses(expenses);
}

function renderTeacherTable(teachers) {
  if (!teachers.length) {
    return '<div class="table-empty">No teachers have been added yet.</div>';
  }

  return `
    <table>
      <thead><tr><th>School ID</th><th>Name</th><th>Subject</th><th>Class teacher</th><th>Phone</th><th>Salary</th><th></th></tr></thead>
      <tbody>${teachers.map((teacher) => `
        <tr>
          <td>${escapeHtml(teacher.username)}</td>
          <td>${escapeHtml(teacher.fullName)}</td>
          <td>${escapeHtml(teacher.subject || "—")}</td>
          <td>${escapeHtml(teacher.classTeacher || "—")}</td>
          <td>${escapeHtml(teacher.phone || "—")}</td>
          <td>${escapeHtml(formatSalary(teacher.salary))}</td>
          <td class="table-actions">
            <button class="edit-button" type="button" data-edit-teacher="${teacher.id}">Edit</button>
            <button class="delete-button" type="button" data-delete-teacher="${teacher.id}">Delete</button>
          </td>
        </tr>`).join("")}</tbody>
    </table>`;
}

async function loadTeachers() {
  const { teachers } = await request("/api/teachers");
  currentTeachers = teachers;
  document.querySelector("#teacher-table").innerHTML = renderTeacherTable(teachers);

  const select = document.querySelector("#report-teacher");
  const selectedTeacher = select.value || "all";
  select.innerHTML = '<option value="all">All teachers</option>' +
    teachers.map((teacher) =>
      `<option value="${teacher.id}">${escapeHtml(teacher.fullName)} (${escapeHtml(teacher.username)})</option>`
    ).join("");
  select.value = teachers.some((teacher) => String(teacher.id) === selectedTeacher)
    ? selectedTeacher
    : "all";
}

function renderManagementStudents() {
  const classFilter = document.querySelector("#management-student-class-filter").value;
  const nameFilter = document.querySelector("#management-student-name-filter").value.trim().toLocaleLowerCase();
  const students = currentManagementStudents.filter((student) =>
    (classFilter === "all" || String(student.classNumber) === classFilter) &&
    (!nameFilter || student.name.toLocaleLowerCase().includes(nameFilter))
  );
  const list = document.querySelector("#management-student-list");
  list.innerHTML = students.length
    ? `<table><thead><tr><th>Student ID</th><th>Name</th><th>Class</th><th>Roll number</th><th>Mobile</th><th>Area</th><th>Admission fee</th><th>Transport fee</th><th>Tuition fee</th><th>Exam fee</th><th>Password</th><th>Status</th><th>Actions</th></tr></thead><tbody>${students.map((student) => `<tr><td>${escapeHtml(student.studentId)}</td><td>${escapeHtml(student.name)}</td><td>${escapeHtml(formatClassName(student.classNumber))}</td><td>${escapeHtml(student.rollNumber)}</td><td>${escapeHtml(student.mobile)}</td><td>${escapeHtml(student.area || "—")}</td><td>${escapeHtml(formatSalary(student.admissionFee))}</td><td>${escapeHtml(formatSalary(student.transportFee))}</td><td>${escapeHtml(formatSalary(student.tuitionFee))}</td><td>${escapeHtml(formatSalary(student.examFee))}</td><td>${student.passwordAvailable ? `<button class="edit-button" type="button" data-show-management-student-password="${student.id}">View</button> <span hidden data-management-student-password></span>` : "Reset required"}</td><td>${student.isActive ? "Active" : "Inactive"}</td><td><button class="edit-button" type="button" data-edit-management-student="${student.id}">Edit</button></td></tr>`).join("")}</tbody></table>`
    : '<div class="table-empty">No students match these filters.</div>';
}

async function loadManagementStudents() {
  const { students } = await request("/api/management/students");
  currentManagementStudents = students;
  renderManagementStudents();
}

function formatDriverLocationStatus(driver) {
  if (driver.isSharing) return '<span class="status-pill present">Sharing live</span>';
  if (driver.latitude !== null && driver.latitude !== undefined) return '<span class="status-pill pending">Offline</span>';
  return '<span class="status-pill">Not shared</span>';
}

function formatDriverLocationTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatDriverRouteBadge(driver) {
  if (!driver.assignedRouteName) return '<span class="muted">No route</span>';
  if (driver.routeStatus === "on_route") {
    return `<span class="status-pill present">On Route (${driver.deviationMeters ?? 0} m)</span>`;
  }
  if (driver.routeStatus === "off_route") {
    return `<span class="status-pill">OFF ROUTE (${driver.deviationMeters ?? 0} m)</span>`;
  }
  return `<span class="status-pill pending">${escapeHtml(driver.assignedRouteName)}</span>`;
}

function formatDriverWarningsCell(driver) {
  const total = Number(driver.warningCount || 0);
  const unread = Number(driver.unacknowledgedWarnings || 0);
  if (!total) return '<span class="muted">0</span>';
  const label = unread ? `${total} (${unread} new)` : String(total);
  return `<button class="delete-button" style="font-weight:700;" type="button" data-warnings-driver="${driver.id}">${escapeHtml(label)}</button>`;
}

function renderDriverTable(drivers) {
  if (!drivers.length) {
    return '<div class="table-empty">No driver accounts found yet.</div>';
  }
  return `
    <table>
      <thead><tr><th>Driver ID</th><th>Driver name</th><th>Mobile</th><th>Assigned Route</th><th>Route Status</th><th>Warnings</th><th>Live</th><th>Updated</th><th></th></tr></thead>
      <tbody>${drivers.map((driver) => {
        const hasCoords = driver.latitude !== null && driver.latitude !== undefined &&
          driver.longitude !== null && driver.longitude !== undefined;
        return `
        <tr>
          <td>${escapeHtml(driver.driverId)}</td>
          <td>${escapeHtml(driver.fullName)}</td>
          <td>${escapeHtml(driver.phone)}</td>
          <td>${escapeHtml(driver.assignedRouteName || "—")}</td>
          <td>${formatDriverRouteBadge(driver)}</td>
          <td>${formatDriverWarningsCell(driver)}</td>
          <td>${formatDriverLocationStatus(driver)}</td>
          <td>${escapeHtml(formatDriverLocationTime(driver.locationUpdatedAt))}</td>
          <td class="table-actions">
            <button class="edit-button" type="button" data-route-driver="${driver.id}">Set route</button>
            ${hasCoords ? `<button class="edit-button" type="button" data-track-driver="${driver.id}">Track</button>` : ""}
            <button class="edit-button" type="button" data-edit-driver="${driver.id}">Edit</button>
            <button class="delete-button" type="button" data-deactivate-driver="${driver.id}">Delete</button>
          </td>
        </tr>`;
      }).join("")}</tbody>
    </table>`;
}

async function loadDrivers() {
  const { drivers } = await request("/api/drivers");
  currentDrivers = drivers;
  document.querySelector("#driver-list").innerHTML = renderDriverTable(drivers);
  if (trackingDriverId) {
    const tracked = drivers.find((item) => item.id === trackingDriverId);
    if (tracked) updateDriverMapModal(tracked);
  }
}

function formatRewardStatus(status) {
  return {
    pending: "Pending",
    approved: "Approved",
    paid: "Paid",
    rejected: "Rejected"
  }[status] || "Pending";
}

function rewardStatusClass(status) {
  if (status === "approved" || status === "paid") return "present";
  if (status === "pending") return "pending";
  return "";
}

function renderAdminReferrals(referrals) {
  if (!referrals.length) {
    return '<div class="table-empty">No teacher referrals have been submitted yet.</div>';
  }
  return `
    <table>
      <thead><tr><th>Teacher</th><th>Referred person</th><th>Mobile</th><th>Class</th><th>Details</th><th>Status</th><th>Reward</th><th>Date</th><th></th></tr></thead>
      <tbody>${referrals.map((item) => `
        <tr>
          <td>${escapeHtml(item.teacherName)} (${escapeHtml(item.teacherId)})</td>
          <td>${escapeHtml(item.name)}</td>
          <td>${escapeHtml(item.mobileNumber)}</td>
          <td>${escapeHtml(item.position)}</td>
          <td>${escapeHtml(item.notes || "—")}</td>
          <td><span class="status-pill ${rewardStatusClass(item.rewardStatus)}">${escapeHtml(formatRewardStatus(item.rewardStatus))}</span></td>
          <td>${item.rewardAmount > 0 ? escapeHtml(formatSalary(item.rewardAmount)) : "—"}</td>
          <td>${escapeHtml(String(item.createdAt).slice(0, 10))}</td>
          <td><button class="edit-button" type="button" data-reward-referral="${item.id}">Set reward</button></td>
        </tr>`).join("")}</tbody>
    </table>`;
}

async function loadAdminReferrals() {
  const { referrals, summary } = await request("/api/referrals");
  currentAdminReferrals = referrals;
  document.querySelector("#admin-referral-total").textContent = summary?.total ?? referrals.length;
  document.querySelector("#admin-referral-pending").textContent = summary?.pending ?? 0;
  document.querySelector("#admin-referral-reward-total").textContent = formatSalary(summary?.totalRewardAmount ?? 0);
  document.querySelector("#admin-referral-list").innerHTML = renderAdminReferrals(referrals);
}

function resignationStatusClass(status) {
  if (status === "approved") return "present";
  if (status?.startsWith("pending_")) return "pending";
  return "";
}

function renderAdminResignations(resignations) {
  if (!resignations.length) {
    return '<div class="table-empty">No teacher resignation requests have been submitted yet.</div>';
  }
  return `
    <table>
      <thead><tr><th>Teacher</th><th>Notice date</th><th>Last working date</th><th>Notice days</th><th>Reason</th><th>Status</th><th>MD</th><th>Principal</th><th></th></tr></thead>
      <tbody>${resignations.map((item) => `
        <tr>
          <td>${escapeHtml(item.teacherName)} (${escapeHtml(item.teacherId)})</td>
          <td>${escapeHtml(item.noticeDate)}</td>
          <td>${escapeHtml(item.lastWorkingDate)}</td>
          <td>${item.noticePeriodDays}</td>
          <td>${escapeHtml(item.reason)}</td>
          <td><span class="status-pill ${resignationStatusClass(item.status)}">${escapeHtml(formatRequestStatus(item.status))}</span></td>
          <td>${escapeHtml(formatApprovalStep(item.mdStatus))}</td>
          <td>${escapeHtml(formatApprovalStep(item.principalStatus))}</td>
          <td><button class="edit-button" type="button" data-review-resignation="${item.id}">Review</button></td>
        </tr>`).join("")}</tbody>
    </table>`;
}

function leaveStatusClass(status) {
  if (status === "approved") return "present";
  if (status?.startsWith("pending_")) return "pending";
  return "";
}

function renderAdminLeaveApplications(requests, canReview) {
  if (!requests.length) {
    return '<div class="table-empty">No leave applications are waiting at this approval stage.</div>';
  }
  return `<table>
    <thead><tr><th>Teacher</th><th>From</th><th>To</th><th>Reason</th><th>Status</th><th>MD</th><th>Principal</th><th>Director</th>${canReview ? "<th>Action</th>" : ""}</tr></thead>
    <tbody>${requests.map((item) => `<tr>
      <td>${escapeHtml(item.teacherName)} (${escapeHtml(item.teacherId)})</td>
      <td>${escapeHtml(formatDate(item.fromDate))}</td>
      <td>${escapeHtml(formatDate(item.toDate))}</td>
      <td>${escapeHtml(item.reason)}</td>
      <td><span class="status-pill ${leaveStatusClass(item.status)}">${escapeHtml(formatRequestStatus(item.status))}</span></td>
      <td>${escapeHtml(formatApprovalStep(item.mdStatus))}</td>
      <td>${escapeHtml(formatApprovalStep(item.principalStatus))}</td>
      <td>${escapeHtml(formatApprovalStep(item.directorStatus))}</td>
      ${canReview ? `<td class="table-actions"><button class="edit-button" type="button" data-leave-review="${item.id}" data-leave-decision="approve">Approve</button><button class="delete-button" type="button" data-leave-review="${item.id}" data-leave-decision="reject">Reject</button></td>` : ""}
    </tr>`).join("")}</tbody>
  </table>`;
}

async function loadAdminLeaveApplications() {
  const error = document.querySelector("#admin-leave-error");
  if (error) error.textContent = "";
  const { requests, stage, canReview, message } = await request("/api/leave-requests");
  currentAdminLeaveRequests = requests;
  document.querySelector("#leave-approval-stage").textContent = stage
    ? `Showing applications waiting for ${stage} approval.`
    : message;
  document.querySelector("#admin-leave-list").innerHTML = renderAdminLeaveApplications(requests, canReview);
}
async function loadAdminResignations() {
  const { resignations, summary } = await request("/api/resignations");
  currentAdminResignations = resignations;
  document.querySelector("#admin-resignation-total").textContent = summary?.total ?? resignations.length;
  document.querySelector("#admin-resignation-pending").textContent = summary?.pending ?? 0;
  document.querySelector("#admin-resignation-approved").textContent = summary?.approved ?? 0;
  document.querySelector("#admin-resignation-list").innerHTML = renderAdminResignations(resignations);
}

async function loadTeacherMentors() {
  const [{ mentors }, { teachers }] = await Promise.all([
    request("/api/mentors"),
    request("/api/teachers")
  ]);
  const teacherSelect = document.querySelector("#mentor-teacher-id");
  const selectedTeacherId = teacherSelect.value;
  teacherSelect.innerHTML = '<option value="">Select teacher</option>' +
    teachers.map((teacher) =>
      `<option value="${escapeHtml(teacher.username)}">${escapeHtml(teacher.username)} · ${escapeHtml(teacher.fullName)}</option>`
    ).join("");
  teacherSelect.value = teachers.some((teacher) => teacher.username === selectedTeacherId)
    ? selectedTeacherId
    : "";
  currentMentorAssignments = mentors;

  document.querySelector("#teacher-mentor-list").innerHTML = mentors.length
    ? `<table>
        <thead><tr><th>Class</th><th>Teacher ID</th><th>Teacher</th><th>Students</th></tr></thead>
        <tbody>${mentors.map((mentor) => `
          <tr>
            <td>${escapeHtml(formatClassName(mentor.classNumber))}</td>
            <td>${escapeHtml(mentor.teacherId)}</td>
            <td>${escapeHtml(mentor.teacherName)}</td>
            <td>${mentor.studentCount}</td>
          </tr>`).join("")}</tbody>
      </table>`
    : '<div class="table-empty">No teacher mentors have been assigned yet.</div>';
}

async function loadAssignedClassStudents(classNumber, requestNumber) {
  const { mentor, students, rollNumber } = await request(
    `/api/mentors/${encodeURIComponent(classNumber)}/students`
  );
  if (
    requestNumber !== mentorSelectionRequest ||
    document.querySelector("#mentor-class-number").value !== String(classNumber)
  ) return;

  document.querySelector("#assigned-class-title").textContent = `${formatClassName(classNumber)} students`;
  document.querySelector("#assigned-class-mentor").textContent =
    `Mentor: ${mentor.teacherName} (${mentor.teacherId})`;
  document.querySelector("#assigned-student-roll").value = rollNumber;
  document.querySelector("#assigned-student-list").innerHTML = students.length
    ? `<table>
        <thead><tr><th>Student name</th><th>Student ID</th><th>Roll number</th><th>Password</th></tr></thead>
        <tbody>${students.map((student) => `
          <tr>
            <td>${escapeHtml(student.firstName)}</td>
            <td>${escapeHtml(student.studentId)}</td>
            <td>${escapeHtml(student.rollNumber)}</td>
            <td>${student.passwordAvailable
              ? `<button class="edit-button" type="button" data-reveal-admin-password="${student.id}" data-class-number="${classNumber}">View</button> <span hidden data-revealed-password></span>`
              : '<span>Reset required</span>'}</td>
          </tr>`).join("")}</tbody>
      </table>`
    : '<div class="table-empty">No students are assigned to this class yet.</div>';
  document.querySelector("#assigned-class-students").classList.remove("hidden");
}

async function handleMentorSelection() {
  const teacherSelect = document.querySelector("#mentor-teacher-id");
  const classSelect = document.querySelector("#mentor-class-number");
  const assignmentError = document.querySelector("#mentor-assignment-error");
  const studentError = document.querySelector("#assigned-student-error");
  const panel = document.querySelector("#assigned-class-students");
  const teacherId = teacherSelect.value;
  const classNumber = classSelect.value;
  const requestNumber = ++mentorSelectionRequest;
  assignmentError.textContent = "";
  studentError.textContent = "";

  if (!teacherId || !classNumber) {
    panel.classList.add("hidden");
    return;
  }

  const currentAssignment = currentMentorAssignments.find(
    (mentor) => String(mentor.classNumber) === classNumber
  );
  if (currentAssignment && currentAssignment.teacherId !== teacherId) {
    const shouldReassign = window.confirm(
      `Class ${classNumber} is already assigned to ${currentAssignment.teacherName} (${currentAssignment.teacherId}). Reassign it to ${teacherId}?`
    );
    if (!shouldReassign) {
      teacherSelect.value = currentAssignment.teacherId;
      const restoredRequestNumber = ++mentorSelectionRequest;
      await loadAssignedClassStudents(classNumber, restoredRequestNumber).catch((error) => {
        assignmentError.textContent = error.message;
      });
      return;
    }
  }

  panel.classList.add("hidden");
  if (!currentAssignment || currentAssignment.teacherId !== teacherId) {
    teacherSelect.disabled = true;
    classSelect.disabled = true;
    try {
      const result = await request("/api/mentors", {
        method: "POST",
        body: JSON.stringify({ teacherId, classNumber })
      });
      if (requestNumber !== mentorSelectionRequest) return;
      await loadTeacherMentors();
      showToast(result.message);
    } catch (error) {
      assignmentError.textContent = error.message;
      return;
    } finally {
      teacherSelect.disabled = false;
      classSelect.disabled = false;
    }
  }

  try {
    await loadAssignedClassStudents(classNumber, requestNumber);
  } catch (error) {
    if (requestNumber === mentorSelectionRequest) assignmentError.textContent = error.message;
  }
}

async function addAssignedClassStudent(event) {
  event.preventDefault();
  const classNumber = document.querySelector("#mentor-class-number").value;
  const form = event.currentTarget;
  const formData = new FormData(form);
  const errorElement = document.querySelector("#assigned-student-error");
  errorElement.textContent = "";
  if (!classNumber) {
    errorElement.textContent = "Select a class first.";
    return;
  }

  const controls = Array.from(form.elements);
  controls.forEach((control) => { control.disabled = true; });
  try {
    const result = await request(`/api/mentors/${encodeURIComponent(classNumber)}/students`, {
      method: "POST",
      body: JSON.stringify({
        firstName: formData.get("firstName"),
        mobile: formData.get("mobile")
      })
    });
    form.reset();
    showToast(`${result.message} Student ID: ${result.studentId}`);
    await loadAssignedClassStudents(classNumber, mentorSelectionRequest);
  } catch (error) {
    errorElement.textContent = error.message;
  } finally {
    controls.forEach((control) => { control.disabled = false; });
  }
}

async function loadActiveAttendance() {
  const { sessions } = await request("/api/teacher-attendance/active");
  const container = document.querySelector("#active-attendance-table");
  container.innerHTML = sessions.length
    ? `<table><thead><tr><th>School ID</th><th>Teacher</th><th>Login time</th><th></th></tr></thead><tbody>${sessions.map((session) => `
        <tr>
          <td>${escapeHtml(session.teacherId)}</td>
          <td>${escapeHtml(session.teacherName)}</td>
          <td>${escapeHtml(formatTime(session.checkIn))}</td>
          <td><button class="delete-button" type="button" data-logout-attendance="${session.id}">Logout</button></td>
        </tr>`).join("")}</tbody></table>`
    : '<div class="table-empty">No teachers are currently logged in.</div>';
}

function setAttendanceTab(tabName) {
  setPage(tabName === "login" ? "teacher-attendance" : tabName);
}

async function loadMyAttendance() {
  const month = document.querySelector("#my-attendance-month").value;
  const { teacher, records } = await request(
    `/api/teacher-attendance/my?month=${encodeURIComponent(month)}`
  );
  const title = document.querySelector("#my-attendance-title");
  const description = document.querySelector("#my-attendance-description");
  const container = document.querySelector("#my-attendance-table");

  if (!teacher) {
    title.textContent = "My Attendance";
    description.textContent = "Sign in from Teacher Login to view your attendance record.";
    container.innerHTML =
      '<div class="table-empty">Sign in from Teacher Login to view attendance here.</div>';
    return;
  }

  title.textContent = `${teacher.fullName} - My Attendance`;
  description.textContent = `School ID: ${teacher.username}`;
  container.innerHTML = records.length
    ? `<table><thead><tr><th>Teacher</th><th>Teacher ID</th><th>Date</th><th>Day</th><th>Login time</th><th>Logout time</th><th>Total hours</th><th>Status</th></tr></thead><tbody>${records.map((record) => `
        <tr>
          <td>${escapeHtml(teacher.fullName)}</td>
          <td>${escapeHtml(teacher.username)}</td>
          <td>${escapeHtml(formatDate(record.date))}</td>
          <td>${escapeHtml(record.day)}</td>
          <td>${escapeHtml(formatTime(record.loginTime))}</td>
          <td>${escapeHtml(formatTime(record.logoutTime))}</td>
          <td>${escapeHtml(formatDuration(record.loginTime, record.logoutTime))}</td>
          <td><span class="status-pill ${record.status === "Present" ? "present" : ""}">${escapeHtml(record.status)}</span></td>
        </tr>`).join("")}</tbody></table>`
    : '<div class="table-empty">No attendance records found for this month.</div>';
}

function formatRequestStatus(status) {
  const labels = {
    pending_md: "Pending Managing Director",
    pending_principal: "Pending Principal",
    pending_director: "Pending Director",
    approved: "Approved",
    rejected: "Rejected"
  };
  return labels[status] || status || "Pending";
}

function formatApprovalStep(status) {
  if (status === "approved") return "Approved";
  if (status === "rejected") return "Rejected";
  return "Pending";
}

function renderLeaveRequests(requests) {
  return requests.length
    ? `<table><thead><tr><th>From</th><th>To</th><th>Reason</th><th>Status</th><th>MD</th><th>Principal</th><th>Director</th></tr></thead><tbody>${requests.map((requestItem) => `
        <tr>
          <td>${escapeHtml(formatDate(requestItem.fromDate))}</td>
          <td>${escapeHtml(formatDate(requestItem.toDate))}</td>
          <td>${escapeHtml(requestItem.reason)}</td>
          <td>${escapeHtml(formatRequestStatus(requestItem.status))}</td>
          <td>${escapeHtml(formatApprovalStep(requestItem.mdStatus))}</td>
          <td>${escapeHtml(formatApprovalStep(requestItem.principalStatus))}</td>
          <td>${escapeHtml(formatApprovalStep(requestItem.directorStatus))}</td>
        </tr>`).join("")}</tbody></table>`
    : '<div class="table-empty">No leave requests found yet.</div>';
}

function renderReferrals(referrals) {
  return referrals.length
    ? `<table><thead><tr><th>Name</th><th>Mobile</th><th>Class</th><th>Details</th><th>Date</th></tr></thead><tbody>${referrals.map((referral) => `
        <tr>
          <td>${escapeHtml(referral.name)}</td>
          <td>${escapeHtml(referral.mobileNumber)}</td>
          <td>${escapeHtml(referral.position)}</td>
          <td>${escapeHtml(referral.notes || "—")}</td>
          <td>${escapeHtml(formatDate(referral.createdAt.slice(0, 10)))}</td>
        </tr>`).join("")}</tbody></table>`
    : '<div class="table-empty">No referrals submitted yet.</div>';
}

function renderResignations(resignations) {
  return resignations.length
    ? `<table><thead><tr><th>Notice date</th><th>Last working date</th><th>Notice days</th><th>Reason</th><th>Status</th><th>MD</th><th>Principal</th></tr></thead><tbody>${resignations.map((requestItem) => `
        <tr>
          <td>${escapeHtml(formatDate(requestItem.noticeDate))}</td>
          <td>${escapeHtml(formatDate(requestItem.lastWorkingDate))}</td>
          <td>${requestItem.noticePeriodDays}</td>
          <td>${escapeHtml(requestItem.reason)}</td>
          <td>${escapeHtml(formatRequestStatus(requestItem.status))}</td>
          <td>${escapeHtml(formatApprovalStep(requestItem.mdStatus))}</td>
          <td>${escapeHtml(formatApprovalStep(requestItem.principalStatus))}</td>
          <td>${escapeHtml(formatApprovalStep(requestItem.directorStatus))}</td>
        </tr>`).join("")}</tbody></table>`
    : '<div class="table-empty">No resignation requests found yet.</div>';
}

function setTeacherPageContext(formSelector, contextSelector, teacher, prompt) {
  document.querySelector(contextSelector).textContent = teacher
    ? `${teacher.fullName} · Teacher ID: ${teacher.username}`
    : prompt;

  if (formSelector) {
    const form = document.querySelector(formSelector);
    form.querySelector("[data-teacher-id]").value = teacher?.username || "";
    form.querySelector('button[type="submit"]').disabled = !teacher;
  }
}

async function loadMyLeaveBalance() {
  const { teacher, requests, summary } =
    await request("/api/teacher-portal/leave-requests");
  setTeacherPageContext(
    null,
    "#leave-balance-context",
    teacher,
    "Please sign in from Teacher Login first."
  );
  document.querySelector("#leave-approved-count").textContent = summary.approved;
  document.querySelector("#leave-pending-count").textContent = summary.pending;
  document.querySelector("#leave-rejected-count").textContent = summary.rejected;
  document.querySelector("#leave-balance-history").innerHTML = renderLeaveRequests(requests);
}

async function loadLeaveRequestsPage() {
  const { teacher, requests } =
    await request("/api/teacher-portal/leave-requests");
  setTeacherPageContext(
    "#leave-request-form",
    "#leave-request-context",
    teacher,
    "Please sign in from Teacher Login first."
  );
  document.querySelector("#leave-request-list").innerHTML = renderLeaveRequests(requests);
}

async function loadReferralsPage() {
  const { teacher, referrals } = await request("/api/teacher-portal/referrals");
  setTeacherPageContext(
    "#referral-form",
    "#referral-context",
    teacher,
    "Please sign in from Teacher Login first."
  );
  document.querySelector("#referral-list").innerHTML = renderReferrals(referrals);
}

function addDaysToDate(dateValue, numberOfDays) {
  const date = new Date(`${dateValue}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + numberOfDays);
  return date.toISOString().slice(0, 10);
}

async function loadResignationsPage() {
  const [{ teacher, today }, { resignations }] = await Promise.all([
    request("/api/teacher-portal/profile"),
    request("/api/teacher-portal/resignations")
  ]);
  setTeacherPageContext(
    "#resignation-form",
    "#resignation-context",
    teacher,
    "Please sign in from Teacher Login first. A 30-day notice period is required."
  );
  const noticeDate = document.querySelector("#resignation-notice-date");
  const lastWorkingDate = document.querySelector("#resignation-last-date");
  const minimumLastDate = addDaysToDate(today, 30);
  noticeDate.value = today;
  lastWorkingDate.min = minimumLastDate;
  if (!lastWorkingDate.value || lastWorkingDate.value < minimumLastDate) {
    lastWorkingDate.value = minimumLastDate;
  }
  document.querySelector("#resignation-list").innerHTML = renderResignations(resignations);
}

function renderReport(report) {
  document.querySelector("#report-present").textContent = report.totals.present;
  document.querySelector("#report-absent").textContent = report.totals.absent;
  document.querySelector("#report-average").textContent = `${report.totals.average}%`;
  document.querySelector("#teacher-summary-title").textContent =
    `${report.month} – Teacher wise summary (Sundays are not counted as absent)`;

  const summary = report.teacherSummary;
  document.querySelector("#teacher-summary-table").innerHTML = summary.length
    ? `<table>
        <thead><tr><th>Teacher</th><th>Teacher ID</th><th>Present</th><th>Absent</th><th>Average</th></tr></thead>
        <tbody>${summary.map((teacher) => `
          <tr>
            <td>${escapeHtml(teacher.name)}</td>
            <td>${escapeHtml(teacher.teacherId)}</td>
            <td>${teacher.present}</td>
            <td>${teacher.absent}</td>
            <td>${teacher.average}%</td>
          </tr>`).join("")}</tbody>
      </table>`
    : '<div class="table-empty">No teachers found for this month.</div>';

  document.querySelector("#daily-report-table").innerHTML = report.dailyReport.length
    ? `<table>
        <thead><tr><th>Date</th><th>Day</th><th>Teacher name</th><th>Teacher ID</th><th>Login time</th><th>Logout time</th><th>Status</th></tr></thead>
        <tbody>${report.dailyReport.map((record) => `
          <tr>
            <td>${escapeHtml(formatDate(record.date))}</td>
            <td>${escapeHtml(record.day)}</td>
            <td>${escapeHtml(record.teacherName)}</td>
            <td>${escapeHtml(record.teacherId)}</td>
            <td>${escapeHtml(formatTime(record.loginTime))}</td>
            <td>${escapeHtml(formatTime(record.logoutTime))}</td>
            <td><span class="status-pill ${record.status === "Present" ? "present" : ""}">${escapeHtml(record.status)}</span></td>
          </tr>`).join("")}</tbody>
      </table>`
    : '<div class="table-empty">No attendance data found for this month.</div>';
}

async function loadReport() {
  const month = document.querySelector("#report-month").value;
  const teacherId = document.querySelector("#report-teacher").value || "all";
  const query = new URLSearchParams({ month, teacherId });
  const report = await request(`/api/attendance/report?${query}`);
  renderReport(report);
}

function closeModal(modal) {
  modal.classList.add("hidden");
}

function profilePictureStorageKey(user) {
  return `glorious-profile-picture:${user.username}`;
}

function renderProfilePicture(imageSource) {
  const images = [
    document.querySelector("#profile-picture"),
    document.querySelector("#profile-modal-picture")
  ];
  const placeholders = [
    document.querySelector("#profile-picture-placeholder"),
    document.querySelector("#profile-modal-picture-placeholder")
  ];
  const validImage = typeof imageSource === "string" && imageSource.startsWith("data:image/");

  if (validImage) {
    images.forEach((image) => {
      image.src = imageSource;
      image.classList.remove("hidden");
    });
    placeholders.forEach((placeholder) => placeholder.classList.add("hidden"));
  } else {
    images.forEach((image) => {
      image.removeAttribute("src");
      image.classList.add("hidden");
    });
    placeholders.forEach((placeholder) => placeholder.classList.remove("hidden"));
  }
}

function dashboardPathForRole(role) {
  return {
    admin: "/admin/dashboard",
    managing_director: "/admin/dashboard",
    principal: "/admin/dashboard",
    director: "/admin/dashboard",
    founder: "/founder/dashboard",
    teacher: "/teacher/dashboard",
    student: "/student/dashboard",
    driver: "/driver/dashboard"
  }[role] || "/";
}

function showApp(user) {
  if (!user || (!schoolManagementRoles.has(user.role) && user.role !== "founder")) {
    window.location.replace(dashboardPathForRole(user?.role));
    return;
  }
  currentUser = user;
  const isFounder = user.role === "founder";
  if (contactView) contactView.classList.add("hidden");
  appView.classList.remove("hidden");
  document.querySelectorAll(".admin-only").forEach((element) => element.classList.toggle("hidden", isFounder));
  document.querySelectorAll(".founder-only").forEach((element) => element.classList.toggle("hidden", !isFounder));
  document.querySelector("#admin-name").textContent = user.fullName;
  const mobileAdminName = document.querySelector("#mobile-admin-name");
  if (mobileAdminName) mobileAdminName.textContent = user.fullName;
  const welcomeElement = document.querySelector("#app-welcome");
  if (welcomeElement) {
    const displayName = String(user.fullName || "").trim() || (isFounder ? "School Founder" : "School Administrator");
    const displayId = String(user.username || "").trim();
    const managementRoleLabels = {
      admin: "Admin",
      managing_director: "Managing Director",
      principal: "Principal",
      director: "Director"
    };
    const roleLabel = !isFounder ? managementRoleLabels[user.role] : "";
    welcomeElement.innerHTML = displayId
      ? `Welcome${roleLabel ? ` <span class="sidebar-welcome-role">${escapeHtml(roleLabel)}</span>` : ""} <strong class="sidebar-welcome-name">${escapeHtml(displayName)}</strong> <span class="sidebar-welcome-id">[${escapeHtml(displayId)}]</span>`
      : `Welcome${roleLabel ? ` <span class="sidebar-welcome-role">${escapeHtml(roleLabel)}</span>` : ""} <strong class="sidebar-welcome-name">${escapeHtml(displayName)}</strong>`;
    welcomeElement.classList.remove("hidden");
  }
  renderAppProfile(user);
  document.querySelector("#admin-mobile").value = user.phone || "";
  document.querySelector("#expense-recorded-by").value = user.fullName;
  document.querySelectorAll("[data-page]").forEach((button) => {
    button.disabled = false;
  });
  document.querySelectorAll("[data-attendance-tab]").forEach((button) => {
    button.disabled = false;
  });
  document.querySelectorAll("[data-mentor-tab]").forEach((button) => {
    button.disabled = false;
  });
  document.querySelector("#profile-menu-profile").classList.remove("hidden");
  try {
    renderProfilePicture(localStorage.getItem(profilePictureStorageKey(user)));
  } catch {
    renderProfilePicture(null);
    showToast("Profile photo storage is unavailable; using the default icon.");
  }
  document.querySelector("#founder-attendance-from").value = localDateInputValue();
  document.querySelector("#founder-attendance-to").value = localDateInputValue();
  setPage("profile");
}

function getRequestedRoleFromLocation() {
  const pathSegment = window.location.pathname.replace(/^\/+|\/+$/g, "").toLowerCase();
  if (["admin", "owner", "founder", "teacher", "student", "driver", "coaching"].includes(pathSegment)) {
    return pathSegment === "owner" ? "admin" : pathSegment;
  }
  const queryRole = new URLSearchParams(window.location.search).get("role");
  return ["admin", "owner", "founder", "teacher", "student", "driver", "coaching"].includes(queryRole) ? (queryRole === "owner" ? "admin" : queryRole) : "";
}

function selectLoginRole(role, { focusInput = false, updateHistory = false } = {}) {
  if (role === "coaching") {
    window.location.assign("/coaching");
    return;
  }
  const roleDetailsMap = {
    admin: { title: "Admin Login", label: "Admin ID", placeholder: "admin" },
    founder: { title: "Founder Login", label: "Founder ID", placeholder: "founder" },
    teacher: { title: "Teacher Login", label: "Teacher ID", placeholder: "For example, T001" },
    student: { title: "Student Login", label: "Student ID", placeholder: "For example, GSI12345" },
    driver: { title: "Driver Login", label: "Driver ID", placeholder: "For example, D001" }
  };
  const roleSelectPage = document.querySelector("#role-select-page");
  const roleInput = document.querySelector("#login-role");
  const fieldsContainer = document.querySelector("#login-fields");
  const panelTitle = document.querySelector("#login-panel-title");
  const selectedBadge = document.querySelector("#selected-role-badge");
  const label = document.querySelector("#login-id-label");
  const input = document.querySelector("#login-id");
  const roleDetails = roleDetailsMap[role];

  document.querySelectorAll("[data-login-role]").forEach((button) => {
    const active = button.dataset.loginRole === role;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
    const actionLabel = button.querySelector(".role-action");
    if (actionLabel) actionLabel.textContent = active ? "Selected" : "Select";
  });

  if (!roleDetails) {
    roleSelectPage?.classList.remove("hidden");
    roleInput.value = "";
    input.value = "";
    selectedBadge.innerHTML = "";
    fieldsContainer.classList.add("hidden");
    if (updateHistory && window.location.pathname !== "/") {
      window.history.pushState({ role: "" }, "", "/");
    }
    return;
  }

  roleSelectPage?.classList.add("hidden");
  roleInput.value = role;
  panelTitle.textContent = roleDetails.title;
  const activeButtonLogo = document.querySelector(`[data-login-role="${role}"] .role-logo`);
  selectedBadge.innerHTML = activeButtonLogo ? activeButtonLogo.innerHTML : "";
  label.textContent = roleDetails.label;
  input.placeholder = roleDetails.placeholder;
  input.value = role === "admin" ? "admin" : role === "founder" ? "founder" : "";
  loginError.textContent = "";
  fieldsContainer.classList.remove("hidden");
  if (updateHistory) {
    window.history.pushState({ role }, "", `/${role}`);
  }

  if (focusInput) {
    if (role === "admin" || role === "founder") {
      document.querySelector("#login-password").focus();
    } else {
      input.focus();
    }
  }
}

if (loginForm) {
  document.querySelectorAll("[data-login-role]").forEach((button) => {
    button.addEventListener("click", () => {
      selectLoginRole(button.dataset.loginRole, { focusInput: true, updateHistory: true });
    });
  });

  window.addEventListener("popstate", () => {
    selectLoginRole(getRequestedRoleFromLocation(), { updateHistory: false });
  });

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (loginError) loginError.textContent = "";
    const formData = new FormData(loginForm);
    const role = formData.get("role");
    if (!["admin", "founder", "teacher", "student", "driver", "coaching"].includes(role)) {
      if (loginError) loginError.textContent = "Please select your role.";
      return;
    }

    try {
      const { user } = await request("/api/login", {
        method: "POST",
        body: JSON.stringify({
          role,
          username: formData.get("username"),
          password: formData.get("password"),
          securityCode: formData.get("securityCode"),
          challengeId: formData.get("challengeId")
        })
      });
      loginForm.reset();
      window.location.assign(role === "coaching" ? "/coaching/dashboard" : dashboardPathForRole(user.role));
    } catch (error) {
      if (loginError) loginError.textContent = error.message;
      const answerInput = document.querySelector("#security-code-answer");
      if (answerInput) answerInput.value = "";
      await loadSecurityCode();
    }
  });
}

document.querySelector("#refresh-security-code")?.addEventListener("click", () => {
  if (loginError) loginError.textContent = "";
  const answerInput = document.querySelector("#security-code-answer");
  if (answerInput) answerInput.value = "";
  loadSecurityCode();
});

document.querySelectorAll("[data-page]").forEach((button) => {
  button.addEventListener("click", () => setPage(button.dataset.page));
});

document.querySelectorAll("[data-nav-parent]").forEach((button) => {
  button.addEventListener("click", () => {
    const submenu = document.querySelector(`#${button.getAttribute("aria-controls")}`);
    const isOpen = button.getAttribute("aria-expanded") === "true";
    submenu.classList.toggle("hidden", isOpen);
    button.setAttribute("aria-expanded", String(!isOpen));
  });
});

document.querySelectorAll("[data-open-modal]").forEach((button) => {
  button.addEventListener("click", () => {
    if (button.dataset.openModal === "student") {
      document.querySelector("#management-add-student-button").click();
    } else if (button.dataset.openModal === "teacher") {
      document.querySelector("#add-teacher-button").click();
    }
  });
});

document.querySelector("#management-add-student-button").addEventListener("click", () => {
  document.querySelector("#management-student-form").reset();
  document.querySelector("#management-student-form-error").textContent = "";
  document.querySelector("#management-student-form-card").classList.remove("hidden");
  document.querySelector("#management-student-name").focus();
});

document.querySelector("#management-cancel-student-button").addEventListener("click", () => {
  document.querySelector("#management-student-form-card").classList.add("hidden");
});

document.querySelector("#management-student-form-card").addEventListener("click", (event) => {
  if (event.target === event.currentTarget) event.currentTarget.classList.add("hidden");
});

document.querySelector("#management-student-filter").addEventListener("input", renderManagementStudents);

document.querySelector("#management-student-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const errorElement = document.querySelector("#management-student-form-error");
  errorElement.textContent = "";
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const result = await request("/api/management/students", {
      method: "POST",
      body: JSON.stringify({
        name: data.get("name"),
        classNumber: data.get("classNumber"),
        mobile: data.get("mobile"),
        area: data.get("area"),
        admissionFee: Number(data.get("admissionFee")),
        transportFee: Number(data.get("transportFee")),
        tuitionFee: Number(data.get("tuitionFee")),
        examFee: Number(data.get("examFee"))
      })
    });
    document.querySelector("#management-student-form-card").classList.add("hidden");
    form.reset();
    showToast(`${result.message} Student ID: ${result.student.studentId}, Roll: ${result.student.rollNumber}`);
    await loadManagementStudents();
  } catch (error) {
    errorElement.textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#management-student-list").addEventListener("click", async (event) => {
  const viewButton = event.target.closest("[data-show-management-student-password]");
  if (viewButton) {
    const passwordValue = viewButton.parentElement.querySelector("[data-management-student-password]");
    if (viewButton.dataset.revealed === "true") {
      viewButton.dataset.revealed = "false";
      viewButton.textContent = "View";
      passwordValue.textContent = "";
      passwordValue.hidden = true;
      return;
    }
    viewButton.disabled = true;
    try {
      const { password } = await request(`/api/management/students/${encodeURIComponent(viewButton.dataset.showManagementStudentPassword)}/password`);
      passwordValue.textContent = password;
      passwordValue.hidden = false;
      viewButton.dataset.revealed = "true";
      viewButton.textContent = "Hide";
    } catch (error) {
      showToast(error.message);
    } finally {
      viewButton.disabled = false;
    }
    return;
  }
  const editButton = event.target.closest("[data-edit-management-student]");
  if (!editButton) return;
  const student = currentManagementStudents.find((item) => String(item.id) === editButton.dataset.editManagementStudent);
  if (!student) return;
  editingManagementStudentId = student.id;
  const form = document.querySelector("#management-edit-student-form");
  form.elements.name.value = student.name;
  form.elements.classNumber.value = String(student.classNumber);
  form.elements.rollNumber.value = student.rollNumber;
  form.elements.mobile.value = student.mobile;
  form.elements.password.value = "";
  document.querySelector("#management-edit-student-error").textContent = "";
  document.querySelector("#management-edit-student-modal").classList.remove("hidden");
  document.querySelector("#management-edit-student-name").focus();
});

document.querySelector("#management-edit-student-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editingManagementStudentId) return;
  const form = event.currentTarget;
  const data = new FormData(form);
  const errorElement = document.querySelector("#management-edit-student-error");
  const submitButton = form.querySelector('button[type="submit"]');
  errorElement.textContent = "";
  submitButton.disabled = true;
  try {
    const result = await request(`/api/management/students/${encodeURIComponent(editingManagementStudentId)}`, {
      method: "PUT",
      body: JSON.stringify({
        name: data.get("name"), classNumber: data.get("classNumber"),
        rollNumber: data.get("rollNumber"), mobile: data.get("mobile"), password: data.get("password")
      })
    });
    document.querySelector("#management-edit-student-modal").classList.add("hidden");
    editingManagementStudentId = null;
    showToast(result.message);
    await loadManagementStudents();
  } catch (error) {
    errorElement.textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#management-cancel-edit-student-button").addEventListener("click", () => {
  editingManagementStudentId = null;
  document.querySelector("#management-edit-student-modal").classList.add("hidden");
});

document.querySelector("#management-edit-student-modal").addEventListener("click", (event) => {
  if (event.target === event.currentTarget) {
    editingManagementStudentId = null;
    event.currentTarget.classList.add("hidden");
  }
});

document.querySelectorAll("[data-mentor-tab]").forEach((button) => {
  button.addEventListener("click", () => setPage(button.dataset.mentorTab));
});

document.querySelectorAll("[data-finance-tab]").forEach((button) => {
  button.addEventListener("click", () => setPage(button.dataset.financeTab));
});

document.querySelector("#founder-nav-button")?.addEventListener("click", (event) => {
  const subnav = document.querySelector("#founder-subnav");
  const isOpen = !subnav.classList.contains("hidden");
  subnav.classList.toggle("hidden", isOpen);
  event.currentTarget.setAttribute("aria-expanded", String(!isOpen));
});

async function logoutAdmin() {
  try {
    const isFounder = currentUser?.role === "founder";
    await request(isFounder ? "/api/founder/logout" : "/api/logout", { method: "POST" });
    currentUser = null;
    window.location.assign(isFounder ? "/founder" : "/admin");
  } catch (error) {
    showToast(error.message);
  }
}

const profileMenuToggle = document.querySelector("#profile-menu-toggle");
const profileMenu = document.querySelector("#admin-profile-menu");

function setProfileMenuOpen(isOpen) {
  profileMenu.classList.toggle("hidden", !isOpen);
  profileMenuToggle.setAttribute("aria-expanded", String(isOpen));
}

profileMenuToggle.addEventListener("click", () => {
  setProfileMenuOpen(profileMenuToggle.getAttribute("aria-expanded") !== "true");
});

document.querySelector("#profile-menu-profile").addEventListener("click", () => {
  setProfileMenuOpen(false);
  document.querySelector("#profile-modal").classList.remove("hidden");
});

document.querySelector("#open-profile-settings-button")?.addEventListener("click", () => {
  document.querySelector("#profile-modal").classList.remove("hidden");
});

document.querySelector("#logout-button").addEventListener("click", () => {
  setProfileMenuOpen(false);
  logoutAdmin();
});

document.querySelector("#close-profile-modal-button").addEventListener("click", () => {
  closeModal(document.querySelector("#profile-modal"));
});

document.querySelector("#profile-modal").addEventListener("click", (event) => {
  if (event.target === event.currentTarget) closeModal(event.currentTarget);
});

document.querySelector("#admin-mobile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const errorElement = document.querySelector("#admin-mobile-error");
  errorElement.textContent = "";
  try {
    const result = await request("/api/profile/mobile", {
      method: "PUT",
      body: JSON.stringify({
        mobile: formData.get("mobile"),
        password: formData.get("password")
      })
    });
    currentUser.phone = result.phone;
    renderAppProfile(currentUser);
    form.querySelector("#admin-mobile-password").value = "";
    showToast(result.message);
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

function openResignationReviewModal(resignation) {
  editingResignationReviewId = resignation.id;
  document.querySelector("#resignation-review-summary").textContent =
    `${resignation.teacherName} (${resignation.teacherId}) · Last working date: ${resignation.lastWorkingDate}`;
  document.querySelector("#resignation-review-status").value = resignation.status || "pending_md";
  document.querySelector("#resignation-review-error").textContent = "";
  document.querySelector("#resignation-review-modal").classList.remove("hidden");
}

document.querySelector("#cancel-resignation-review-button").addEventListener("click", () => {
  editingResignationReviewId = null;
  closeModal(document.querySelector("#resignation-review-modal"));
});

document.querySelector("#admin-resignation-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-review-resignation]");
  if (!button) return;
  const resignation = currentAdminResignations.find(
    (item) => String(item.id) === button.dataset.reviewResignation
  );
  if (resignation) openResignationReviewModal(resignation);
});

document.querySelector("#resignation-review-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editingResignationReviewId) return;
  const formData = new FormData(event.currentTarget);
  const errorElement = document.querySelector("#resignation-review-error");
  errorElement.textContent = "";
  try {
    const result = await request(`/api/resignations/${editingResignationReviewId}/review`, {
      method: "PUT",
      body: JSON.stringify({ status: formData.get("status") })
    });
    editingResignationReviewId = null;
    closeModal(document.querySelector("#resignation-review-modal"));
    showToast(result.message);
    await loadAdminResignations();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

document.addEventListener("click", (event) => {
  if (!event.target.closest(".profile-menu-container")) setProfileMenuOpen(false);
});

document.querySelector("#profile-picture-button").addEventListener("click", () => {
  document.querySelector("#profile-picture-input").click();
});

document.querySelector("#profile-picture-input").addEventListener("change", (event) => {
  const input = event.currentTarget;
  const file = input.files[0];
  if (!file) return;

  const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
  if (!allowedTypes.includes(file.type)) {
    showToast("Choose a JPG, PNG, or WebP profile photo.");
    input.value = "";
    return;
  }
  if (file.size > 1024 * 1024) {
    showToast("Profile photo must be 1 MB or smaller.");
    input.value = "";
    return;
  }

  const reader = new FileReader();
  reader.addEventListener("load", () => {
    if (typeof reader.result !== "string") {
      showToast("Could not read the selected profile photo.");
      input.value = "";
      return;
    }

    try {
      localStorage.setItem(profilePictureStorageKey(currentUser), reader.result);
      renderProfilePicture(reader.result);
      showToast("Profile photo saved in this browser.");
    } catch {
      showToast("Could not save the photo. Try a smaller image.");
    }
    input.value = "";
  });
  reader.addEventListener("error", () => {
    showToast("Could not read the selected profile photo.");
    input.value = "";
  });
  reader.readAsDataURL(file);
});

function openTeacherModal(teacher = null) {
  const form = document.querySelector("#teacher-form");
  const title = document.querySelector("#teacher-modal-title");
  const classSelect = document.querySelector("#teacher-class");
  form.reset();
  document.querySelector("#teacher-form-error").textContent = "";

  if (teacher) {
    editingTeacherId = teacher.id;
    title.textContent = "Edit teacher";
    document.querySelector("#teacher-name").value = teacher.fullName || "";
    document.querySelector("#teacher-id").value = teacher.username || "";
    document.querySelector("#teacher-subject").value = teacher.subject || "";
    if (teacher.classTeacher && ![...classSelect.options].some((opt) => opt.value === teacher.classTeacher)) {
      const customOption = document.createElement("option");
      customOption.value = teacher.classTeacher;
      customOption.textContent = teacher.classTeacher;
      classSelect.appendChild(customOption);
    }
    classSelect.value = teacher.classTeacher || "";
    document.querySelector("#teacher-phone").value = teacher.phone || "";
    document.querySelector("#teacher-salary").value = teacher.salary ?? "";
  } else {
    editingTeacherId = null;
    title.textContent = "Add teacher";
    document.querySelector("#teacher-id").value = "";
  }

  document.querySelector("#teacher-modal").classList.remove("hidden");
  document.querySelector("#teacher-name").focus();
}

function downloadTeacherOfferLetter(teacher) {
  const today = new Intl.DateTimeFormat("en-IN", { dateStyle: "long" }).format(new Date());
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Offer Letter - ${escapeHtml(teacher.fullName)}</title><style>
    body{margin:0;padding:40px;background:#f1f4f2;color:#18261f;font:16px/1.6 Arial,sans-serif}.letter{max-width:780px;margin:auto;padding:48px;background:#fff;border:1px solid #d7ded9}.brand{display:flex;align-items:center;gap:16px;padding-bottom:20px;border-bottom:3px solid #efb42e}.brand img{width:72px;height:72px;object-fit:contain}.brand h1{margin:0;color:#d99c0d}.brand p{margin:0}.date{text-align:right;margin:24px 0}.details{width:100%;border-collapse:collapse;margin:24px 0}.details th,.details td{text-align:left;padding:11px;border:1px solid #d7ded9}.details th{width:38%;background:#f4f7f5}.instructions{padding:18px 22px;background:#f4f7f5;border-left:4px solid #efb42e}.sign{margin-top:44px}.muted{color:#5a675f}@media print{body{padding:0;background:white}.letter{border:0;padding:28px;max-width:none}}
    </style></head><body><main class="letter"><header class="brand"><img src="${window.location.origin}/assets/ghsc-logo-transparent.png" alt="Glorious High-Tech School logo"><div><h1>Glorious</h1><p>High-Tech School</p></div></header><p class="date">Date: ${escapeHtml(today)}</p><h2>Offer of Employment</h2><p>Dear ${escapeHtml(teacher.fullName)},</p><p>Glorious High-Tech School is pleased to offer you a teaching position. Your appointment details are listed below.</p><table class="details"><tbody><tr><th>Teacher name</th><td>${escapeHtml(teacher.fullName)}</td></tr><tr><th>Teacher ID</th><td>${escapeHtml(teacher.username)}</td></tr><tr><th>Subject</th><td>${escapeHtml(teacher.subject)}</td></tr><tr><th>Teaching level</th><td>${escapeHtml(teacher.classTeacher)}</td></tr><tr><th>Monthly salary</th><td>${escapeHtml(formatSalary(teacher.salary))}</td></tr><tr><th>Mobile number</th><td>${escapeHtml(teacher.phone)}</td></tr><tr><th>Initial password</th><td>${escapeHtml(teacher.password)}</td></tr></tbody></table><section class="instructions"><h3>Joining instructions</h3><ul><li>Use the Teacher ID and initial password above to sign in to the school portal.</li><li>Keep your password private and change it after your first sign-in.</li><li>Please contact the school office to confirm your joining date, reporting time, and any remaining employment documents.</li><li>Follow the school’s academic, attendance, student-safety, and confidentiality policies.</li></ul></section><p>Please retain this letter for your records. We welcome you to Glorious High-Tech School.</p><div class="sign"><p>Sincerely,</p><p><strong>School Administration</strong><br>Glorious High-Tech School</p></div><p class="muted">This offer letter was generated electronically by the school management portal.</p></main></body></html>`;
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `Glorious-Offer-Letter-${String(teacher.username).replace(/[^A-Za-z0-9_-]/g, "_")}.html`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

document.querySelector("#add-teacher-button").addEventListener("click", () => {
  openTeacherModal();
});

document.querySelector("#cancel-teacher-button").addEventListener("click", () => {
  editingTeacherId = null;
  closeModal(document.querySelector("#teacher-modal"));
});

document.querySelector("#teacher-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const errorElement = document.querySelector("#teacher-form-error");
  errorElement.textContent = "";

  try {
    const isEditing = Boolean(editingTeacherId);
    const result = await request(isEditing ? `/api/teachers/${editingTeacherId}` : "/api/teachers", {
      method: isEditing ? "PUT" : "POST",
      body: JSON.stringify({
        fullName: formData.get("fullName"),
        username: formData.get("username"),
        subject: formData.get("subject"),
        classTeacher: formData.get("classTeacher"),
        phone: formData.get("phone"),
        salary: Number(formData.get("salary"))
      })
    });
    editingTeacherId = null;
    closeModal(document.querySelector("#teacher-modal"));
    showToast(isEditing ? "Teacher updated." : "Teacher saved.");
    if (!isEditing && result.teacher) downloadTeacherOfferLetter(result.teacher);
    await loadTeachers();
    await loadDashboard();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

function openResignationReviewModal(resignation) {
  editingResignationReviewId = resignation.id;
  document.querySelector("#resignation-review-summary").textContent =
    `${resignation.teacherName} (${resignation.teacherId}) · Last working date: ${resignation.lastWorkingDate}`;
  document.querySelector("#resignation-review-status").value = resignation.status || "pending_md";
  document.querySelector("#resignation-review-error").textContent = "";
  document.querySelector("#resignation-review-modal").classList.remove("hidden");
}

document.querySelector("#cancel-resignation-review-button").addEventListener("click", () => {
  editingResignationReviewId = null;
  closeModal(document.querySelector("#resignation-review-modal"));
});

document.querySelector("#admin-resignation-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-review-resignation]");
  if (!button) return;
  const resignation = currentAdminResignations.find(
    (item) => String(item.id) === button.dataset.reviewResignation
  );
  if (resignation) openResignationReviewModal(resignation);
});

document.querySelector("#resignation-review-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editingResignationReviewId) return;
  const formData = new FormData(event.currentTarget);
  const errorElement = document.querySelector("#resignation-review-error");
  errorElement.textContent = "";
  try {
    const result = await request(`/api/resignations/${editingResignationReviewId}/review`, {
      method: "PUT",
      body: JSON.stringify({ status: formData.get("status") })
    });
    editingResignationReviewId = null;
    closeModal(document.querySelector("#resignation-review-modal"));
    showToast(result.message);
    await loadAdminResignations();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

document.querySelector("#teacher-table").addEventListener("click", async (event) => {
  const editButton = event.target.closest("[data-edit-teacher]");
  if (editButton) {
    const teacher = currentTeachers.find((item) => String(item.id) === editButton.dataset.editTeacher);
    if (teacher) openTeacherModal(teacher);
    return;
  }

  const button = event.target.closest("[data-delete-teacher]");
  if (!button) return;
  const teacher = currentTeachers.find((item) => String(item.id) === button.dataset.deleteTeacher);
  if (!teacher || !window.confirm(`Remove ${teacher.fullName} from the teacher list?`)) return;

  try {
    await request(`/api/teachers/${button.dataset.deleteTeacher}`, { method: "DELETE" });
    showToast("Teacher removed from the list.");
    await loadTeachers();
    await loadDashboard();
  } catch (error) {
    showToast(error.message);
  }
});

function openDriverModal(driver = null) {
  const form = document.querySelector("#driver-form");
  const title = document.querySelector("#driver-modal-title");
  form.reset();
  document.querySelector("#driver-form-error").textContent = "";

  if (driver) {
    editingDriverId = driver.id;
    title.textContent = "Edit driver";
    document.querySelector("#driver-name").value = driver.fullName || "";
    document.querySelector("#driver-id").value = driver.driverId || "";
    document.querySelector("#driver-mobile").value = driver.phone || "";
  } else {
    editingDriverId = null;
    title.textContent = "New driver";
    document.querySelector("#driver-id").value = "";
  }

  document.querySelector("#driver-modal").classList.remove("hidden");
  document.querySelector("#driver-name").focus();
}

document.querySelector("#add-driver-button").addEventListener("click", () => {
  openDriverModal();
});

document.querySelector("#cancel-driver-button").addEventListener("click", () => {
  editingDriverId = null;
  closeModal(document.querySelector("#driver-modal"));
});

document.querySelector("#driver-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const errorElement = document.querySelector("#driver-form-error");
  errorElement.textContent = "";
  try {
    const isEditing = Boolean(editingDriverId);
    const result = await request(isEditing ? `/api/drivers/${editingDriverId}` : "/api/drivers", {
      method: isEditing ? "PUT" : "POST",
      body: JSON.stringify({
        fullName: formData.get("fullName"),
        driverId: formData.get("driverId"),
        mobile: formData.get("mobile")
      })
    });
    editingDriverId = null;
    closeModal(document.querySelector("#driver-modal"));
    showToast(!isEditing && result.driver
      ? `${result.message} ID: ${result.driver.driverId} · Password: ${result.driver.password}`
      : result.message);
    await loadDrivers();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

function openResignationReviewModal(resignation) {
  editingResignationReviewId = resignation.id;
  document.querySelector("#resignation-review-summary").textContent =
    `${resignation.teacherName} (${resignation.teacherId}) · Last working date: ${resignation.lastWorkingDate}`;
  document.querySelector("#resignation-review-status").value = resignation.status || "pending_md";
  document.querySelector("#resignation-review-error").textContent = "";
  document.querySelector("#resignation-review-modal").classList.remove("hidden");
}

document.querySelector("#cancel-resignation-review-button").addEventListener("click", () => {
  editingResignationReviewId = null;
  closeModal(document.querySelector("#resignation-review-modal"));
});

document.querySelector("#admin-resignation-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-review-resignation]");
  if (!button) return;
  const resignation = currentAdminResignations.find(
    (item) => String(item.id) === button.dataset.reviewResignation
  );
  if (resignation) openResignationReviewModal(resignation);
});

document.querySelector("#resignation-review-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editingResignationReviewId) return;
  const formData = new FormData(event.currentTarget);
  const errorElement = document.querySelector("#resignation-review-error");
  errorElement.textContent = "";
  try {
    const result = await request(`/api/resignations/${editingResignationReviewId}/review`, {
      method: "PUT",
      body: JSON.stringify({ status: formData.get("status") })
    });
    editingResignationReviewId = null;
    closeModal(document.querySelector("#resignation-review-modal"));
    showToast(result.message);
    await loadAdminResignations();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

function updateDriverMapModal(driver) {
  const lat = Number(driver.latitude);
  const lng = Number(driver.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const delta = 0.005;
  const bbox = `${lng - delta},${lat - delta},${lng + delta},${lat + delta}`;
  const osmUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${encodeURIComponent(`${lat},${lng}`)}`;
  const gmapsUrl = `https://www.google.com/maps?q=${encodeURIComponent(`${lat},${lng}`)}`;
  const statusLabel = driver.isSharing ? "Sharing live" : "Offline (last known)";
  const accuracyLabel = driver.accuracyMeters !== null && driver.accuracyMeters !== undefined
    ? ` · ±${Math.round(driver.accuracyMeters)} m`
    : "";
  document.querySelector("#driver-map-modal-title").textContent =
    `${driver.fullName} (${driver.driverId})`;
  document.querySelector("#driver-map-summary").textContent =
    `${statusLabel} · ${lat.toFixed(6)}, ${lng.toFixed(6)}${accuracyLabel} · Updated: ${formatDriverLocationTime(driver.locationUpdatedAt)}${driver.routeNote ? ` · Route: ${driver.routeNote}` : ""}`;
  document.querySelector("#driver-map-frame").src = osmUrl;
  document.querySelector("#driver-google-maps-link").href = gmapsUrl;
}

function openDriverMapModal(driver) {
  trackingDriverId = driver.id;
  updateDriverMapModal(driver);
  document.querySelector("#driver-map-modal").classList.remove("hidden");
}

document.querySelector("#refresh-driver-locations")?.addEventListener("click", () => {
  loadDrivers().catch((error) => showToast(error.message));
});

document.querySelector("#driver-map-refresh")?.addEventListener("click", () => {
  loadDrivers().catch((error) => showToast(error.message));
});

document.querySelector("#close-driver-map-button")?.addEventListener("click", () => {
  trackingDriverId = null;
  document.querySelector("#driver-map-frame").removeAttribute("src");
  closeModal(document.querySelector("#driver-map-modal"));
});

function openDriverRouteModal(driver) {
  routeDriverId = driver.id;
  document.querySelector("#driver-route-driver-label").textContent =
    `${driver.fullName} (${driver.driverId})`;
  document.querySelector("#driver-route-name").value = driver.assignedRouteName || "";
  document.querySelector("#driver-route-tolerance").value = driver.toleranceMeters ?? 150;
  document.querySelector("#driver-route-waypoints").value = (driver.assignedWaypoints || [])
    .map((pt) => `${pt.latitude}, ${pt.longitude}`)
    .join("\n");
  document.querySelector("#driver-route-error").textContent = "";
  document.querySelector("#clear-driver-route-button").classList.toggle("hidden", !driver.assignedRouteName);
  document.querySelector("#driver-route-modal").classList.remove("hidden");
  document.querySelector("#driver-route-name").focus();
}

async function openDriverWarningsModal(driver) {
  warningDriverId = driver.id;
  document.querySelector("#driver-warnings-summary").textContent =
    `${driver.fullName} (${driver.driverId}) · Automatic off-route warnings`;
  const { warnings } = await request(`/api/drivers/${driver.id}/warnings`);
  document.querySelector("#driver-warnings-table").innerHTML = warnings.length
    ? `<table>
        <thead><tr><th>Time</th><th>Route</th><th>Deviation</th><th>Location</th><th>Status</th></tr></thead>
        <tbody>${warnings.map((item) => {
          const mapUrl = `https://www.google.com/maps?q=${encodeURIComponent(`${item.latitude},${item.longitude}`)}`;
          return `
          <tr>
            <td>${escapeHtml(formatDriverLocationTime(item.createdAt))}</td>
            <td>${escapeHtml(item.routeName)}</td>
            <td>${item.deviationMeters} m (limit ${item.toleranceMeters} m)</td>
            <td><a class="edit-button" href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener">Map</a></td>
            <td><span class="status-pill ${item.acknowledged ? "present" : ""}">${item.acknowledged ? "Acknowledged" : "New"}</span></td>
          </tr>`;
        }).join("")}</tbody>
      </table>`
    : '<div class="table-empty">No off-route warnings recorded.</div>';
  document.querySelector("#driver-warnings-modal").classList.remove("hidden");
}

document.querySelector("#append-current-gps-waypoint")?.addEventListener("click", () => {
  const errorEl = document.querySelector("#driver-route-error");
  errorEl.textContent = "";
  if (!navigator.geolocation) {
    errorEl.textContent = "GPS is not supported by this browser.";
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (position) => {
      const box = document.querySelector("#driver-route-waypoints");
      const line = `${position.coords.latitude.toFixed(6)}, ${position.coords.longitude.toFixed(6)}`;
      box.value = box.value.trim() ? `${box.value.trim()}\n${line}` : line;
    },
    () => {
      errorEl.textContent = "Could not read current GPS location.";
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
  );
});

document.querySelector("#cancel-driver-route-button")?.addEventListener("click", () => {
  routeDriverId = null;
  closeModal(document.querySelector("#driver-route-modal"));
});

document.querySelector("#clear-driver-route-button")?.addEventListener("click", async () => {
  if (!routeDriverId) return;
  try {
    const result = await request(`/api/drivers/${routeDriverId}/route`, { method: "DELETE" });
    routeDriverId = null;
    closeModal(document.querySelector("#driver-route-modal"));
    showToast(result.message);
    await loadDrivers();
  } catch (error) {
    document.querySelector("#driver-route-error").textContent = error.message;
  }
});

document.querySelector("#driver-route-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!routeDriverId) return;
  const formData = new FormData(event.currentTarget);
  const errorEl = document.querySelector("#driver-route-error");
  errorEl.textContent = "";
  try {
    const result = await request(`/api/drivers/${routeDriverId}/route`, {
      method: "PUT",
      body: JSON.stringify({
        routeName: formData.get("routeName"),
        toleranceMeters: Number(formData.get("toleranceMeters")),
        waypoints: formData.get("waypoints")
      })
    });
    routeDriverId = null;
    closeModal(document.querySelector("#driver-route-modal"));
    showToast(result.message);
    await loadDrivers();
  } catch (error) {
    errorEl.textContent = error.message;
  }
});

document.querySelector("#close-driver-warnings-button")?.addEventListener("click", () => {
  warningDriverId = null;
  closeModal(document.querySelector("#driver-warnings-modal"));
});

document.querySelector("#acknowledge-driver-warnings-button")?.addEventListener("click", async () => {
  if (!warningDriverId) return;
  try {
    const result = await request(`/api/drivers/${warningDriverId}/warnings/acknowledge`, {
      method: "POST"
    });
    showToast(result.message);
    const driver = currentDrivers.find((item) => item.id === warningDriverId);
    if (driver) await openDriverWarningsModal(driver);
    await loadDrivers();
  } catch (error) {
    showToast(error.message);
  }
});

document.querySelector("#driver-list").addEventListener("click", async (event) => {
  const routeButton = event.target.closest("[data-route-driver]");
  if (routeButton) {
    const driver = currentDrivers.find((item) => String(item.id) === routeButton.dataset.routeDriver);
    if (driver) openDriverRouteModal(driver);
    return;
  }

  const warningsButton = event.target.closest("[data-warnings-driver]");
  if (warningsButton) {
    const driver = currentDrivers.find((item) => String(item.id) === warningsButton.dataset.warningsDriver);
    if (driver) openDriverWarningsModal(driver).catch((error) => showToast(error.message));
    return;
  }

  const trackButton = event.target.closest("[data-track-driver]");
  if (trackButton) {
    const driver = currentDrivers.find((item) => String(item.id) === trackButton.dataset.trackDriver);
    if (driver) openDriverMapModal(driver);
    return;
  }

  const editButton = event.target.closest("[data-edit-driver]");
  if (editButton) {
    const driver = currentDrivers.find((item) => String(item.id) === editButton.dataset.editDriver);
    if (driver) openDriverModal(driver);
    return;
  }

  const button = event.target.closest("[data-deactivate-driver]");
  if (!button || !window.confirm("Are you sure you want to remove this driver account?")) return;
  try {
    const result = await request(`/api/drivers/${button.dataset.deactivateDriver}`, {
      method: "DELETE"
    });
    showToast(result.message);
    await loadDrivers();
  } catch (error) {
    showToast(error.message);
  }
});

function openReferralRewardModal(referral) {
  editingReferralRewardId = referral.id;
  document.querySelector("#referral-reward-summary").textContent =
    `${referral.teacherName} (${referral.teacherId}) referred ${referral.name} (Class: ${referral.position})`;
  document.querySelector("#referral-reward-status").value = referral.rewardStatus || "pending";
  document.querySelector("#referral-reward-amount").value = referral.rewardAmount ?? 0;
  document.querySelector("#referral-reward-notes").value = referral.rewardNotes || "";
  document.querySelector("#referral-reward-error").textContent = "";
  document.querySelector("#referral-reward-modal").classList.remove("hidden");
  document.querySelector("#referral-reward-amount").focus();
}

document.querySelector("#cancel-referral-reward-button").addEventListener("click", () => {
  editingReferralRewardId = null;
  closeModal(document.querySelector("#referral-reward-modal"));
});

document.querySelector("#admin-referral-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-reward-referral]");
  if (!button) return;
  const referral = currentAdminReferrals.find((item) => String(item.id) === button.dataset.rewardReferral);
  if (referral) openReferralRewardModal(referral);
});

document.querySelector("#referral-reward-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editingReferralRewardId) return;
  const formData = new FormData(event.currentTarget);
  const errorElement = document.querySelector("#referral-reward-error");
  errorElement.textContent = "";
  try {
    const result = await request(`/api/referrals/${editingReferralRewardId}/reward`, {
      method: "PUT",
      body: JSON.stringify({
        rewardStatus: formData.get("rewardStatus"),
        rewardAmount: Number(formData.get("rewardAmount")),
        rewardNotes: formData.get("rewardNotes")
      })
    });
    editingReferralRewardId = null;
    closeModal(document.querySelector("#referral-reward-modal"));
    showToast(result.message);
    await loadAdminReferrals();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

function openResignationReviewModal(resignation) {
  editingResignationReviewId = resignation.id;
  document.querySelector("#resignation-review-summary").textContent =
    `${resignation.teacherName} (${resignation.teacherId}) · Last working date: ${resignation.lastWorkingDate}`;
  document.querySelector("#resignation-review-status").value = resignation.status || "pending_md";
  document.querySelector("#resignation-review-error").textContent = "";
  document.querySelector("#resignation-review-modal").classList.remove("hidden");
}

document.querySelector("#cancel-resignation-review-button").addEventListener("click", () => {
  editingResignationReviewId = null;
  closeModal(document.querySelector("#resignation-review-modal"));
});

document.querySelector("#admin-resignation-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-review-resignation]");
  if (!button) return;
  const resignation = currentAdminResignations.find(
    (item) => String(item.id) === button.dataset.reviewResignation
  );
  if (resignation) openResignationReviewModal(resignation);
});

document.querySelector("#resignation-review-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editingResignationReviewId) return;
  const formData = new FormData(event.currentTarget);
  const errorElement = document.querySelector("#resignation-review-error");
  errorElement.textContent = "";
  try {
    const result = await request(`/api/resignations/${editingResignationReviewId}/review`, {
      method: "PUT",
      body: JSON.stringify({ status: formData.get("status") })
    });
    editingResignationReviewId = null;
    closeModal(document.querySelector("#resignation-review-modal"));
    showToast(result.message);
    await loadAdminResignations();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

document.querySelector("#teacher-login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const errorElement = document.querySelector("#teacher-login-error");
  const successMessage = document.querySelector("#teacher-login-success");
  errorElement.textContent = "";
  successMessage.classList.add("hidden");

  try {
    const result = await request("/api/teacher-attendance/login", {
      method: "POST",
      body: JSON.stringify({
        teacherId: formData.get("teacherId"),
        password: formData.get("password")
      })
    });
    form.reset();
    successMessage.textContent =
      `${result.teacher.fullName} logged in. Login time: ${formatTime(result.checkIn)}.`;
    successMessage.classList.remove("hidden");
    await Promise.all([loadActiveAttendance(), loadDashboard()]);
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

function openResignationReviewModal(resignation) {
  editingResignationReviewId = resignation.id;
  document.querySelector("#resignation-review-summary").textContent =
    `${resignation.teacherName} (${resignation.teacherId}) · Last working date: ${resignation.lastWorkingDate}`;
  document.querySelector("#resignation-review-status").value = resignation.status || "pending_md";
  document.querySelector("#resignation-review-error").textContent = "";
  document.querySelector("#resignation-review-modal").classList.remove("hidden");
}

document.querySelector("#cancel-resignation-review-button").addEventListener("click", () => {
  editingResignationReviewId = null;
  closeModal(document.querySelector("#resignation-review-modal"));
});

document.querySelector("#admin-resignation-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-review-resignation]");
  if (!button) return;
  const resignation = currentAdminResignations.find(
    (item) => String(item.id) === button.dataset.reviewResignation
  );
  if (resignation) openResignationReviewModal(resignation);
});

document.querySelector("#resignation-review-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editingResignationReviewId) return;
  const formData = new FormData(event.currentTarget);
  const errorElement = document.querySelector("#resignation-review-error");
  errorElement.textContent = "";
  try {
    const result = await request(`/api/resignations/${editingResignationReviewId}/review`, {
      method: "PUT",
      body: JSON.stringify({ status: formData.get("status") })
    });
    editingResignationReviewId = null;
    closeModal(document.querySelector("#resignation-review-modal"));
    showToast(result.message);
    await loadAdminResignations();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

document.querySelector("#active-attendance-table").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-logout-attendance]");
  if (!button) return;

  try {
    const result = await request(
      `/api/teacher-attendance/${button.dataset.logoutAttendance}/logout`,
      { method: "POST" }
    );
    showToast(result.message);
    await Promise.all([loadActiveAttendance(), loadDashboard()]);
  } catch (error) {
    showToast(error.message);
  }
});

document.querySelectorAll("[data-attendance-tab]").forEach((button) => {
  button.addEventListener("click", () => {
    if (currentUser && !schoolManagementRoles.has(currentUser.role)) {
      setPage(button.dataset.attendanceTab === "login" ? "teacher-attendance" : button.dataset.attendanceTab);
      return;
    }
    setAttendanceTab(button.dataset.attendanceTab);
    closeMobileNavigation();
  });
});

document.querySelector("#menu-toggle").addEventListener("click", () => {
  const isOpen = document.querySelector("#menu-toggle").getAttribute("aria-expanded") === "true";
  setMobileNavigationOpen(!isOpen);
});

document.querySelector("#navigation-backdrop").addEventListener("click", closeMobileNavigation);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeMobileNavigation();
});
window.addEventListener("resize", () => {
  if (!window.matchMedia("(max-width: 760px)").matches) closeMobileNavigation();
});

document.querySelector("#my-attendance-filter").addEventListener("submit", (event) => {
  event.preventDefault();
  loadMyAttendance().catch((error) => showToast(error.message));
});

document.querySelector("#founder-attendance-filter")?.addEventListener("submit", (event) => {
  event.preventDefault();
  loadFounderAttendance().catch((error) => showToast(error.message));
});

document.querySelector("#leave-request-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const errorElement = document.querySelector("#leave-request-error");
  errorElement.textContent = "";

  try {
    const result = await request("/api/teacher-portal/leave-requests", {
      method: "POST",
      body: JSON.stringify({
        fromDate: formData.get("fromDate"),
        toDate: formData.get("toDate"),
        reason: formData.get("reason")
      })
    });
    form.reset();
    showToast(result.message);
    await loadLeaveRequestsPage();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

function openResignationReviewModal(resignation) {
  editingResignationReviewId = resignation.id;
  document.querySelector("#resignation-review-summary").textContent =
    `${resignation.teacherName} (${resignation.teacherId}) · Last working date: ${resignation.lastWorkingDate}`;
  document.querySelector("#resignation-review-status").value = resignation.status || "pending_md";
  document.querySelector("#resignation-review-error").textContent = "";
  document.querySelector("#resignation-review-modal").classList.remove("hidden");
}

document.querySelector("#cancel-resignation-review-button").addEventListener("click", () => {
  editingResignationReviewId = null;
  closeModal(document.querySelector("#resignation-review-modal"));
});

document.querySelector("#admin-resignation-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-review-resignation]");
  if (!button) return;
  const resignation = currentAdminResignations.find(
    (item) => String(item.id) === button.dataset.reviewResignation
  );
  if (resignation) openResignationReviewModal(resignation);
});

document.querySelector("#resignation-review-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editingResignationReviewId) return;
  const formData = new FormData(event.currentTarget);
  const errorElement = document.querySelector("#resignation-review-error");
  errorElement.textContent = "";
  try {
    const result = await request(`/api/resignations/${editingResignationReviewId}/review`, {
      method: "PUT",
      body: JSON.stringify({ status: formData.get("status") })
    });
    editingResignationReviewId = null;
    closeModal(document.querySelector("#resignation-review-modal"));
    showToast(result.message);
    await loadAdminResignations();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

document.querySelector("#referral-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const errorElement = document.querySelector("#referral-error");
  errorElement.textContent = "";

  try {
    const result = await request("/api/teacher-portal/referrals", {
      method: "POST",
      body: JSON.stringify({
        name: formData.get("name"),
        mobileNumber: formData.get("mobileNumber"),
        position: formData.get("position"),
        notes: formData.get("notes")
      })
    });
    form.reset();
    showToast(result.message);
    await loadReferralsPage();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

function openResignationReviewModal(resignation) {
  editingResignationReviewId = resignation.id;
  document.querySelector("#resignation-review-summary").textContent =
    `${resignation.teacherName} (${resignation.teacherId}) · Last working date: ${resignation.lastWorkingDate}`;
  document.querySelector("#resignation-review-status").value = resignation.status || "pending_md";
  document.querySelector("#resignation-review-error").textContent = "";
  document.querySelector("#resignation-review-modal").classList.remove("hidden");
}

document.querySelector("#cancel-resignation-review-button").addEventListener("click", () => {
  editingResignationReviewId = null;
  closeModal(document.querySelector("#resignation-review-modal"));
});

document.querySelector("#admin-resignation-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-review-resignation]");
  if (!button) return;
  const resignation = currentAdminResignations.find(
    (item) => String(item.id) === button.dataset.reviewResignation
  );
  if (resignation) openResignationReviewModal(resignation);
});

document.querySelector("#resignation-review-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editingResignationReviewId) return;
  const formData = new FormData(event.currentTarget);
  const errorElement = document.querySelector("#resignation-review-error");
  errorElement.textContent = "";
  try {
    const result = await request(`/api/resignations/${editingResignationReviewId}/review`, {
      method: "PUT",
      body: JSON.stringify({ status: formData.get("status") })
    });
    editingResignationReviewId = null;
    closeModal(document.querySelector("#resignation-review-modal"));
    showToast(result.message);
    await loadAdminResignations();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

document.querySelector("#resignation-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const errorElement = document.querySelector("#resignation-error");
  errorElement.textContent = "";

  try {
    const result = await request("/api/teacher-portal/resignations", {
      method: "POST",
      body: JSON.stringify({
        lastWorkingDate: formData.get("lastWorkingDate"),
        reason: formData.get("reason")
      })
    });
    form.reset();
    showToast(result.message);
    await loadResignationsPage();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

function openResignationReviewModal(resignation) {
  editingResignationReviewId = resignation.id;
  document.querySelector("#resignation-review-summary").textContent =
    `${resignation.teacherName} (${resignation.teacherId}) · Last working date: ${resignation.lastWorkingDate}`;
  document.querySelector("#resignation-review-status").value = resignation.status || "pending_md";
  document.querySelector("#resignation-review-error").textContent = "";
  document.querySelector("#resignation-review-modal").classList.remove("hidden");
}

document.querySelector("#cancel-resignation-review-button").addEventListener("click", () => {
  editingResignationReviewId = null;
  closeModal(document.querySelector("#resignation-review-modal"));
});

document.querySelector("#admin-resignation-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-review-resignation]");
  if (!button) return;
  const resignation = currentAdminResignations.find(
    (item) => String(item.id) === button.dataset.reviewResignation
  );
  if (resignation) openResignationReviewModal(resignation);
});

document.querySelector("#resignation-review-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editingResignationReviewId) return;
  const formData = new FormData(event.currentTarget);
  const errorElement = document.querySelector("#resignation-review-error");
  errorElement.textContent = "";
  try {
    const result = await request(`/api/resignations/${editingResignationReviewId}/review`, {
      method: "PUT",
      body: JSON.stringify({ status: formData.get("status") })
    });
    editingResignationReviewId = null;
    closeModal(document.querySelector("#resignation-review-modal"));
    showToast(result.message);
    await loadAdminResignations();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

document.querySelector("#report-filter").addEventListener("submit", (event) => {
  event.preventDefault();
  loadReport().catch((error) => showToast(error.message));
});

document.querySelector("#fee-student-search").addEventListener("input", (event) => {
  const searchText = event.currentTarget.value.trim().toLowerCase();
  const exactMatches = currentFinanceStudents.filter((student) =>
    student.fullName.toLowerCase() === searchText || student.studentId.toLowerCase() === searchText
  );
  document.querySelector("#fee-student-id").value = exactMatches.length === 1 ? exactMatches[0].id : "";
  renderFeeStudentSuggestions(event.currentTarget.value);
});

document.querySelector("#fee-student-search").addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || document.querySelector("#fee-student-id").value) return;
  const firstOption = document.querySelector("#fee-student-suggestions [data-fee-student-user-id]");
  if (!firstOption) return;
  event.preventDefault();
  firstOption.click();
});

document.querySelector("#fee-student-search").addEventListener("focus", (event) => {
  renderFeeStudentSuggestions(event.currentTarget.value);
});

document.querySelector("#fee-student-suggestions").addEventListener("click", (event) => {
  const option = event.target.closest("[data-fee-student-user-id]");
  if (!option) return;
  const student = currentFinanceStudents.find((item) => String(item.id) === option.dataset.feeStudentUserId);
  if (!student) return;
  document.querySelector("#fee-student-search").value = student.fullName;
  document.querySelector("#fee-student-id").value = student.id;
  document.querySelector("#fee-student-suggestions").classList.add("hidden");
});

document.addEventListener("click", (event) => {
  if (!event.target.closest(".fee-student-picker")) {
    document.querySelector("#fee-student-suggestions").classList.add("hidden");
  }
});

document.querySelector("#fee-payment-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const errorElement = document.querySelector("#fee-payment-error");
  const resultElement = document.querySelector("#fee-payment-result");
  const submitButton = document.querySelector("#fee-payment-submit");
  const data = new FormData(form);
  errorElement.textContent = "";
  resultElement.textContent = "";
  if (!data.get("studentUserId")) {
    errorElement.textContent = "Select a student from the list.";
    return;
  }
  if (!data.getAll("feeTypes").length) {
    errorElement.textContent = "Select one or more fee types.";
    return;
  }

  // Open a blank tab during the user click so browser popup protection allows the receipt link after save.
  const receiptTab = window.open("about:blank", "_blank");
  if (receiptTab) receiptTab.opener = null;
  submitButton.disabled = true;
  try {
    const { payment, message } = await request("/api/fee-payments", {
      method: "POST",
      body: JSON.stringify({
        studentUserId: data.get("studentUserId"),
        amount: data.get("amount"),
        feeTypes: data.getAll("feeTypes"),
        feeMonth: data.get("feeMonth"),
        feeMonthEnd: data.get("feeMonthEnd"),
        paidOn: data.get("paidOn"),
        paymentMethod: data.get("paymentMethod")
      })
    });
    const url = makeWhatsAppUrl(payment.phone, getFeeReceiptMessage(payment));
    if (url && receiptTab) {
      receiptTab.location.replace(url);
      resultElement.textContent = `${message} Click Send in WhatsApp to send the receipt.`;
    } else {
      if (receiptTab) receiptTab.close();
      resultElement.textContent = message;
      if (url) {
        resultElement.innerHTML = `${escapeHtml(message)} <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Open WhatsApp receipt</a>`;
      } else {
        resultElement.textContent += " No valid student mobile number was found, so the WhatsApp receipt link could not be generated.";
      }
    }
    form.reset();
    form.elements.paidOn.value = localDateInputValue();
    await loadFeeCollection();
  } catch (error) {
    if (receiptTab) receiptTab.close();
    errorElement.textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#fee-payment-table").addEventListener("click", (event) => {
  const button = event.target.closest("[data-whatsapp-payment]");
  if (!button) return;
  const payment = currentFeePayments.find((item) => String(item.id) === button.dataset.whatsappPayment);
  if (!payment) return;
  const url = makeWhatsAppUrl(payment.phone, getFeeReceiptMessage(payment));
  if (url) window.open(url, "_blank", "noopener,noreferrer");
});

document.querySelector("#daily-expense-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const errorElement = document.querySelector("#daily-expense-error");
  const resultElement = document.querySelector("#daily-expense-result");
  errorElement.textContent = "";
  resultElement.textContent = "";
  try {
    const result = await request("/api/daily-expenses", {
      method: "POST",
      body: JSON.stringify({
        expenseDate: data.get("expenseDate"),
        category: data.get("category"),
        description: data.get("description"),
        amount: data.get("amount"),
        expenseDateEnd: data.get("expenseDateEnd"),
        paymentMethod: data.get("paymentMethod")
      })
    });
    form.reset();
    form.elements.expenseDate.value = localDateInputValue();
    resultElement.textContent = result.message;
    await loadDailyExpenses();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

document.querySelector("#expense-history-filter").addEventListener("submit", (event) => {
  event.preventDefault();
  loadDailyExpenses().catch((error) => {
    document.querySelector("#daily-expense-error").textContent = error.message;
  });
});

document.querySelector("#expense-date-range-clear").addEventListener("click", () => {
  document.querySelector("#expense-from-date").value = "";
  document.querySelector("#expense-to-date").value = "";
  loadDailyExpenses().catch((error) => showToast(error.message));
});

document.querySelector("#report-teacher").addEventListener("change", () => {
  loadReport().catch((error) => showToast(error.message));
});

document.querySelector("#mentor-teacher-id").addEventListener("change", () => {
  handleMentorSelection();
});

document.querySelector("#mentor-class-number").addEventListener("change", () => {
  handleMentorSelection();
});

document.querySelector("#assigned-student-form").addEventListener("submit", addAssignedClassStudent);

document.querySelector("#assigned-student-list").addEventListener("click", async (event) => {
  const revealButton = event.target.closest("[data-reveal-admin-password]");
  if (!revealButton) return;
  const passwordValue = revealButton.parentElement.querySelector("[data-revealed-password]");
  if (revealButton.dataset.revealed === "true") {
    revealButton.dataset.revealed = "false";
    revealButton.textContent = "View";
    passwordValue.textContent = "";
    passwordValue.hidden = true;
    return;
  }

  revealButton.disabled = true;
  try {
    const { password } = await request(
      `/api/mentors/${encodeURIComponent(revealButton.dataset.classNumber)}/students/${encodeURIComponent(revealButton.dataset.revealAdminPassword)}/password`
    );
    passwordValue.textContent = password;
    passwordValue.hidden = false;
    revealButton.dataset.revealed = "true";
    revealButton.textContent = "Hide";
  } catch (error) {
    document.querySelector("#assigned-student-error").textContent = error.message;
  } finally {
    revealButton.disabled = false;
  }
});

document.querySelector("#add-notice-button").addEventListener("click", () => {
  document.querySelector("#notice-form").reset();
  document.querySelector("#notice-form-error").textContent = "";
  document.querySelector("#notice-modal").classList.remove("hidden");
  document.querySelector("#notice-title").focus();
});

document.querySelector("#cancel-notice-button").addEventListener("click", () => {
  closeModal(document.querySelector("#notice-modal"));
});

document.querySelector("#notice-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const errorElement = document.querySelector("#notice-form-error");
  errorElement.textContent = "";

  try {
    await request("/api/notices", {
      method: "POST",
      body: JSON.stringify({
        title: formData.get("title"),
        message: formData.get("message"),
        audience: formData.get("audience")
      })
    });
    closeModal(document.querySelector("#notice-modal"));
    showToast("Notice saved.");
    await loadNotices();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

function openResignationReviewModal(resignation) {
  editingResignationReviewId = resignation.id;
  document.querySelector("#resignation-review-summary").textContent =
    `${resignation.teacherName} (${resignation.teacherId}) · Last working date: ${resignation.lastWorkingDate}`;
  document.querySelector("#resignation-review-status").value = resignation.status || "pending_md";
  document.querySelector("#resignation-review-error").textContent = "";
  document.querySelector("#resignation-review-modal").classList.remove("hidden");
}

document.querySelector("#cancel-resignation-review-button").addEventListener("click", () => {
  editingResignationReviewId = null;
  closeModal(document.querySelector("#resignation-review-modal"));
});

document.querySelector("#admin-resignation-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-review-resignation]");
  if (!button) return;
  const resignation = currentAdminResignations.find(
    (item) => String(item.id) === button.dataset.reviewResignation
  );
  if (resignation) openResignationReviewModal(resignation);
});

document.querySelector("#resignation-review-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editingResignationReviewId) return;
  const formData = new FormData(event.currentTarget);
  const errorElement = document.querySelector("#resignation-review-error");
  errorElement.textContent = "";
  try {
    const result = await request(`/api/resignations/${editingResignationReviewId}/review`, {
      method: "PUT",
      body: JSON.stringify({ status: formData.get("status") })
    });
    editingResignationReviewId = null;
    closeModal(document.querySelector("#resignation-review-modal"));
    showToast(result.message);
    await loadAdminResignations();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

document.querySelector("#notice-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-delete-notice]");
  if (!button) return;
  if (!window.confirm("Are you sure you want to delete this notice?")) return;

  try {
    await request(`/api/notices/${button.dataset.deleteNotice}`, { method: "DELETE" });
    showToast("Notice deleted.");
    await loadNotices();
  } catch (error) {
    showToast(error.message);
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    editingTeacherId = null;
    editingDriverId = null;
    trackingDriverId = null;
    routeDriverId = null;
    warningDriverId = null;
    editingReferralRewardId = null;
    editingResignationReviewId = null;
    setProfileMenuOpen(false);
    closeModal(document.querySelector("#profile-modal"));
    closeModal(document.querySelector("#teacher-modal"));
    closeModal(document.querySelector("#driver-modal"));
    closeModal(document.querySelector("#driver-map-modal"));
    closeModal(document.querySelector("#driver-route-modal"));
    closeModal(document.querySelector("#driver-warnings-modal"));
    closeModal(document.querySelector("#referral-reward-modal"));
    closeModal(document.querySelector("#resignation-review-modal"));
    closeModal(document.querySelector("#notice-modal"));
    document.querySelector("#management-student-form-card").classList.add("hidden");
    editingManagementStudentId = null;
    document.querySelector("#management-edit-student-modal").classList.add("hidden");
  }
});

const now = new Date();
const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
document.querySelector("#report-month").value = currentMonth;
document.querySelector("#my-attendance-month").value = currentMonth;
document.querySelector("#fee-payment-form").elements.paidOn.value = localDateInputValue();
document.querySelector("#daily-expense-form").elements.expenseDate.value = localDateInputValue();

const currentPath = window.location.pathname.replace(/\/+$/, "") || "/";
const requestedRole = getRequestedRoleFromLocation();
const isAdminDashboardPath = ["/admin/dashboard", "/owner/dashboard"].includes(currentPath);
const isFounderDashboardPath = currentPath === "/founder/dashboard";
const isDashboardPath = isAdminDashboardPath || isFounderDashboardPath;
if (loginForm && !isDashboardPath) {
  selectLoginRole(requestedRole);
  loadSecurityCode();
}


document.querySelector("#admin-leave-list")?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-leave-review]");
  if (!button) return;
  button.disabled = true;
  try {
    const result = await request(`/api/leave-requests/${encodeURIComponent(button.dataset.leaveReview)}/review`, {
      method: "PUT",
      body: JSON.stringify({ decision: button.dataset.leaveDecision })
    });
    showToast(result.message);
    await loadAdminLeaveApplications();
  } catch (error) {
    document.querySelector("#admin-leave-error").textContent = error.message;
    button.disabled = false;
  }
});

request("/api/me")
  .then(({ user }) => {
    if (isDashboardPath) {
      const expectedRole = isFounderDashboardPath ? "founder" : "admin";
      if (expectedRole === "admin" ? schoolManagementRoles.has(user.role) : user.role === expectedRole) {
        showApp(user);
      } else {
        window.location.replace(dashboardPathForRole(user.role));
      }
      return;
    }
    const matchingPageRole = requestedRole === "owner" ? "admin" : requestedRole;
    if (currentPath === "/" || (matchingPageRole && user.role === matchingPageRole)) {
      window.location.replace(dashboardPathForRole(user.role));
      return;
    }
    if (contactView) contactView.classList.remove("hidden");
    appView.classList.add("hidden");
  })
  .catch((error) => {
    if (isDashboardPath) {
      if (error.status === 401) {
        window.location.replace(isFounderDashboardPath ? "/founder" : "/admin");
        return;
      }
      const errorView = document.createElement("main");
      errorView.className = "login-view";
      const errorPanel = document.createElement("section");
      errorPanel.className = "login-card";
      const heading = document.createElement("h1");
      heading.textContent = "School Management could not load";
      const message = document.createElement("p");
      message.className = "muted";
      message.textContent = error.message || "The server could not load your account.";
      const retryButton = document.createElement("button");
      retryButton.className = "button button-primary";
      retryButton.type = "button";
      retryButton.textContent = "Try again";
      retryButton.addEventListener("click", () => window.location.reload());
      errorPanel.append(heading, message, retryButton);
      errorView.append(errorPanel);
      document.body.replaceChildren(errorView);
      return;
    }
    if (error.status !== 401 && loginError) {
      loginError.textContent = error.message;
    }
    if (contactView) contactView.classList.remove("hidden");
    appView.classList.add("hidden");
  });
