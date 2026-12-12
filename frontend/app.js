const contactView = document.querySelector("#contact-view");
const loginForm = document.querySelector("#login-form");
const loginError = document.querySelector("#login-error");
const appView = document.querySelector("#app-view");
const toast = document.querySelector("#toast");

let currentUser = null;
let currentTeachers = [];
let currentMentorAssignments = [];
let mentorSelectionRequest = 0;
let toastTimer;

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

function setRoleWorkspace(pageName = "dashboard") {
  const role = currentUser?.role;
  const rolePages = {
    teacher: new Set(["dashboard", "teacher-attendance", "my-attendance", "my-leave-balance", "leave-request", "referral", "resignation", "teacher-mentors", "student-attendance"]),
    student: new Set(["dashboard", "student-attendance"]),
    driver: new Set(["dashboard", "drivers"])
  };
  if (!rolePages[role]?.has(pageName)) {
    showToast("Is section ka access aapke role mein nahi hai.");
    return;
  }

  let source;
  let teacherPage = null;
  if (role === "teacher") {
    teacherPage = pageName === "teacher-mentors" || pageName === "student-attendance"
      ? "mentor"
      : pageName === "teacher-attendance" ? "teacher-attendance" : pageName;
    source = "/mentor?embed=1";
  } else if (role === "student") {
    source = "/student?embed=1";
  } else {
    source = "/driver?embed=1";
  }

  document.querySelectorAll(".page-section").forEach((page) => {
    page.classList.toggle("hidden", page.id !== "role-workspace-page");
  });
  document.querySelectorAll("[data-page]").forEach((button) => {
    button.classList.toggle("active", button.dataset.page === pageName ||
      (role === "teacher" && pageName === "my-attendance" && button.dataset.page === "teacher-attendance"));
  });
  const attendanceOpen = role === "teacher" && [
    "teacher-attendance", "my-attendance", "my-leave-balance", "leave-request", "referral", "resignation"
  ].includes(pageName);
  const attendanceNav = document.querySelector("#teacher-attendance-nav");
  attendanceNav.querySelector(".sub-navigation").classList.toggle("hidden", !attendanceOpen);
  attendanceNav.querySelector("[data-page]").setAttribute("aria-expanded", String(attendanceOpen));
  const mentorNav = document.querySelector("#mentor-nav");
  mentorNav.querySelector(".sub-navigation").classList.add("hidden");
  mentorNav.querySelector("[data-page]").setAttribute("aria-expanded", "false");
  document.querySelectorAll("[data-attendance-tab]").forEach((button) => {
    button.classList.toggle("active", role === "teacher" &&
      ((pageName === "teacher-attendance" && button.dataset.attendanceTab === "login") ||
      button.dataset.attendanceTab === pageName));
  });
  const frame = document.querySelector("#role-workspace-frame");
  frame.onload = () => {
    if (role === "teacher") {
      frame.contentWindow.postMessage({ type: "teacher-page", page: teacherPage }, window.location.origin);
    }
  };
  if (frame.getAttribute("src") !== source) frame.src = source;
  else if (role === "teacher") {
    frame.contentWindow.postMessage({ type: "teacher-page", page: teacherPage }, window.location.origin);
  }
  closeMobileNavigation();
}

function setPage(pageName) {
  if (currentUser && currentUser.role !== "admin") {
    setRoleWorkspace(pageName);
    return;
  }
  if (pageName === "student-attendance") pageName = "teacher-mentors";
  const attendancePageNames = new Set([
    "teacher-attendance",
    "my-attendance",
    "my-leave-balance",
    "leave-request",
    "referral",
    "resignation"
  ]);
  const attendanceNavigationOpen = attendancePageNames.has(pageName);
  const mentorNavigationOpen = pageName === "teacher-mentors";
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
        (button.dataset.page === "teacher-attendance" && attendanceNavigationOpen)
    );
  });
  const attendanceNavigation = document.querySelector("#teacher-attendance-nav");
  const attendanceNavigationButton = attendanceNavigation.querySelector("[data-page]");
  attendanceNavigation.querySelector(".sub-navigation").classList.toggle("hidden", !attendanceNavigationOpen);
  attendanceNavigationButton.setAttribute("aria-expanded", String(attendanceNavigationOpen));
  const mentorNavigation = document.querySelector("#mentor-nav");
  mentorNavigation.querySelector(".sub-navigation").classList.toggle("hidden", !mentorNavigationOpen);
  mentorNavigation.querySelector("[data-page]").setAttribute("aria-expanded", String(mentorNavigationOpen));
  document.querySelectorAll("[data-mentor-tab]").forEach((button) => {
    button.classList.toggle("active", mentorNavigationOpen && button.dataset.mentorTab === pageName);
  });
  if (!attendanceNavigationOpen) closeMobileNavigation();

  document.querySelector("#teacher-login-tab").classList.toggle("hidden", pageName !== "teacher-attendance");
  document.querySelector("#my-attendance-tab").classList.toggle("hidden", pageName !== "my-attendance");

  const loaders = {
    dashboard: loadDashboard,
    teachers: loadTeachers,
    "teacher-attendance": loadActiveAttendance,
    "my-attendance": loadMyAttendance,
    "my-leave-balance": loadMyLeaveBalance,
    "leave-request": loadLeaveRequestsPage,
    referral: loadReferralsPage,
    resignation: loadResignationsPage,
    "teacher-mentors": loadTeacherMentors,
    drivers: loadDrivers,
    report: async () => {
      await loadTeachers();
      await loadReport();
    },
    notices: loadNotices
  };
  loaders[pageName]?.().catch((error) => showToast(error.message));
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
    return '<div class="empty-state">Abhi koi notice nahi hai.</div>';
  }

  return notices.map((notice) => {
    const deleteAction = showDelete
      ? `<div class="notice-actions"><button class="delete-button" type="button" data-delete-notice="${notice.id}">Delete</button></div>`
      : "";
    return `
      <article class="notice-card">
        <h3>${escapeHtml(notice.title)}<span class="notice-date">${escapeHtml(formatDate(notice.createdAt.slice(0, 10)))}</span></h3>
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

function renderTeacherTable(teachers) {
  if (!teachers.length) {
    return '<div class="table-empty">Koi teacher add nahi kiya gaya hai.</div>';
  }

  return `
    <table>
      <thead><tr><th>School ID</th><th>Naam</th><th>Subject</th><th>Class teacher</th><th>Phone</th><th>Salary</th><th></th></tr></thead>
      <tbody>${teachers.map((teacher) => `
        <tr>
          <td>${escapeHtml(teacher.username)}</td>
          <td>${escapeHtml(teacher.fullName)}</td>
          <td>${escapeHtml(teacher.subject || "—")}</td>
          <td>${escapeHtml(teacher.classTeacher || "—")}</td>
          <td>${escapeHtml(teacher.phone || "—")}</td>
          <td>${escapeHtml(formatSalary(teacher.salary))}</td>
          <td><button class="delete-button" type="button" data-delete-teacher="${teacher.id}">Delete</button></td>
        </tr>`).join("")}</tbody>
    </table>`;
}

async function loadTeachers() {
  const { teachers } = await request("/api/teachers");
  currentTeachers = teachers;
  document.querySelector("#teacher-table").innerHTML = renderTeacherTable(teachers);

  const select = document.querySelector("#report-teacher");
  const selectedTeacher = select.value || "all";
  select.innerHTML = '<option value="all">Sab teachers</option>' +
    teachers.map((teacher) =>
      `<option value="${teacher.id}">${escapeHtml(teacher.fullName)} (${escapeHtml(teacher.username)})</option>`
    ).join("");
  select.value = teachers.some((teacher) => String(teacher.id) === selectedTeacher)
    ? selectedTeacher
    : "all";
}

function renderDriverTable(drivers) {
  if (!drivers.length) {
    return '<div class="table-empty">Abhi koi driver account nahi hai.</div>';
  }
  return `
    <table>
      <thead><tr><th>Driver ID</th><th>Driver name</th><th>Mobile number/password</th><th></th></tr></thead>
      <tbody>${drivers.map((driver) => `
        <tr>
          <td>${escapeHtml(driver.driverId)}</td>
          <td>${escapeHtml(driver.fullName)}</td>
          <td>${escapeHtml(driver.phone)}</td>
          <td><button class="delete-button" type="button" data-deactivate-driver="${driver.id}">Deactivate</button></td>
        </tr>`).join("")}</tbody>
    </table>`;
}

async function loadDrivers() {
  const { drivers } = await request("/api/drivers");
  document.querySelector("#driver-list").innerHTML = renderDriverTable(drivers);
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
            <td>Class ${mentor.classNumber}</td>
            <td>${escapeHtml(mentor.teacherId)}</td>
            <td>${escapeHtml(mentor.teacherName)}</td>
            <td>${mentor.studentCount}</td>
          </tr>`).join("")}</tbody>
      </table>`
    : '<div class="table-empty">Abhi koi teacher mentor assign nahi hai.</div>';
}

async function loadAssignedClassStudents(classNumber, requestNumber) {
  const { mentor, students, studentId, rollNumber } = await request(
    `/api/mentors/${encodeURIComponent(classNumber)}/students`
  );
  if (
    requestNumber !== mentorSelectionRequest ||
    document.querySelector("#mentor-class-number").value !== String(classNumber)
  ) return;

  document.querySelector("#assigned-class-title").textContent = `Class ${classNumber} students`;
  document.querySelector("#assigned-class-mentor").textContent =
    `Mentor: ${mentor.teacherName} (${mentor.teacherId})`;
  document.querySelector("#assigned-student-id").value = studentId;
  document.querySelector("#assigned-student-roll").value = rollNumber;
  document.querySelector("#assigned-student-list").innerHTML = students.length
    ? `<table>
        <thead><tr><th>Student name</th><th>Student ID</th><th>Roll number</th></tr></thead>
        <tbody>${students.map((student) => `
          <tr>
            <td>${escapeHtml(student.firstName)}</td>
            <td>${escapeHtml(student.studentId)}</td>
            <td>${escapeHtml(student.rollNumber)}</td>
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
    showToast(result.message);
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
    : '<div class="table-empty">Abhi koi teacher login nahi hai.</div>';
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
    description.textContent = "Teacher Login se sign in karne ke baad apna record dekhein.";
    container.innerHTML =
      '<div class="table-empty">Teacher Login se sign in karke yahan attendance dekhein.</div>';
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
    : '<div class="table-empty">Is month ka attendance record nahi mila.</div>';
}

function formatRequestStatus(status) {
  const labels = {
    pending_md: "Pending Managing Director",
    pending_principal: "Pending Principal",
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
    ? `<table><thead><tr><th>From</th><th>To</th><th>Reason</th><th>Status</th><th>MD</th><th>Principal</th></tr></thead><tbody>${requests.map((requestItem) => `
        <tr>
          <td>${escapeHtml(formatDate(requestItem.fromDate))}</td>
          <td>${escapeHtml(formatDate(requestItem.toDate))}</td>
          <td>${escapeHtml(requestItem.reason)}</td>
          <td>${escapeHtml(formatRequestStatus(requestItem.status))}</td>
          <td>${escapeHtml(formatApprovalStep(requestItem.mdStatus))}</td>
          <td>${escapeHtml(formatApprovalStep(requestItem.principalStatus))}</td>
        </tr>`).join("")}</tbody></table>`
    : '<div class="table-empty">Abhi koi leave request nahi hai.</div>';
}

function renderReferrals(referrals) {
  return referrals.length
    ? `<table><thead><tr><th>Name</th><th>Mobile</th><th>Position</th><th>Details</th><th>Date</th></tr></thead><tbody>${referrals.map((referral) => `
        <tr>
          <td>${escapeHtml(referral.name)}</td>
          <td>${escapeHtml(referral.mobileNumber)}</td>
          <td>${escapeHtml(referral.position)}</td>
          <td>${escapeHtml(referral.notes || "—")}</td>
          <td>${escapeHtml(formatDate(referral.createdAt.slice(0, 10)))}</td>
        </tr>`).join("")}</tbody></table>`
    : '<div class="table-empty">Abhi koi referral submit nahi kiya gaya hai.</div>';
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
        </tr>`).join("")}</tbody></table>`
    : '<div class="table-empty">Abhi koi resignation request nahi hai.</div>';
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
    "Pehle Teacher Login mein sign in karein."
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
    "Pehle Teacher Login mein sign in karein."
  );
  document.querySelector("#leave-request-list").innerHTML = renderLeaveRequests(requests);
}

async function loadReferralsPage() {
  const { teacher, referrals } = await request("/api/teacher-portal/referrals");
  setTeacherPageContext(
    "#referral-form",
    "#referral-context",
    teacher,
    "Pehle Teacher Login mein sign in karein."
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
    "Pehle Teacher Login mein sign in karein. 30 din ka notice period zaroori hai."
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
    `${report.month} – Teacher wise summary (Sunday absent nahi gina jata)`;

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
    : '<div class="table-empty">Is month ke liye koi teacher nahi hai.</div>';

  document.querySelector("#daily-report-table").innerHTML = report.dailyReport.length
    ? `<table>
        <thead><tr><th>Date</th><th>Din</th><th>Teacher name</th><th>Teacher ID</th><th>Login time</th><th>Logout time</th><th>Status</th></tr></thead>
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
    : '<div class="table-empty">Is mahine ka attendance data nahi hai.</div>';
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

function showApp(user) {
  currentUser = user;
  contactView.classList.add("hidden");
  appView.classList.remove("hidden");
  document.querySelector("#admin-name").textContent = user.fullName;
  document.querySelector("#mobile-admin-name").textContent = user.fullName;
  document.querySelector("#admin-mobile").value = user.phone || "";
  const rolePages = {
    teacher: new Set(["dashboard", "teacher-attendance", "my-attendance", "my-leave-balance", "leave-request", "referral", "resignation", "teacher-mentors", "student-attendance"]),
    student: new Set(["dashboard", "student-attendance"]),
    driver: new Set(["dashboard", "drivers"])
  };
  const isOwner = user.role === "admin";
  document.querySelectorAll("[data-page]").forEach((button) => {
    button.disabled = !isOwner && !rolePages[user.role]?.has(button.dataset.page);
  });
  document.querySelectorAll("[data-attendance-tab]").forEach((button) => {
    button.disabled = !isOwner && !(user.role === "teacher" &&
      ["login", "my-attendance", "my-leave-balance", "leave-request", "referral", "resignation"].includes(button.dataset.attendanceTab));
  });
  document.querySelectorAll("[data-mentor-tab]").forEach((button) => {
    button.disabled = !isOwner && user.role !== "teacher";
  });
  document.querySelector("#profile-menu-profile").classList.toggle("hidden", !isOwner);
  try {
    renderProfilePicture(localStorage.getItem(profilePictureStorageKey(user)));
  } catch {
    renderProfilePicture(null);
    showToast("Profile photo storage is unavailable; using the default icon.");
  }
  setPage("dashboard");
}

function updateLoginIdField() {
  const role = document.querySelector("#login-role").value;
  const roleDetails = {
    owner: { label: "Owner ID", placeholder: "admin" },
    teacher: { label: "Teacher ID", placeholder: "For example, T001" },
    student: { label: "Student ID", placeholder: "Enter your Student ID" },
    driver: { label: "Driver ID", placeholder: "For example, D001" }
  }[role];
  const label = document.querySelector("#login-id-label");
  const input = document.querySelector("#login-id");
  label.textContent = roleDetails.label;
  input.placeholder = roleDetails.placeholder;
  input.value = role === "owner" ? "admin" : "";
}

document.querySelector("#login-role").addEventListener("change", updateLoginIdField);
updateLoginIdField();

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginError.textContent = "";
  const formData = new FormData(loginForm);
  const role = formData.get("role");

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
    showApp(user);
  } catch (error) {
    loginError.textContent = error.message;
    document.querySelector("#security-code-answer").value = "";
    await loadSecurityCode();
  }
});

document.querySelector("#refresh-security-code").addEventListener("click", () => {
  loginError.textContent = "";
  document.querySelector("#security-code-answer").value = "";
  loadSecurityCode();
});

document.querySelectorAll("[data-page]").forEach((button) => {
  button.addEventListener("click", () => setPage(button.dataset.page));
});

document.querySelectorAll("[data-mentor-tab]").forEach((button) => {
  button.addEventListener("click", () => setPage(button.dataset.mentorTab));
});

async function logoutAdmin() {
  try {
    const logoutEndpoint = {
      admin: "/api/logout",
      teacher: "/api/mentor/logout",
      student: "/api/student/logout",
      driver: "/api/driver/logout"
    }[currentUser?.role] || "/api/logout";
    await request(logoutEndpoint, { method: "POST" });
    currentUser = null;
    setProfileMenuOpen(false);
    closeModal(document.querySelector("#profile-modal"));
    appView.classList.add("hidden");
    loginForm.reset();
    loginError.textContent = "";
    contactView.classList.remove("hidden");
    await loadSecurityCode();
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
    form.querySelector("#admin-mobile-password").value = "";
    showToast(result.message);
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

document.querySelector("#add-teacher-button").addEventListener("click", () => {
  document.querySelector("#teacher-form").reset();
  document.querySelector("#teacher-form-error").textContent = "";
  document.querySelector("#teacher-modal").classList.remove("hidden");
  document.querySelector("#teacher-name").focus();
});

document.querySelector("#cancel-teacher-button").addEventListener("click", () => {
  closeModal(document.querySelector("#teacher-modal"));
});

document.querySelector("#teacher-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const errorElement = document.querySelector("#teacher-form-error");
  errorElement.textContent = "";

  try {
    await request("/api/teachers", {
      method: "POST",
      body: JSON.stringify({
        driverId: formData.get("driverId"),
        fullName: formData.get("fullName"),
        username: formData.get("username"),
        subject: formData.get("subject"),
        classTeacher: formData.get("classTeacher"),
        phone: formData.get("phone"),
        salary: Number(formData.get("salary"))
      })
    });
    closeModal(document.querySelector("#teacher-modal"));
    showToast("Teacher save ho gaya.");
    await loadTeachers();
    await loadDashboard();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

document.querySelector("#teacher-table").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-delete-teacher]");
  if (!button) return;
  const teacher = currentTeachers.find((item) => String(item.id) === button.dataset.deleteTeacher);
  if (!teacher || !window.confirm(`${teacher.fullName} ko teacher list se hatana hai?`)) return;

  try {
    await request(`/api/teachers/${button.dataset.deleteTeacher}`, { method: "DELETE" });
    showToast("Teacher list se hata diya gaya.");
    await loadTeachers();
    await loadDashboard();
  } catch (error) {
    showToast(error.message);
  }
});

document.querySelector("#driver-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const errorElement = document.querySelector("#driver-form-error");
  errorElement.textContent = "";
  try {
    const result = await request("/api/drivers", {
      method: "POST",
      body: JSON.stringify({
        fullName: formData.get("fullName"),
        driverId: formData.get("driverId"),
        mobile: formData.get("mobile")
      })
    });
    form.reset();
    showToast(result.message);
    await loadDrivers();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

document.querySelector("#driver-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-deactivate-driver]");
  if (!button || !window.confirm("Kya aap is driver account ko deactivate karna chahte hain?")) return;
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
      `${result.teacher.fullName} login ho gaye. Login time: ${formatTime(result.checkIn)}.`;
    successMessage.classList.remove("hidden");
    await Promise.all([loadActiveAttendance(), loadDashboard()]);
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
    if (currentUser && currentUser.role !== "admin") {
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

document.querySelector("#report-filter").addEventListener("submit", (event) => {
  event.preventDefault();
  loadReport().catch((error) => showToast(error.message));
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
        message: formData.get("message")
      })
    });
    closeModal(document.querySelector("#notice-modal"));
    showToast("Notice save ho gaya.");
    await loadNotices();
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

document.querySelector("#notice-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-delete-notice]");
  if (!button) return;
  if (!window.confirm("Kya aap is notice ko delete karna chahte hain?")) return;

  try {
    await request(`/api/notices/${button.dataset.deleteNotice}`, { method: "DELETE" });
    showToast("Notice delete ho gaya.");
    await loadNotices();
  } catch (error) {
    showToast(error.message);
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    setProfileMenuOpen(false);
    closeModal(document.querySelector("#profile-modal"));
    closeModal(document.querySelector("#teacher-modal"));
    closeModal(document.querySelector("#notice-modal"));
  }
});

const now = new Date();
const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
document.querySelector("#report-month").value = currentMonth;
document.querySelector("#my-attendance-month").value = currentMonth;

const requestedRole = new URLSearchParams(window.location.search).get("role");
if (["owner", "teacher", "student", "driver"].includes(requestedRole)) {
  document.querySelector("#login-role").value = requestedRole;
  updateLoginIdField();
}
loadSecurityCode();

request("/api/me")
  .then(({ user }) => showApp(user))
  .catch((error) => {
    if (error.status !== 401) {
      loginError.textContent = error.message;
    }
    contactView.classList.remove("hidden");
    appView.classList.add("hidden");
  });
