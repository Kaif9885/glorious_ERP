const mentorLoginPanel = document.querySelector("#mentor-login");
const mentorDashboard = document.querySelector("#mentor-dashboard");
const mentorClassSelect = document.querySelector("#mentor-class-select");
const mentorStudentsClassSelect = document.querySelector("#mentor-students-class-select");
const mentorHistoryClassSelect = document.querySelector("#mentor-history-class-select");
const mentorStudentTable = document.querySelector("#mentor-students-table");
const mentorRosterTable = document.querySelector("#mentor-roster-table");
const mentorStudentForm = document.querySelector("#mentor-student-form");
const mentorStudentError = document.querySelector("#mentor-student-error");
const mentorAttendanceError = document.querySelector("#mentor-attendance-error");
const mentorMessage = document.querySelector("#mentor-message");
const mentorRosterError = document.querySelector("#mentor-roster-error");
const mentorRosterMessage = document.querySelector("#mentor-roster-message");
const teacherAttendanceError = document.querySelector("#teacher-attendance-error");
const teacherAttendanceStatus = document.querySelector("#teacher-attendance-status");
const schoolClasses = [
  { value: -2, label: "Nursery" }, { value: -1, label: "LKG" }, { value: 0, label: "UKG" },
  ...Array.from({ length: 10 }, (_, index) => ({ value: index + 1, label: `Class ${index + 1}` }))
];
let currentTeacherReferrals = [];
let editingReferralId = null;
let currentMentorStudents = [];
let editingStudentUserId = null;
let currentTeacherResignations = [];
let resignationMinimumDate = "";
let currentTeacher = null;
let currentSchoolDate = "";
let currentClassStudentCounts = new Map();
let editingResignationId = null;
let parentSelectedTeacherPage = null;

async function request(url, options = {}) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 30000);
  let response;
  try {
    response = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...options,
      signal: controller.signal
    });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("The school server did not respond in time. Please refresh and try again.");
    }
    throw new Error("Could not connect to the school server. Check your connection and try again.");
  } finally {
    window.clearTimeout(timeoutId);
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("The school server returned an invalid response. Refresh the page and try again.");
  }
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
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC"
  });
}

function formatAttendanceTime(value) {
  return value
    ? new Date(value).toLocaleTimeString("en-IN", {
        hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata"
      })
    : "—";
}

function formatAttendanceDuration(checkIn, checkOut) {
  if (!checkIn || !checkOut) return "";
  const totalMinutes = Math.max(0, Math.floor((Date.parse(checkOut) - Date.parse(checkIn)) / 60000));
  return `${Math.floor(totalMinutes / 60)} hr ${totalMinutes % 60} min`;
}

async function loadTeacherAttendance({ clearError = true } = {}) {
  if (clearError) {
    teacherAttendanceError.textContent = "";
  }
  const [attendanceRes, meRes] = await Promise.all([
    request("/api/mentor/attendance/my"),
    currentTeacher ? Promise.resolve({ teacher: currentTeacher }) : request("/api/mentor/me")
  ]);
  const { todayRecord, today } = attendanceRes;
  const { teacher } = meRes;
  if (!currentTeacher && teacher) {
    currentTeacher = teacher;
  }
  const checkInButton = document.querySelector("#teacher-check-in");
  const checkOutButton = document.querySelector("#teacher-check-out");
  const dayAndDate = new Date(`${today}T00:00:00Z`).toLocaleDateString("en-IN", {
    weekday: "long", day: "2-digit", month: "short", year: "numeric", timeZone: "UTC"
  });
  const weekday = dayAndDate.split(",")[0];
  const dateLabel = dayAndDate.slice(dayAndDate.indexOf(",") + 1).trim();
  document.querySelector("#teacher-attendance-details").innerHTML = `
    <table>
      <thead><tr><th>Teacher Name</th><th>Teacher ID</th><th>Day</th><th>Date</th><th>Login Time</th><th>Logout Time</th><th>Total Time</th></tr></thead>
      <tbody><tr>
        <td>${escapeHtml(teacher.fullName)}</td>
        <td>${escapeHtml(teacher.teacherId)}</td>
        <td>${escapeHtml(weekday)}</td>
        <td>${escapeHtml(dateLabel)}</td>
        <td>${formatAttendanceTime(todayRecord?.checkIn)}</td>
        <td>${formatAttendanceTime(todayRecord?.checkOut)}</td>
        <td>${todayRecord ? (formatAttendanceDuration(todayRecord.checkIn, todayRecord.checkOut) || "In progress") : "—"}</td>
      </tr></tbody>
    </table>`;
  if (!todayRecord) {
    teacherAttendanceStatus.textContent = "Login has not been recorded yet today.";
  } else if (todayRecord.checkOut) {
    teacherAttendanceStatus.textContent = "Today's attendance is complete.";
  } else {
    teacherAttendanceStatus.textContent = "Today's login is recorded. Click Logout below when leaving.";
  }
  document.querySelector("#teacher-attendance-duration").textContent = todayRecord?.checkOut
    ? `Total working time: ${formatAttendanceDuration(todayRecord.checkIn, todayRecord.checkOut)}`
    : todayRecord ? "Total working time will appear here after logout." : "";
  checkInButton.disabled = Boolean(todayRecord);
  checkOutButton.disabled = !todayRecord || Boolean(todayRecord.checkOut);
  checkInButton.textContent = todayRecord ? "Logged in" : "Login";
  checkOutButton.textContent = todayRecord?.checkOut ? "Logged out" : "Logout";
}

async function loadMyAttendance() {
  const from = document.querySelector("#teacher-attendance-from").value;
  const to = document.querySelector("#teacher-attendance-to").value;
  if (!from || !to) throw new Error("Select both FROM and To dates.");
  if (from > to) throw new Error("FROM date cannot be after To date.");
  const { records } = await request(
    `/api/mentor/attendance/my?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
  );
  document.querySelector("#teacher-attendance-history").innerHTML = records.length
    ? `<table>
        <thead><tr><th>Date</th><th>Status</th><th>Check-in</th><th>Check-out</th></tr></thead>
        <tbody>${records.map((record) => `
          <tr>
            <td>${escapeHtml(record.date)}</td>
            <td>${escapeHtml(record.status)}</td>
            <td>${escapeHtml(formatAttendanceTime(record.checkIn))}</td>
            <td>${escapeHtml(formatAttendanceTime(record.checkOut))}</td>
          </tr>`).join("")}</tbody>
      </table>`
    : '<div class="table-empty">No attendance records found for this date range.</div>';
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

function renderReferrals(referrals) {
  return referrals.length
    ? `<table>
        <thead><tr><th>Referral person</th><th>Student</th><th>Class</th><th>Mobile</th><th>Area</th><th>Status</th><th>Reward</th><th>Date</th><th></th></tr></thead>
        <tbody>${referrals.map((item) => `
          <tr>
            <td>${escapeHtml(item.name)}</td>
            <td>${escapeHtml(item.studentName || "—")}</td>
            <td>${escapeHtml(item.className || "—")}</td>
            <td>${escapeHtml(item.mobileNumber)}</td>
            <td>${escapeHtml(item.area || "—")}</td>
            <td><span class="status-pill ${rewardStatusClass(item.rewardStatus)}">${escapeHtml(formatRewardStatus(item.rewardStatus))}</span></td>
            <td>${item.rewardAmount > 0 ? escapeHtml(formatSalary(item.rewardAmount)) : "—"}</td>
            <td>${escapeHtml(item.createdAt.slice(0, 10))}</td>
            <td class="table-actions">
              ${item.rewardStatus === "pending"
                ? `<button class="edit-button" type="button" data-edit-referral="${item.id}">Edit</button>
                   <button class="delete-button" type="button" data-delete-referral="${item.id}">Delete</button>`
                : `<span class="muted">${escapeHtml(item.rewardNotes || "Reviewed")}</span>`}
            </td>
          </tr>`).join("")}</tbody>
      </table>`
    : '<div class="table-empty">No referrals submitted yet.</div>';
}

function renderResignations(resignations) {
  return resignations.length
    ? `<table>
        <thead><tr><th>Notice date</th><th>Last working date</th><th>Notice days</th><th>Reason</th><th>Status</th><th>MD</th><th>Principal</th><th>Director</th><th></th></tr></thead>
        <tbody>${resignations.map((item) => `
          <tr>
            <td>${escapeHtml(item.noticeDate)}</td>
            <td>${escapeHtml(item.lastWorkingDate)}</td>
            <td>${item.noticePeriodDays}</td>
            <td>${escapeHtml(item.reason)}</td>
            <td>${escapeHtml(formatRequestStatus(item.status))}</td>
            <td>${escapeHtml(formatApprovalStep(item.mdStatus))}</td>
            <td>${escapeHtml(formatApprovalStep(item.principalStatus))}</td>
            <td>${escapeHtml(formatApprovalStep(item.directorStatus))}</td>
            <td class="table-actions">
              ${item.status === "pending_md" && !item.mdStatus && !item.principalStatus && !item.directorStatus
                ? `<button class="edit-button" type="button" data-edit-resignation="${item.id}">Edit</button>
                   <button class="delete-button" type="button" data-delete-resignation="${item.id}">Delete</button>`
                : ""}
            </td>
          </tr>`).join("")}</tbody>
      </table>`
    : '<div class="table-empty">No resignation requests found yet.</div>';
}

let currentTeacherLeaveRequests = [];
let editingLeaveId = null;

function formatLeaveStatus(status) {
  return {
    pending_md: "Pending Managing Director",
    pending_principal: "Pending Principal",
    pending_director: "Pending Director",
    approved: "Approved",
    rejected: "Rejected"
  }[status] || status || "Pending";
}

function formatLeaveApproval(status) {
  if (status === "approved") return "Approved";
  if (status === "rejected") return "Rejected";
  return "Pending";
}

function renderTeacherLeaveRequests(requests) {
  return requests.length
    ? `<table>
        <thead><tr><th>From</th><th>To</th><th>Reason</th><th>Status</th><th>MD</th><th>Principal</th><th>Director</th><th></th></tr></thead>
        <tbody>${requests.map((item) => `
          <tr>
            <td>${escapeHtml(formatDate(item.fromDate))}</td>
            <td>${escapeHtml(formatDate(item.toDate))}</td>
            <td>${escapeHtml(item.reason)}</td>
            <td>${escapeHtml(formatLeaveStatus(item.status))}</td>
            <td>${escapeHtml(formatLeaveApproval(item.mdStatus))}</td>
            <td>${escapeHtml(formatLeaveApproval(item.principalStatus))}</td>
            <td>${escapeHtml(formatLeaveApproval(item.directorStatus))}</td>
            <td class="table-actions">
              ${item.status === "pending_md" && !item.mdStatus && !item.principalStatus && !item.directorStatus
                ? `<button class="edit-button" type="button" data-edit-leave="${item.id}">Edit</button>
                   <button class="delete-button" type="button" data-cancel-leave="${item.id}">Cancel</button>`
                : ""}
            </td>
          </tr>`).join("")}</tbody>
      </table>`
    : '<div class="table-empty">No leave applications found yet.</div>';
}

async function loadLeaveData() {
  const leaveList = document.querySelector("#teacher-leave-list");
  leaveList.innerHTML = '<div class="table-empty">Loading leave applications...</div>';
  const { requests, summary } = await request("/api/mentor/leave-requests");
  currentTeacherLeaveRequests = requests;
  document.querySelector("#teacher-leave-pending-count").textContent = summary.pending;
  document.querySelector("#teacher-leave-approved-count").textContent = summary.approved;
  document.querySelector("#teacher-leave-rejected-count").textContent = summary.rejected;
  leaveList.innerHTML = renderTeacherLeaveRequests(requests);
}
async function loadReferrals() {
  const { referrals, summary } = await request("/api/mentor/referrals");
  currentTeacherReferrals = referrals;
  const totalEl = document.querySelector("#teacher-referral-total");
  const rewardedEl = document.querySelector("#teacher-referral-rewarded");
  const amountEl = document.querySelector("#teacher-referral-amount");
  if (totalEl) totalEl.textContent = summary?.total ?? referrals.length;
  if (rewardedEl) rewardedEl.textContent = summary?.rewardedCount ?? 0;
  if (amountEl) amountEl.textContent = formatSalary(summary?.totalRewardAmount ?? 0);
  document.querySelector("#teacher-referral-list").innerHTML = renderReferrals(referrals);
}

function addDaysToDate(dateValue, numberOfDays) {
  const date = new Date(`${dateValue}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + numberOfDays);
  return date.toISOString().slice(0, 10);
}

async function loadResignations() {
  const { resignations, today } = await request("/api/mentor/resignations");
  currentTeacherResignations = resignations;
  resignationMinimumDate = addDaysToDate(today, 30);
  document.querySelector("#teacher-resignation-notice").textContent =
    `Notice date: ${today}. Last working date must be at least 30 days later.`;
  const lastWorkingDate = document.querySelector("#teacher-resignation-last-date");
  lastWorkingDate.min = resignationMinimumDate;
  if (!lastWorkingDate.value || lastWorkingDate.value < resignationMinimumDate) {
    lastWorkingDate.value = resignationMinimumDate;
  }
  document.querySelector("#teacher-resignation-list").innerHTML = renderResignations(resignations);
}

function formatSalary(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0
  }).format(Number(value));
}

async function loadTeacherProfile() {
  const errorElement = document.querySelector("#teacher-profile-error");
  const detailsContainer = document.querySelector("#teacher-profile-details");
  if (errorElement) errorElement.textContent = "";
  const { teacher } = await request("/api/mentor/me");
  if (!detailsContainer) return;
  const mentorClasses = teacher.mentorClasses?.length
    ? teacher.mentorClasses.map((classNumber) => classLabel(classNumber)).join(", ")
    : "None assigned";
  const rows = [
    ["Full Name", teacher.fullName || "—"],
    ["Teacher ID", teacher.teacherId || "—"],
    ["Subject", teacher.subject || "Not set"],
    ["Class Teacher", teacher.classTeacher || "Not set"],
    ["Mobile Number", teacher.phone || "Not set"],
    ["Salary", formatSalary(teacher.salary)],
    ["Assigned Mentor Classes", mentorClasses],
    ["School Code", teacher.schoolCode || "—"]
  ];
  detailsContainer.innerHTML = rows.map(([label, value]) => `
    <div class="profile-detail-item">
      <dt>${escapeHtml(label)}</dt>
      <dd>${escapeHtml(value)}</dd>
    </div>
  `).join("");
}

function classLabel(value) {
  const found = schoolClasses.find((item) => String(item.value) === String(value));
  return found?.label || `Class ${value}`;
}

function buildStudentClassOptions(classes) {
  if (!Array.isArray(classes) || classes.length === 0) {
    return '<option value="" selected disabled>No mentor class assigned</option>';
  }
  return classes.map((item, index) => {
    const classNum = Number(item.classNumber);
    return `<option value="${classNum}" ${index === 0 ? "selected" : ""}>${escapeHtml(classLabel(classNum))}</option>`;
  }).join("");
}

function updateSelectedClassStudentCount(classNumber = mentorStudentsClassSelect?.value) {
  const countElement = document.querySelector("#mentor-selected-class-student-count");
  if (countElement) countElement.textContent = currentClassStudentCounts.get(String(classNumber)) ?? 0;
}

async function loadTeacherNotices() {
  const errorElement = document.querySelector("#teacher-notices-error");
  if (errorElement) errorElement.textContent = "";
  const { notices } = await request("/api/mentor/notices");
  const container = document.querySelector("#teacher-notice-list");
  if (!container) return;
  container.innerHTML = notices.length
    ? notices.map((notice) => `
        <article class="notice-card">
          <h3>${escapeHtml(notice.title)} <span class="notice-date">${escapeHtml(String(notice.createdAt || "").slice(0, 10))}</span></h3>
          <p>${escapeHtml(notice.message)}</p>
        </article>
      `).join("")
    : '<div class="empty-state">No notices have been published yet.</div>';
}

function setTeacherPage(rawPageName) {
  let pageName = rawPageName;
  if (["my-leave-balance", "leave-request"].includes(rawPageName)) {
    pageName = "leave";
  } else if (rawPageName === "mentor") {
    pageName = "mentor-add-attendance";
  } else if (rawPageName === "mentor-students") {
    pageName = "mentor-student-list";
  }
  const allowedPages = new Set([
    "teacher-attendance", "my-attendance", "leave", "referral", "resignation",
    "mentor-student-list", "mentor-add-attendance", "mentor-student-attendance",
    "notices", "profile"
  ]);
  if (!allowedPages.has(pageName)) return;
  const pageId = `${pageName}-page`;
  document.querySelectorAll(".teacher-page").forEach((page) => {
    page.classList.toggle("hidden", page.id !== pageId);
  });
  document.querySelectorAll("[data-teacher-page]").forEach((button) => {
    const active = button.dataset.teacherPage === pageName;
    button.classList.toggle("active", active);
  });

  const teacherSectionPages = new Set(["teacher-attendance", "my-attendance", "leave", "referral", "resignation"]);
  const studentSectionPages = new Set(["mentor-student-list", "mentor-add-attendance", "mentor-student-attendance"]);

  const attendancePage = teacherSectionPages.has(pageName);
  const attendanceGroup = document.querySelector("#teacher-attendance-group-toggle");
  const attendanceSubnav = document.querySelector("#teacher-attendance-subnav");
  attendanceGroup.classList.toggle("active", attendancePage);
  attendanceSubnav.classList.toggle("hidden", !attendancePage);
  attendanceGroup.setAttribute("aria-expanded", String(attendancePage));

  const studentPage = studentSectionPages.has(pageName);
  const studentGroup = document.querySelector("#student-group-toggle");
  const studentSubnav = document.querySelector("#student-subnav");
  if (studentGroup && studentSubnav) {
    studentGroup.classList.toggle("active", studentPage);
    studentSubnav.classList.toggle("hidden", !studentPage);
    studentGroup.setAttribute("aria-expanded", String(studentPage));
  }

  const loaders = {
    "teacher-attendance": loadTeacherAttendance,
    "my-attendance": loadMyAttendance,
    leave: loadLeaveData,
    referral: loadReferrals,
    resignation: loadResignations,
    "mentor-student-list": loadStudentListOnly,
    "mentor-add-attendance": loadStudents,
    "mentor-student-attendance": loadStudentHistoryPage,
    notices: loadTeacherNotices,
    profile: loadTeacherProfile
  };
  const errors = {
    "teacher-attendance": teacherAttendanceError,
    "my-attendance": document.querySelector("#my-attendance-error"),
    leave: document.querySelector("#teacher-leave-page-error"),
    referral: document.querySelector("#teacher-referral-error"),
    resignation: document.querySelector("#teacher-resignation-error"),
    "mentor-student-list": mentorRosterError,
    "mentor-add-attendance": mentorAttendanceError,
    "mentor-student-attendance": document.querySelector("#mentor-history-error"),
    notices: document.querySelector("#teacher-notices-error"),
    profile: document.querySelector("#teacher-profile-error")
  };
  if (errors[pageName]) errors[pageName].textContent = "";
  Promise.resolve(loaders[pageName]?.()).catch((error) => {
    if (errors[pageName]) {
      errors[pageName].textContent = error.message;
    } else {
      document.querySelector("#teacher-dashboard-error").textContent = error.message;
    }
  });
}

function getCurrentBrowserLocation(actionLabel) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error(`Location is not supported by this browser. Teacher ${actionLabel} requires GPS location access.`));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy
        });
      },
      (geoError) => {
        const messageByCode = {
          1: `Location permission was denied. Allow location access in your browser to ${actionLabel}.`,
          2: `Your current location could not be determined. Enable GPS/location services and try again.`,
          3: `Location lookup timed out. Please try again.`
        };
        reject(new Error(messageByCode[geoError.code] || `Location access is required for ${actionLabel}.`));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });
}

async function submitTeacherAttendance(action, button) {
  teacherAttendanceError.textContent = "";
  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = "Checking location...";
  try {
    const location = await getCurrentBrowserLocation(action === "check-in" ? "check-in" : "check-out");
    const result = await request(`/api/mentor/attendance/${action}`, {
      method: "POST",
      body: JSON.stringify({ location })
    });
    teacherAttendanceStatus.textContent = result.message;
    await loadTeacherAttendance();
  } catch (error) {
    button.textContent = originalLabel;
    await loadTeacherAttendance({ clearError: false }).catch(() => {});
    teacherAttendanceError.textContent = error.message;
  }
}

async function submitTeacherForm(event, endpoint, errorSelector, messageSelector, refresh) {
  event.preventDefault();
  const form = event.currentTarget;
  const errorElement = document.querySelector(errorSelector);
  const messageElement = document.querySelector(messageSelector);
  errorElement.textContent = "";
  messageElement.textContent = "";
  try {
    const result = await request(endpoint, {
      method: "POST",
      body: JSON.stringify(Object.fromEntries(new FormData(form)))
    });
    form.reset();
    if (refresh) await refresh();
    messageElement.textContent = result.message;
  } catch (error) {
    errorElement.textContent = error.message;
  }
}

async function fetchClassStudents() {
  const classNumber =
    mentorClassSelect.value ||
    mentorStudentsClassSelect?.value ||
    mentorHistoryClassSelect?.value;
  if (!classNumber) return { classNumber: "", students: [], today: "" };
  const selectedDate = document.querySelector("#mentor-attendance-date")?.value;
  return request(`/api/mentor/classes/${encodeURIComponent(classNumber)}/students?date=${encodeURIComponent(selectedDate || "")}`);
}

function syncClassSelectors(nextValue) {
  if (mentorClassSelect) mentorClassSelect.value = nextValue;
  if (mentorStudentsClassSelect) mentorStudentsClassSelect.value = nextValue;
  if (mentorHistoryClassSelect) mentorHistoryClassSelect.value = nextValue;
}

async function loadStudents() {
  mentorAttendanceError.textContent = "";
  mentorMessage.textContent = "";
  const classNumber =
    mentorClassSelect.value ||
    mentorStudentsClassSelect?.value ||
    mentorHistoryClassSelect?.value;
  if (!classNumber) {
    mentorStudentTable.innerHTML = '<div class="table-empty">No class is assigned to this teacher yet.</div>';
    return;
  }
  syncClassSelectors(classNumber);
  mentorStudentTable.innerHTML = '<div class="table-empty">Loading students...</div>';

  const { students } = await fetchClassStudents();
  mentorStudentTable.innerHTML = students.length
    ? `<table>
        <thead><tr><th>Student name</th><th>Student ID</th><th>Roll number</th><th>Present</th></tr></thead>
        <tbody>${students.map((student) => `
          <tr>
            <td>${escapeHtml(student.firstName)}</td>
            <td>${escapeHtml(student.studentId)}</td>
            <td>${escapeHtml(student.rollNumber)}</td>
            <td>
              <input type="checkbox" data-student-attendance="${student.userId}"
                ${student.attendanceStatus === "Present" ? "checked" : ""}
                aria-label="Mark ${escapeHtml(student.firstName)} present">
            </td>
          </tr>`).join("")}</tbody>
      </table>`
    : '<div class="table-empty">No students have been added to this class yet.</div>';
}

function renderMentorStudentList() {
  if (!mentorRosterTable) return;
  const revealAllButton = document.querySelector("#mentor-show-all-passwords");
  if (revealAllButton) revealAllButton.textContent = "Show all passwords";
  const query = (document.querySelector("#mentor-student-search")?.value || "").trim().toLowerCase();
  const filtered = query
    ? currentMentorStudents.filter((student) =>
        `${student.firstName || ""} ${student.studentId || ""} ${student.rollNumber || ""} ${student.mobile || ""}`
          .toLowerCase()
          .includes(query)
      )
    : currentMentorStudents;

  mentorRosterTable.innerHTML = filtered.length
    ? `<table>
        <thead><tr><th>Student name</th><th>Class</th><th>Roll number</th><th>Mobile number</th><th>Area</th><th>Student ID</th><th>Password</th><th></th></tr></thead>
        <tbody>${filtered.map((student) => `
          <tr>
            <td>${escapeHtml(student.firstName)}</td>
            <td>${escapeHtml(classLabel(student.classNumber ?? mentorStudentsClassSelect.value))}</td>
            <td>${escapeHtml(student.rollNumber)}</td>
            <td>${escapeHtml(student.mobile || "—")}</td>
            <td>${escapeHtml(student.area || "—")}</td>
            <td>${escapeHtml(student.studentId)}</td>
            <td>${student.passwordAvailable
              ? `<button class="edit-button" type="button" data-reveal-mentor-password="${student.userId}">View</button> <span hidden data-revealed-password></span>`
              : '<span>Reset required</span>'}</td>
            <td>
              <button class="edit-button" type="button" data-edit-student="${student.userId}">Edit</button>
            </td>
          </tr>`).join("")}</tbody>
      </table>`
    : `<div class="table-empty">${
        currentMentorStudents.length
          ? "No students match your search."
          : "No students have been added to this class yet."
      }</div>`;
}

async function loadStudentListOnly() {
  if (mentorRosterError) mentorRosterError.textContent = "";
  if (mentorRosterMessage) mentorRosterMessage.textContent = "";
  const classNumber = mentorStudentsClassSelect?.value || mentorClassSelect.value;
  if (!classNumber) {
    currentMentorStudents = [];
    if (mentorRosterTable) mentorRosterTable.innerHTML = '<div class="table-empty">No class is assigned to this teacher yet.</div>';
    return;
  }
  const { students } = await fetchClassStudents();
  currentMentorStudents = students;
  renderMentorStudentList();
}

async function loadStudentHistoryPage() {
  const classNumber = mentorHistoryClassSelect?.value || mentorClassSelect.value;
  if (!classNumber) {
    await loadMentorAttendanceHistory([]);
    return;
  }
  const { students } = await fetchClassStudents();
  await loadMentorAttendanceHistory(students);
}

async function loadMentorAttendanceHistory(classStudents = null) {
  const historyError = document.querySelector("#mentor-history-error");
  const historyFromInput = document.querySelector("#mentor-history-from");
  const historyToInput = document.querySelector("#mentor-history-to");
  const historyStudentSelect = document.querySelector("#mentor-history-student");
  const summaryContainer = document.querySelector("#mentor-history-summary");
  const tableContainer = document.querySelector("#mentor-history-table");
  if (!historyFromInput || !historyToInput || !historyStudentSelect || !summaryContainer || !tableContainer) return;

  historyError.textContent = "";
  const classNumber = mentorHistoryClassSelect?.value || mentorClassSelect.value;
  if (!classNumber) {
    summaryContainer.innerHTML = '<div class="table-empty">No class assigned.</div>';
    tableContainer.innerHTML = "";
    return;
  }

  const today = currentSchoolDate || new Date().toISOString().slice(0, 10);
  if (!historyFromInput.value) historyFromInput.value = `${today.slice(0, 8)}01`;
  if (!historyToInput.value) historyToInput.value = today;

  if (Array.isArray(classStudents)) {
    const previousValue = historyStudentSelect.value || "all";
    historyStudentSelect.innerHTML = [
      '<option value="all">All students</option><option value="particular">Particular student</option>',
      ...classStudents.map(
        (st) => `<option value="${st.userId}" data-student-id="${escapeHtml(st.studentId)}">${escapeHtml(st.firstName)} (${escapeHtml(st.studentId)})</option>`
      )
    ].join("");
    const datalist = document.querySelector("#mentor-history-student-options");
    if (datalist) datalist.innerHTML = classStudents.map((st) =>
      `<option value="${escapeHtml(st.firstName)} (${escapeHtml(st.studentId)})"></option>`
    ).join("");
    if ([...historyStudentSelect.options].some((o) => o.value === previousValue)) {
      historyStudentSelect.value = previousValue;
    }
  }

  try {
    const studentUserId = historyStudentSelect.value || "all";
    const search = document.querySelector("#mentor-history-student-search");
    const searchText = search?.value.trim().toLowerCase() || "";
    if (studentUserId === "particular") {
      const candidates = [...historyStudentSelect.options].filter((option) => option.dataset.studentId);
      const match = candidates.find((option) => option.textContent.toLowerCase() === searchText);
      if (!searchText || !match) throw new Error("Search and choose a student from this class first.");
      match.selected = true;
    }
    if (historyFromInput.value > historyToInput.value) throw new Error("From date must be on or before To date.");
    const selectedStudentId = historyStudentSelect.value === "particular" ? "all" : historyStudentSelect.value;
    const data = await request(
      `/api/mentor/classes/${encodeURIComponent(classNumber)}/attendance-history?fromDate=${encodeURIComponent(historyFromInput.value)}&toDate=${encodeURIComponent(historyToInput.value)}&studentUserId=${encodeURIComponent(selectedStudentId)}`
    );

    document.querySelector("#mentor-history-present").textContent = data.totals?.present ?? 0;
    document.querySelector("#mentor-history-absent").textContent = data.totals?.absent ?? 0;
    document.querySelector("#mentor-history-marked").textContent = data.totals?.marked ?? 0;

    summaryContainer.innerHTML = data.summary?.length
      ? `<table>
          <thead><tr><th>Student</th><th>Student ID</th><th>Roll</th><th>Present</th><th>Absent</th><th>Marked</th><th>Attendance %</th></tr></thead>
          <tbody>${data.summary.map((row) => `
            <tr>
              <td>${escapeHtml(row.firstName)}</td>
              <td>${escapeHtml(row.studentId)}</td>
              <td>${escapeHtml(row.rollNumber)}</td>
              <td>${row.present}</td>
              <td>${row.absent}</td>
              <td>${row.marked}</td>
              <td>${row.percentage}%</td>
            </tr>`).join("")}</tbody>
        </table>`
      : '<div class="table-empty">No student summary available.</div>';

    tableContainer.innerHTML = data.records?.length
      ? `<table>
          <thead><tr><th>Date</th><th>Roll</th><th>Student ID</th><th>Student</th><th>Status</th></tr></thead>
          <tbody>${data.records.map((rec) => `
            <tr>
              <td>${escapeHtml(formatDate(rec.date))}</td>
              <td>${escapeHtml(rec.rollNumber)}</td>
              <td>${escapeHtml(rec.studentId)}</td>
              <td>${escapeHtml(rec.firstName)}</td>
              <td><span class="status-pill ${rec.status === "Present" ? "present" : ""}">${escapeHtml(rec.status)}</span></td>
            </tr>`).join("")}</tbody>
        </table>`
      : '<div class="table-empty">No student attendance has been marked in this date range.</div>';
  } catch (error) {
    historyError.textContent = error.message;
  }
}

async function loadMentor({ teacher, today }) {
  currentTeacher = teacher;
  currentSchoolDate = today;
  const welcomeElement = document.querySelector("#teacher-welcome");
  if (welcomeElement) {
    const displayName = String(teacher.fullName || "").trim() || "Teacher";
    const displayId = String(teacher.teacherId || "").trim();
    welcomeElement.innerHTML = displayId
      ? `Welcome <strong class="sidebar-welcome-name">${escapeHtml(displayName)}</strong> <span class="sidebar-welcome-id">[${escapeHtml(displayId)}]</span>`
      : `Welcome <strong class="sidebar-welcome-name">${escapeHtml(displayName)}</strong>`;
    welcomeElement.classList.remove("hidden");
  }
  const profileElement = document.querySelector("#mentor-profile");
  if (profileElement) {
    profileElement.textContent = `${teacher.fullName} · Teacher ID: ${teacher.teacherId}`;
  }
  document.querySelector("#mentor-attendance-date").value = today;
  mentorLoginPanel.classList.add("hidden");
  mentorDashboard.classList.remove("hidden");
  document.querySelector("#teacher-attendance-from").value = today;
  document.querySelector("#teacher-attendance-to").value = today;
  const embedded = new URLSearchParams(window.location.search).get("embed") === "1";
  if (embedded) document.body.classList.add("embedded-role-portal");
  const requestedPage = new URLSearchParams(window.location.search).get("page");
  let initialPage = parentSelectedTeacherPage || requestedPage;
  if (["my-leave-balance", "leave-request"].includes(initialPage)) initialPage = "leave";
  if (initialPage === "mentor") initialPage = "mentor-add-attendance";
  if (initialPage === "mentor-students") initialPage = "mentor-student-list";
  setTeacherPage([
    "profile", "teacher-attendance", "my-attendance", "leave", "referral", "resignation",
    "mentor-student-list", "mentor-add-attendance", "mentor-student-attendance",
    "notices"
  ].includes(initialPage)
    ? initialPage
    : "profile");

  try {
    const { classes } = await request("/api/mentor/classes");
    currentClassStudentCounts = new Map(classes.map((item) => [String(item.classNumber), Number(item.studentCount) || 0]));
    const optionsMarkup = buildStudentClassOptions(classes);
    mentorClassSelect.innerHTML = optionsMarkup;
    document.querySelector("#mentor-student-class").innerHTML = buildStudentClassOptions(classes);
    mentorClassSelect.disabled = classes.length === 0;
    if (mentorStudentsClassSelect) {
      mentorStudentsClassSelect.innerHTML = optionsMarkup;
      mentorStudentsClassSelect.disabled = classes.length === 0;
    }
    if (mentorHistoryClassSelect) {
      mentorHistoryClassSelect.innerHTML = optionsMarkup;
      mentorHistoryClassSelect.disabled = classes.length === 0;
    }
    updateSelectedClassStudentCount();
    mentorStudentForm.querySelectorAll("input, select, button:not(#cancel-add-student-button)").forEach((input) => {
      input.disabled = classes.length === 0;
    });
    const addStudentButton = document.querySelector("#add-student-button");
    if (addStudentButton) addStudentButton.disabled = classes.length === 0;
    document.querySelector("#save-student-attendance").disabled = classes.length === 0;
    if (initialPage === "mentor-add-attendance") await loadStudents();
    else if (initialPage === "mentor-student-list") await loadStudentListOnly();
    else if (initialPage === "mentor-student-attendance") await loadStudentHistoryPage();
  } catch (error) {
    document.querySelector("#teacher-dashboard-error").textContent = `Some student tools could not load: ${error.message}`;
    mentorClassSelect.innerHTML = '<option value="">Classes unavailable</option>';
    mentorClassSelect.disabled = true;
    if (mentorStudentsClassSelect) mentorStudentsClassSelect.disabled = true;
    if (mentorHistoryClassSelect) mentorHistoryClassSelect.disabled = true;
    mentorStudentForm.querySelectorAll("input, select, button:not(#cancel-add-student-button)").forEach((input) => {
      input.disabled = true;
    });
    document.querySelector("#add-student-button").disabled = true;
    document.querySelector("#save-student-attendance").disabled = true;
  }
}

document.querySelector("#mentor-history-filter")?.addEventListener("submit", (event) => {
  event.preventDefault();
  loadMentorAttendanceHistory();
});

document.querySelector("#mentor-history-student")?.addEventListener("change", (event) => {
  const search = document.querySelector("#mentor-history-student-search");
  const label = document.querySelector("#mentor-history-search-label");
  const needsSearch = event.target.value === "particular";
  search?.classList.toggle("hidden", !needsSearch);
  label?.classList.toggle("hidden", !needsSearch);
  if (needsSearch) search?.focus();
});

document.querySelector("#mentor-attendance-date")?.addEventListener("change", () => {
  loadStudents().catch((error) => { mentorAttendanceError.textContent = error.message; });
});

mentorClassSelect.addEventListener("change", () => {
  syncClassSelectors(mentorClassSelect.value);
  const historyStudentSelect = document.querySelector("#mentor-history-student");
  if (historyStudentSelect) historyStudentSelect.value = "all";
  loadStudents().catch((error) => {
    mentorAttendanceError.textContent = error.message;
  });
});

mentorStudentsClassSelect?.addEventListener("change", () => {
  syncClassSelectors(mentorStudentsClassSelect.value);
  updateSelectedClassStudentCount(mentorStudentsClassSelect.value);
  const historyStudentSelect = document.querySelector("#mentor-history-student");
  if (historyStudentSelect) historyStudentSelect.value = "all";
  loadStudentListOnly().catch((error) => {
    if (mentorRosterError) mentorRosterError.textContent = error.message;
  });
});

mentorHistoryClassSelect?.addEventListener("change", () => {
  syncClassSelectors(mentorHistoryClassSelect.value);
  const historyStudentSelect = document.querySelector("#mentor-history-student");
  if (historyStudentSelect) historyStudentSelect.value = "all";
  loadStudentHistoryPage().catch((error) => {
    const historyError = document.querySelector("#mentor-history-error");
    if (historyError) historyError.textContent = error.message;
  });
});

function openStudentModal(student = null) {
  const modal = document.querySelector("#mentor-student-modal");
  const titleEl = document.querySelector("#mentor-student-modal-title");
  const submitBtn = document.querySelector("#mentor-student-submit-button");
  mentorStudentForm.reset();
  mentorStudentError.textContent = "";

  if (student) {
    editingStudentUserId = student.userId;
    if (titleEl) titleEl.textContent = "Edit student";
    if (submitBtn) submitBtn.textContent = "Save changes";
    document.querySelector("#mentor-student-id-field").hidden = false;
    const pwField = document.querySelector("#mentor-student-password-field");
    if (pwField) pwField.hidden = true;
    document.querySelector("#mentor-student-name").value = student.firstName || "";
    document.querySelector("#mentor-student-class").value = student.classNumber ?? mentorStudentsClassSelect?.value ?? "";
    document.querySelector("#mentor-student-id").value = student.studentId || "";
    document.querySelector("#mentor-student-roll").value = student.rollNumber || "";
    document.querySelector("#mentor-student-mobile").value = student.mobile || "";
    const areaInput = document.querySelector("#mentor-student-area");
    if (areaInput) areaInput.value = student.area || "";
  } else {
    editingStudentUserId = null;
    if (titleEl) titleEl.textContent = "Add student";
    if (submitBtn) submitBtn.textContent = "Add student";
    document.querySelector("#mentor-student-id-field").hidden = true;
    const pwField = document.querySelector("#mentor-student-password-field");
    if (pwField) pwField.hidden = false;
    const pwInput = document.querySelector("#mentor-student-password");
    if (pwInput) pwInput.value = "";
    const areaInput = document.querySelector("#mentor-student-area");
    if (areaInput) areaInput.value = "";
    document.querySelector("#mentor-student-class").value = mentorStudentsClassSelect?.value || mentorClassSelect.value;
  }

  modal.classList.remove("hidden");
  document.querySelector("#mentor-student-name").focus();
}

function closeStudentModal() {
  editingStudentUserId = null;
  document.querySelector("#mentor-student-modal").classList.add("hidden");
}

document.querySelector("#add-student-button")?.addEventListener("click", () => openStudentModal(null));
document.querySelector("#cancel-add-student-button")?.addEventListener("click", closeStudentModal);
document.querySelector("#mentor-student-search")?.addEventListener("input", renderMentorStudentList);

document.querySelector("#mentor-show-all-passwords")?.addEventListener("click", async (event) => {
  const toggle = event.currentTarget;
  const buttons = [...(mentorRosterTable?.querySelectorAll("[data-reveal-mentor-password]") || [])];
  const shouldHide = buttons.length > 0 && buttons.every((button) => button.dataset.revealed === "true");
  if (shouldHide) {
    buttons.forEach((button) => {
      button.dataset.revealed = "false";
      button.textContent = "View";
      const output = button.parentElement.querySelector("[data-revealed-password]");
      output.textContent = "";
      output.hidden = true;
    });
    toggle.textContent = "Show all passwords";
    return;
  }

  toggle.disabled = true;
  toggle.textContent = "Loading passwords...";
  try {
    await Promise.all(buttons.map(async (button) => {
      const { password } = await request(
        `/api/mentor/students/${encodeURIComponent(button.dataset.revealMentorPassword)}/password`
      );
      const output = button.parentElement.querySelector("[data-revealed-password]");
      output.textContent = password;
      output.hidden = false;
      button.dataset.revealed = "true";
      button.textContent = "Hide";
    }));
    toggle.textContent = "Hide all passwords";
  } catch (error) {
    if (mentorRosterError) mentorRosterError.textContent = error.message;
    toggle.textContent = "Show all passwords";
  } finally {
    toggle.disabled = false;
  }
});

mentorRosterTable?.addEventListener("click", async (event) => {
  const revealButton = event.target.closest("[data-reveal-mentor-password]");
  if (revealButton) {
    const passwordValue = revealButton.parentElement.querySelector("[data-revealed-password]");
    if (revealButton.dataset.revealed === "true") {
      revealButton.dataset.revealed = "false";
      revealButton.textContent = "View";
      passwordValue.textContent = "";
      passwordValue.hidden = true;
      return;
    }

    if (mentorRosterError) mentorRosterError.textContent = "";
    revealButton.disabled = true;
    try {
      const { password } = await request(
        `/api/mentor/students/${encodeURIComponent(revealButton.dataset.revealMentorPassword)}/password`
      );
      passwordValue.textContent = password;
      passwordValue.hidden = false;
      revealButton.dataset.revealed = "true";
      revealButton.textContent = "Hide";
    } catch (error) {
      if (mentorRosterError) mentorRosterError.textContent = error.message;
    } finally {
      revealButton.disabled = false;
    }
    return;
  }

  const button = event.target.closest("[data-edit-student]");
  if (!button) return;
  const studentUserId = button.dataset.editStudent;
  const student = currentMentorStudents.find((item) => String(item.userId) === String(studentUserId));
  if (student) openStudentModal(student);
});

mentorStudentForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  mentorStudentError.textContent = "";
  if (mentorRosterMessage) mentorRosterMessage.textContent = "";
  const formData = new FormData(mentorStudentForm);
  const targetClass = document.querySelector("#mentor-student-class")?.value || mentorStudentsClassSelect?.value || mentorClassSelect.value;
  try {
    const isEditing = Boolean(editingStudentUserId);
    const result = await request(
      isEditing ? `/api/mentor/students/${encodeURIComponent(editingStudentUserId)}` : "/api/mentor/students",
      {
        method: isEditing ? "PUT" : "POST",
        body: JSON.stringify({
          firstName: formData.get("firstName"),
          rollNumber: formData.get("rollNumber"),
          mobile: formData.get("mobile"),
          area: formData.get("area"),
          classNumber: targetClass,
          ...(isEditing ? {} : { password: formData.get("password") || "" })
        })
      }
    );
    mentorStudentForm.reset();
    closeStudentModal();
    const { classes } = await request("/api/mentor/classes");
    currentClassStudentCounts = new Map(classes.map((item) => [String(item.classNumber), Number(item.studentCount) || 0]));
    const updatedOptions = buildStudentClassOptions(classes);
    [mentorClassSelect, mentorStudentsClassSelect, mentorHistoryClassSelect].forEach((select) => {
      if (!select) return;
      select.innerHTML = updatedOptions;
      if (targetClass && [...select.options].some((opt) => opt.value === String(targetClass))) {
        select.value = String(targetClass);
      }
    });
    updateSelectedClassStudentCount(targetClass);
    document.querySelector("#mentor-student-class").innerHTML = buildStudentClassOptions(classes);
    await loadStudentListOnly();
    if (mentorRosterMessage) {
      mentorRosterMessage.textContent = result.studentId
        ? `${result.message} Student ID: ${result.studentId}. Temporary password: ${result.temporaryPassword}`
        : result.message;
    }
  } catch (error) {
    mentorStudentError.textContent = error.message;
  }
});

document.querySelector("#save-student-attendance").addEventListener("click", async () => {
  mentorAttendanceError.textContent = "";
  mentorMessage.textContent = "";
  const attendanceInputs = [...mentorStudentTable.querySelectorAll("[data-student-attendance]")];
  if (!attendanceInputs.length) {
    mentorAttendanceError.textContent = "Add at least one student to mark attendance.";
    return;
  }

  try {
    const result = await request("/api/mentor/attendance", {
      method: "POST",
      body: JSON.stringify({
        classNumber: mentorClassSelect.value,
        attendanceDate: document.querySelector("#mentor-attendance-date").value,
        records: attendanceInputs.map((input) => ({
          studentUserId: Number(input.dataset.studentAttendance),
          status: input.checked ? "Present" : "Absent"
        }))
      })
    });
    await loadStudents();
    mentorMessage.textContent = result.message;
  } catch (error) {
    mentorAttendanceError.textContent = error.message;
  }
});

document.querySelectorAll("[data-teacher-page]").forEach((button) => {
  button.addEventListener("click", () => {
    setTeacherPage(button.dataset.teacherPage);
    closeTeacherNavigation();
  });
});

const teacherNavigation = document.querySelector(".teacher-dashboard .role-sidebar");
const teacherMenuToggle = document.querySelector(".teacher-dashboard .portal-menu-toggle");
function closeTeacherNavigation() {
  teacherNavigation?.classList.remove("menu-open");
  teacherMenuToggle?.setAttribute("aria-expanded", "false");
  teacherMenuToggle?.setAttribute("aria-label", "Open navigation");
}
teacherMenuToggle?.addEventListener("click", () => {
  const open = teacherNavigation?.classList.toggle("menu-open") ?? false;
  teacherMenuToggle.setAttribute("aria-expanded", String(open));
  teacherMenuToggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
});
teacherNavigation?.addEventListener("click", (event) => {
  if (event.target === teacherNavigation) closeTeacherNavigation();
});

window.addEventListener("message", (event) => {
  if (event.origin !== window.location.origin || event.data?.type !== "teacher-page") return;
  parentSelectedTeacherPage = event.data.page;
  setTeacherPage(parentSelectedTeacherPage);
});

document.querySelector("#teacher-attendance-group-toggle").addEventListener("click", (event) => {
  const button = event.currentTarget;
  const subnav = document.querySelector("#teacher-attendance-subnav");
  const isExpanded = button.getAttribute("aria-expanded") === "true";
  button.setAttribute("aria-expanded", String(!isExpanded));
  subnav.classList.toggle("hidden", isExpanded);
});

document.querySelector("#student-group-toggle")?.addEventListener("click", (event) => {
  const button = event.currentTarget;
  const subnav = document.querySelector("#student-subnav");
  const isExpanded = button.getAttribute("aria-expanded") === "true";
  button.setAttribute("aria-expanded", String(!isExpanded));
  subnav.classList.toggle("hidden", isExpanded);
});

document.querySelector("#teacher-attendance-filter").addEventListener("submit", (event) => {
  event.preventDefault();
  loadMyAttendance().catch((error) => {
    document.querySelector("#my-attendance-error").textContent = error.message;
  });
});

document.querySelector("#teacher-check-in").addEventListener("click", (event) => {
  submitTeacherAttendance("check-in", event.currentTarget);
});

document.querySelector("#teacher-check-out").addEventListener("click", (event) => {
  submitTeacherAttendance("check-out", event.currentTarget);
});

function openLeaveModal(leave = null) {
  const form = document.querySelector("#teacher-leave-form");
  const title = document.querySelector("#teacher-leave-modal-title");
  form.reset();
  document.querySelector("#teacher-leave-error").textContent = "";
  document.querySelector("#teacher-leave-message").textContent = "";
  if (leave) {
    editingLeaveId = leave.id;
    if (title) title.textContent = "Edit leave request";
    document.querySelector("#teacher-leave-from").value = leave.fromDate || "";
    document.querySelector("#teacher-leave-to").value = leave.toDate || "";
    document.querySelector("#teacher-leave-reason").value = leave.reason || "";
  } else {
    editingLeaveId = null;
    if (title) title.textContent = "Apply for Leave";
  }
  document.querySelector("#teacher-leave-modal").classList.remove("hidden");
  document.querySelector("#teacher-leave-from").focus();
}

function closeLeaveModal() {
  editingLeaveId = null;
  document.querySelector("#teacher-leave-modal").classList.add("hidden");
}

document.querySelector("#apply-leave-button")?.addEventListener("click", () => openLeaveModal());
document.querySelector("#cancel-leave-button")?.addEventListener("click", closeLeaveModal);

document.querySelector("#teacher-leave-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const errorEl = document.querySelector("#teacher-leave-error");
  const messageEl = document.querySelector("#teacher-leave-message");
  const pageErrorEl = document.querySelector("#teacher-leave-page-error");
  errorEl.textContent = "";
  messageEl.textContent = "";
  if (pageErrorEl) pageErrorEl.textContent = "";
  try {
    const isEditing = Boolean(editingLeaveId);
    const result = await request(
      isEditing ? `/api/mentor/leave-requests/${editingLeaveId}` : "/api/mentor/leave-requests",
      {
        method: isEditing ? "PUT" : "POST",
        body: JSON.stringify({
          fromDate: formData.get("fromDate"),
          toDate: formData.get("toDate"),
          reason: formData.get("reason")
        })
      }
    );
    closeLeaveModal();
    await loadLeaveData();
    if (pageErrorEl) pageErrorEl.textContent = "";
    messageEl.textContent = result.message;
  } catch (error) {
    errorEl.textContent = error.message;
  }
});

document.querySelector("#teacher-leave-list").addEventListener("click", async (event) => {
  const editButton = event.target.closest("[data-edit-leave]");
  if (editButton) {
    const leave = currentTeacherLeaveRequests.find((item) => String(item.id) === editButton.dataset.editLeave);
    if (leave) openLeaveModal(leave);
    return;
  }
  const cancelButton = event.target.closest("[data-cancel-leave]");
  if (!cancelButton) return;
  if (!window.confirm("Are you sure you want to cancel this leave request?")) return;
  try {
    await request(`/api/mentor/leave-requests/${cancelButton.dataset.cancelLeave}`, {
      method: "DELETE"
    });
    await loadLeaveData();
  } catch (error) {
    const pageErrorEl = document.querySelector("#teacher-leave-page-error");
    if (pageErrorEl) pageErrorEl.textContent = error.message;
  }
});

function openReferralModal(referral = null) {
  const modal = document.querySelector("#teacher-referral-modal");
  const form = document.querySelector("#teacher-referral-form");
  const title = document.querySelector("#teacher-referral-modal-title");
  form.reset();
  document.querySelector("#teacher-referral-error").textContent = "";
  document.querySelector("#teacher-referral-message").textContent = "";

  if (referral) {
    editingReferralId = referral.id;
    title.textContent = "Edit referral";
    document.querySelector("#teacher-referral-name").value = referral.name || "";
    document.querySelector("#teacher-referral-student").value = referral.studentName || "";
    document.querySelector("#teacher-referral-mobile").value = referral.mobileNumber || "";
    document.querySelector("#teacher-referral-class").value = referral.className || "";
    document.querySelector("#teacher-referral-area").value = referral.area || "";
    const notesInput = document.querySelector("#teacher-referral-notes");
    if (notesInput) notesInput.value = referral.notes || "";
  } else {
    editingReferralId = null;
    title.textContent = "Add referral";
  }

  modal.classList.remove("hidden");
  document.querySelector("#teacher-referral-name").focus();
}

function closeReferralModal() {
  editingReferralId = null;
  document.querySelector("#teacher-referral-modal").classList.add("hidden");
}

document.querySelector("#add-referral-button")?.addEventListener("click", () => {
  openReferralModal();
});

document.querySelector("#cancel-referral-button")?.addEventListener("click", closeReferralModal);

document.querySelector("#teacher-referral-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const errorElement = document.querySelector("#teacher-referral-error");
  const messageElement = document.querySelector("#teacher-referral-message");
  errorElement.textContent = "";
  messageElement.textContent = "";
  try {
    const isEditing = Boolean(editingReferralId);
    const result = await request(
      isEditing ? `/api/mentor/referrals/${editingReferralId}` : "/api/mentor/referrals",
      {
        method: isEditing ? "PUT" : "POST",
        body: JSON.stringify({
          name: formData.get("name"),
          studentName: formData.get("studentName"),
          mobileNumber: formData.get("mobileNumber"),
          className: formData.get("className"),
          area: formData.get("area"),
          notes: formData.get("notes") || ""
        })
      }
    );
    closeReferralModal();
    await loadReferrals();
    messageElement.textContent = result.message;
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

document.querySelector("#teacher-referral-list").addEventListener("click", async (event) => {
  const editButton = event.target.closest("[data-edit-referral]");
  if (editButton) {
    const referral = currentTeacherReferrals.find((item) => String(item.id) === editButton.dataset.editReferral);
    if (referral) openReferralModal(referral);
    return;
  }

  const deleteButton = event.target.closest("[data-delete-referral]");
  if (!deleteButton) return;
  if (!window.confirm("Are you sure you want to delete this referral?")) return;
  const messageElement = document.querySelector("#teacher-referral-message");
  messageElement.textContent = "";
  try {
    const result = await request(`/api/mentor/referrals/${deleteButton.dataset.deleteReferral}`, {
      method: "DELETE"
    });
    await loadReferrals();
    messageElement.textContent = result.message;
  } catch (error) {
    document.querySelector("#teacher-dashboard-error").textContent = error.message;
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeStudentModal();
    closeLeaveModal();
    closeReferralModal();
    closeResignationModal();
  }
});

function openResignationModal(resignation = null) {
  const modal = document.querySelector("#teacher-resignation-modal");
  const form = document.querySelector("#teacher-resignation-form");
  const title = document.querySelector("#teacher-resignation-modal-title");
  const dateInput = document.querySelector("#teacher-resignation-last-date");
  form.reset();
  document.querySelector("#teacher-resignation-error").textContent = "";
  document.querySelector("#teacher-resignation-message").textContent = "";
  if (resignationMinimumDate) dateInput.min = resignationMinimumDate;
  document.querySelector("#teacher-resignation-teacher-name").value = currentTeacher?.fullName || "";
  document.querySelector("#teacher-resignation-teacher-id").value = currentTeacher?.teacherId || "";
  const joinedAt = currentTeacher?.joinedAt ? String(currentTeacher.joinedAt).slice(0, 10) : currentSchoolDate;
  const workedDays = joinedAt && currentSchoolDate
    ? Math.max(0, Math.floor((Date.parse(`${currentSchoolDate}T00:00:00Z`) - Date.parse(`${joinedAt}T00:00:00Z`)) / 86400000) + 1)
    : 0;
  document.querySelector("#teacher-resignation-worked-days").value = `${workedDays} days`;
  document.querySelector("#teacher-resignation-from-date").value = currentSchoolDate;

  if (resignation) {
    editingResignationId = resignation.id;
    title.textContent = "Edit resignation";
    dateInput.value = resignation.lastWorkingDate || resignationMinimumDate;
    document.querySelector("#teacher-resignation-reason").value = resignation.reason || "";
  } else {
    editingResignationId = null;
    title.textContent = "Apply resignation";
    dateInput.value = resignationMinimumDate;
  }

  modal.classList.remove("hidden");
  document.querySelector("#teacher-resignation-reason").focus();
}

function closeResignationModal() {
  editingResignationId = null;
  document.querySelector("#teacher-resignation-modal").classList.add("hidden");
}

document.querySelector("#add-resignation-button")?.addEventListener("click", () => {
  openResignationModal();
});

document.querySelector("#cancel-resignation-button")?.addEventListener("click", closeResignationModal);

document.querySelector("#teacher-resignation-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const errorElement = document.querySelector("#teacher-resignation-error");
  const messageElement = document.querySelector("#teacher-resignation-message");
  errorElement.textContent = "";
  messageElement.textContent = "";
  try {
    const isEditing = Boolean(editingResignationId);
    const result = await request(
      isEditing ? `/api/mentor/resignations/${editingResignationId}` : "/api/mentor/resignations",
      {
        method: isEditing ? "PUT" : "POST",
        body: JSON.stringify({
          lastWorkingDate: formData.get("lastWorkingDate"),
          reason: formData.get("reason")
        })
      }
    );
    closeResignationModal();
    await loadResignations();
    messageElement.textContent = result.message;
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

document.querySelector("#teacher-resignation-list").addEventListener("click", async (event) => {
  const editButton = event.target.closest("[data-edit-resignation]");
  if (editButton) {
    const resignation = currentTeacherResignations.find(
      (item) => String(item.id) === editButton.dataset.editResignation
    );
    if (resignation) openResignationModal(resignation);
    return;
  }

  const deleteButton = event.target.closest("[data-delete-resignation]");
  if (!deleteButton) return;
  if (!window.confirm("Are you sure you want to delete this resignation request?")) return;
  const messageElement = document.querySelector("#teacher-resignation-message");
  messageElement.textContent = "";
  try {
    const result = await request(`/api/mentor/resignations/${deleteButton.dataset.deleteResignation}`, {
      method: "DELETE"
    });
    await loadResignations();
    messageElement.textContent = result.message;
  } catch (error) {
    document.querySelector("#teacher-dashboard-error").textContent = error.message;
  }
});

document.querySelector("#mentor-logout").addEventListener("click", async () => {
  const errorElement = document.querySelector("#teacher-dashboard-error");
  errorElement.textContent = "";
  try {
    await request("/api/mentor/logout", { method: "POST" });
    window.location.replace("/");
  } catch (error) {
    errorElement.textContent = error.message;
  }
});

request("/api/mentor/me")
  .then(loadMentor)
  .catch((error) => {
    if (error.status === 401) {
      (window.top || window).location.replace("/teacher");
    } else {
      mentorLoginPanel.classList.add("hidden");
      mentorDashboard.classList.remove("hidden");
      setTeacherPage("profile");
      document.querySelector("#teacher-dashboard-error").textContent = `Teacher portal could not connect: ${error.message}`;
    }
  });
