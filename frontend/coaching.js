const coachingPageError = document.querySelector("#coaching-page-error");
const coachingPeople = { teacher: [], student: [] };
let coachingUser = null;
const coachingDateParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
}).formatToParts(new Date());
const coachingToday = `${coachingDateParts.find((part) => part.type === "year").value}-${coachingDateParts.find((part) => part.type === "month").value}-${coachingDateParts.find((part) => part.type === "day").value}`;
const coachingCurrentMonth = coachingToday.slice(0, 7);

async function coachingRequest(url, options = {}) {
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

function coachingEscape(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[character]);
}

function setCoachingMessage(key, message, isError = false) {
  const error = document.querySelector(`[data-form-error="${key}"]`);
  const success = document.querySelector(`[data-form-success="${key}"]`);
  if (error) error.textContent = isError ? message : "";
  if (success) success.textContent = isError ? "" : message;
}

function renderCoachingProfile() {
  const detailsContainer = document.querySelector("#coaching-profile-details");
  if (!detailsContainer || !coachingUser) return;
  const roleLabels = {
    coaching_admin: "Coaching Administrator",
    coaching_teacher: "Coaching Teacher",
    coaching_student: "Coaching Student"
  };
  const personType = coachingUser.role === "coaching_teacher"
    ? "teacher"
    : coachingUser.role === "coaching_student"
      ? "student"
      : "";
  const personRecord = personType
    ? coachingPeople[personType].find((item) => item.id === coachingUser.personId || item.memberId === coachingUser.username)
    : null;
  const rows = [
    ["Full Name", coachingUser.fullName || "—"],
    ["User ID", coachingUser.username || "—"],
    ["Role", roleLabels[coachingUser.role] || coachingUser.role || "—"]
  ];
  if (personType) {
    rows.push(["Class / Batch", personRecord?.className || coachingUser.className || "Not set"]);
    if (personType === "teacher") {
      rows.push(["Subject", personRecord?.subject || "Not set"]);
    }
    if (personRecord?.mobile) {
      rows.push(["Mobile Number", personRecord.mobile]);
    }
  } else if (coachingUser.phone) {
    rows.push(["Mobile Number", coachingUser.phone]);
  }
  rows.push(["School Code", coachingUser.schoolCode || "GCC"]);
  detailsContainer.innerHTML = rows.map(([label, value]) => `
    <div class="profile-detail-item">
      <dt>${coachingEscape(label)}</dt>
      <dd>${coachingEscape(value)}</dd>
    </div>
  `).join("");
}

function setCoachingPage(page) {
  const validPages = ["profile", "teacher-login-time", "teacher-attendance", "add-teacher", "add-student", "fees", "student-attendance", "assignments", "pyqs"];
  const selected = validPages.includes(page) ? page : "profile";
  document.querySelectorAll(".coaching-shell .page-section").forEach((section) => {
    section.classList.toggle("hidden", section.id !== `coaching-${selected}-page`);
  });
  document.querySelectorAll("[data-coaching-page]").forEach((button) => {
    button.classList.toggle("active", button.dataset.coachingPage === selected);
  });
  const adminOpen = ["add-teacher", "add-student", "fees"].includes(selected);
  const teacherOpen = ["teacher-login-time", "teacher-attendance"].includes(selected);
  const studentOpen = ["student-attendance", "assignments", "pyqs"].includes(selected);
  document.querySelector("#coaching-admin-subnav").classList.toggle("hidden", !adminOpen);
  document.querySelector("#coaching-admin-nav-button").classList.toggle("active", adminOpen);
  document.querySelector("#coaching-admin-nav-button").setAttribute("aria-expanded", String(adminOpen));
  document.querySelector("#coaching-teacher-subnav").classList.toggle("hidden", !teacherOpen);
  document.querySelector("#coaching-teacher-nav").classList.toggle("active", teacherOpen);
  document.querySelector("#coaching-teacher-nav").setAttribute("aria-expanded", String(teacherOpen));
  document.querySelector("#coaching-student-subnav").classList.toggle("hidden", !studentOpen);
  document.querySelector("#coaching-student-nav").classList.toggle("active", studentOpen);
  document.querySelector("#coaching-student-nav").setAttribute("aria-expanded", String(studentOpen));
  if (window.matchMedia("(max-width: 760px)").matches) {
    document.querySelector("#main-sidebar").classList.remove("menu-open");
    document.querySelector("#navigation-backdrop").classList.add("hidden");
    document.querySelector("#menu-toggle").setAttribute("aria-expanded", "false");
  }
  if (selected === "profile") renderCoachingProfile();
  if (selected === "teacher-login-time") loadCoachingTodayTeacherAttendance();
  if (selected === "teacher-attendance") loadCoachingAttendance("teacher");
  if (selected === "add-teacher") loadCoachingPeople("teacher");
  if (selected === "add-student") loadCoachingPeople("student");
  if (selected === "fees") loadCoachingFees();
  if (selected === "student-attendance") loadCoachingAttendance("student");
  if (selected === "assignments") loadCoachingAssignments();
  if (selected === "pyqs") loadCoachingPyqs();
}

async function loadCoachingTodayTeacherAttendance() {
  const table = document.querySelector("#coaching-teacher-today-table");
  try {
    const { records } = await coachingRequest(`/api/coaching/attendance?type=teacher&month=${encodeURIComponent(coachingCurrentMonth)}`);
    const todayRecords = records.filter((record) => record.date === coachingToday);
    table.innerHTML = todayRecords.length
      ? `<table><thead><tr><th>Date</th><th>Teacher</th><th>ID</th><th>Class / batch</th><th>Status</th><th>Login time</th><th>Logout time</th></tr></thead><tbody>${todayRecords.map((record) => `<tr><td>${coachingEscape(record.date)}</td><td>${coachingEscape(record.fullName)}</td><td>${coachingEscape(record.memberId)}</td><td>${coachingEscape(record.className)}</td><td>${coachingEscape(record.status)}</td><td>${coachingEscape(record.checkIn || "—")}</td><td>${coachingEscape(record.checkOut || "—")}</td></tr>`).join("")}</tbody></table>`
      : '<div class="table-empty">No teacher login records found for today yet.</div>';
  } catch (error) {
    table.innerHTML = `<div class="table-empty">${coachingEscape(error.message)}</div>`;
  }
}

function fillCoachingSelect(select, people, placeholder) {
  const current = select.value;
  select.innerHTML = `<option value="">${placeholder}</option>${people.map((person) =>
    `<option value="${person.id}">${coachingEscape(person.fullName)} · ${coachingEscape(person.memberId)} · ${coachingEscape(person.className)}</option>`
  ).join("")}`;
  if (people.some((person) => String(person.id) === current)) select.value = current;
}

function renderCoachingPeople(type) {
  const people = coachingPeople[type];
  const row = (person) => type === "teacher"
    ? `<tr><td>${coachingEscape(person.memberId)}</td><td>${coachingEscape(person.fullName)}</td><td>${coachingEscape(person.subject)}</td><td>${coachingEscape(person.className)}</td><td>${coachingEscape(person.medium || "—")}</td><td>${coachingEscape(person.mobile)}</td></tr>`
    : `<tr><td>${coachingEscape(person.memberId)}</td><td>${coachingEscape(person.fullName)}</td><td>${coachingEscape(person.className)}</td><td>${coachingEscape(person.mobile)}</td><td>${coachingEscape(person.medium || "—")}</td></tr>`;
  const table = people.length
    ? `<table><thead><tr>${type === "teacher" ? "<th>Teacher ID</th><th>Name</th><th>Subject</th><th>Class teacher of</th><th>Medium</th><th>Mobile</th>" : "<th>Student ID</th><th>Name</th><th>Class</th><th>Mobile</th><th>Medium</th>"}</tr></thead><tbody>${people.map(row).join("")}</tbody></table>`
    : `<div class="table-empty">No coaching ${type} has been added yet.</div>`;
  const target = document.querySelector(type === "teacher" ? "#coaching-teacher-list" : "#coaching-student-list");
  target.innerHTML = table;
  if (type === "teacher") {
    document.querySelectorAll("#coaching-teacher-attendance-form select[name=personId]").forEach((select) => fillCoachingSelect(select, people, "Select teacher"));
  } else {
    document.querySelectorAll("#coaching-student-attendance-form select[name=personId], #coaching-student-attendance-filter select[name=personId], [data-student-class-filter]").forEach((select) => fillCoachingSelect(select, people, "Select student"));
    fillCoachingSelect(document.querySelector("#coaching-fee-form select[name=studentId]"), people, "Select student");
  }
}

async function loadCoachingPeople() {
  for (const type of ["teacher", "student"]) {
    const { people } = await coachingRequest(`/api/coaching/people?type=${type}`);
    coachingPeople[type] = people;
    renderCoachingPeople(type);
  }
}

async function loadCoachingAttendance(type, requestedFrom, requestedTo) {
  const filter = document.querySelector(`#coaching-${type}-attendance-filter`);
  const from = requestedFrom || filter.elements.from.value || `${coachingCurrentMonth}-01`;
  const to = requestedTo || filter.elements.to.value || coachingToday;
  const table = document.querySelector(`#coaching-${type}-attendance-table`);
  try {
    const { records } = await coachingRequest(`/api/coaching/attendance?type=${type}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    const selectedId = type === "student" && coachingUser?.role === "coaching_admin" ? document.querySelector("#coaching-student-attendance-filter select[name=personId]").value : "";
    const filtered = selectedId ? records.filter((record) => String(coachingPeople.student.find((person) => String(person.id) === selectedId)?.memberId) === record.memberId) : records;
    table.innerHTML = filtered.length ? `<table><thead><tr><th>Date</th><th>Name</th><th>ID</th><th>Class / batch</th><th>Status</th>${type === "teacher" ? "<th>Check-in</th><th>Check-out</th>" : ""}</tr></thead><tbody>${filtered.map((record) => `<tr><td>${coachingEscape(record.date)}</td><td>${coachingEscape(record.fullName)}</td><td>${coachingEscape(record.memberId)}</td><td>${coachingEscape(record.className)}</td><td>${coachingEscape(record.status)}</td>${type === "teacher" ? `<td>${coachingEscape(record.checkIn || "—")}</td><td>${coachingEscape(record.checkOut || "—")}</td>` : ""}</tr>`).join("")}</tbody></table>` : '<div class="table-empty">No attendance records found for this date range.</div>';
  } catch (error) {
    table.innerHTML = `<div class="table-empty">${coachingEscape(error.message)}</div>`;
  }
}

async function loadCoachingFees() {
  const table = document.querySelector("#coaching-fee-list");
  try {
    const { students, payments } = await coachingRequest("/api/coaching/fees");
    coachingPeople.student = students;
    renderCoachingPeople("student");
    table.innerHTML = payments.length ? `<table><thead><tr><th>Date</th><th>Student</th><th>Class</th><th>Fee</th><th>Amount</th><th>Method</th></tr></thead><tbody>${payments.map((payment) => `<tr><td>${coachingEscape(payment.paidOn)}</td><td>${coachingEscape(payment.studentName)} · ${coachingEscape(payment.studentId)}</td><td>${coachingEscape(payment.classGroup)}</td><td>${coachingEscape(payment.feeType)}</td><td>₹${Number(payment.amount).toLocaleString("en-IN")}</td><td>${coachingEscape(payment.paymentMethod)}</td></tr>`).join("")}</tbody></table>` : '<div class="table-empty">No fee payments recorded yet.</div>';
  } catch (error) { table.innerHTML = `<div class="table-empty">${coachingEscape(error.message)}</div>`; }
}

function downloadCoachingOfferLetter(teacher) {
  const safe = coachingEscape;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Offer Letter - ${safe(teacher.fullName)}</title><style>body{font:16px Arial,sans-serif;color:#17251f;margin:48px auto;max-width:760px;line-height:1.6;padding:36px;border:1px solid #ccd5cf}header{display:flex;align-items:center;gap:16px;border-bottom:3px solid #f5b72d;padding-bottom:18px}header img{width:72px;height:72px}h1{color:#10211a;margin:0}h2{margin-top:28px}.details{width:100%;border-collapse:collapse;margin:20px 0}.details th,.details td{text-align:left;padding:10px;border:1px solid #ccd5cf}.details th{width:38%;background:#f3f6f3}.sign-row{display:flex;justify-content:space-between;gap:24px;margin-top:48px}.sign-row>div{flex:1}.sign-line{margin-top:34px;border-top:1px solid #5a675f;padding-top:6px;font-size:14px}</style></head><body><header><img src="${location.origin}/assets/coaching-logo.svg" alt="Glorious Coaching Centre logo"><div><h1>Glorious Coaching Centre</h1><div>Offer of Employment</div></div></header><p style="text-align:right">Date: ${safe(coachingToday)}</p><p>Dear <strong>${safe(teacher.fullName)}</strong>,</p><p>We are pleased to offer you the position of <strong>Teacher</strong> at Glorious Coaching Centre. The key details of your appointment are below:</p><table class="details"><tbody><tr><th>Candidate Name</th><td>${safe(teacher.fullName)}</td></tr><tr><th>Position</th><td>Teacher</td></tr><tr><th>Subject</th><td>${safe(teacher.subject)}</td></tr><tr><th>Class Group</th><td>${safe(teacher.className)}</td></tr><tr><th>Medium</th><td>${safe(teacher.medium)}</td></tr><tr><th>Contact Number</th><td>${safe(teacher.mobile)}</td></tr></tbody></table><h2>Terms &amp; Joining Instructions</h2><ol><li>Please report to the administration office on your joining date with copies of your academic certificates, identity proof, and photographs.</li><li>Follow the coaching centre’s class schedule, academic standards, and code of conduct.</li><li>Maintain strict confidentiality regarding all student and institutional records.</li></ol><div class="sign-row"><div><p>Regards,</p><div class="sign-line"><strong>Coaching Administrator</strong><br>Glorious Coaching Centre</div></div><div><p>Accepted by Candidate:</p><div class="sign-line">Signature &amp; Date<br>${safe(teacher.fullName)}</div></div></div></body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `Glorious-Coaching-Offer-${teacher.memberId}.html`;
  link.click();
  URL.revokeObjectURL(url);
}

function renderCoachingItems(target, items, emptyText) {
  target.innerHTML = items.length ? `<div class="coaching-item-list">${items.map((item) => `<article class="content-card coaching-item"><h2>${coachingEscape(item.title)}</h2><p><strong>${coachingEscape(item.subject || "General")}</strong> · ${coachingEscape(item.className)}${item.dueDate ? ` · Due ${coachingEscape(item.dueDate)}` : item.examYear ? ` · ${coachingEscape(item.examYear)}` : ""}</p>${item.details ? `<p>${coachingEscape(item.details)}</p>` : ""}${item.notes ? `<p>${coachingEscape(item.notes)}</p>` : ""}${item.fileUrl ? `<a href="${coachingEscape(item.fileUrl)}" target="_blank" rel="noopener noreferrer">Open question paper</a>` : ""}</article>`).join("")}</div>` : `<div class="table-empty">${emptyText}</div>`;
}

async function loadCoachingAssignments() {
  const target = document.querySelector("#coaching-assignment-list");
  const selectedClass = coachingPeople.student.find((person) => String(person.id) === document.querySelectorAll("[data-student-class-filter]")[0].value)?.className;
  const className = coachingUser?.role === "coaching_student" ? coachingUser.className : selectedClass;
  try {
    const { assignments } = await coachingRequest("/api/coaching/assignments");
    const visibleAssignments = coachingUser?.role === "coaching_admin" && !className
      ? assignments
      : className ? assignments.filter((item) => item.className === className) : assignments;
    renderCoachingItems(target, visibleAssignments, "No assignments available yet.");
  } catch (error) { target.innerHTML = `<div class="table-empty">${coachingEscape(error.message)}</div>`; }
}

async function loadCoachingPyqs() {
  const target = document.querySelector("#coaching-pyq-list");
  const selectedClass = coachingPeople.student.find((person) => String(person.id) === document.querySelectorAll("[data-student-class-filter]")[1].value)?.className;
  const className = coachingUser?.role === "coaching_student" ? coachingUser.className : selectedClass;
  try {
    const { pyqs } = await coachingRequest("/api/coaching/pyqs");
    const visiblePyqs = coachingUser?.role === "coaching_admin" && !className
      ? pyqs
      : className ? pyqs.filter((item) => item.className === className) : pyqs;
    renderCoachingItems(target, visiblePyqs, "No PYQs have been added yet.");
  } catch (error) { target.innerHTML = `<div class="table-empty">${coachingEscape(error.message)}</div>`; }
}

async function submitCoachingForm(form, endpoint, messageKey, afterSave) {
  setCoachingMessage(messageKey, "");
  const data = Object.fromEntries(new FormData(form).entries());
  try {
    const result = await coachingRequest(endpoint, { method: "POST", body: JSON.stringify(data) });
    setCoachingMessage(messageKey, result.message || "Saved.");
    form.reset();
    await afterSave?.();
  } catch (error) { setCoachingMessage(messageKey, error.message, true); }
}

document.querySelectorAll("[data-coaching-page]").forEach((button) => {
  button.addEventListener("click", () => setCoachingPage(button.dataset.coachingPage));
});

document.querySelector("#coaching-add-teacher-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  setCoachingMessage("add-teacher", "");
  const payload = Object.fromEntries(new FormData(form).entries());
  coachingRequest("/api/coaching/people", { method: "POST", body: JSON.stringify(payload) })
    .then(async (result) => {
      form.reset();
      downloadCoachingOfferLetter(result.teacher);
      setCoachingMessage("add-teacher", `Teacher added. ID: ${result.teacher.memberId}; initial password is in the downloaded offer letter.`);
      await loadCoachingPeopleWithReset();
    }).catch((error) => setCoachingMessage("add-teacher", error.message, true));
});

document.querySelector("#coaching-add-student-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  setCoachingMessage("add-student", "");
  const payload = Object.fromEntries(new FormData(form).entries());
  coachingRequest("/api/coaching/people", { method: "POST", body: JSON.stringify(payload) })
    .then(async (result) => {
      form.reset();
      const details = result.memberId
        ? `Student added. ID: ${result.memberId}${result.temporaryPassword ? ` · Password: ${result.temporaryPassword}` : ""}`
        : result.message || "Student added.";
      setCoachingMessage("add-student", details);
      await loadCoachingPeopleWithReset();
    })
    .catch((error) => setCoachingMessage("add-student", error.message, true));
});

async function loadCoachingPeopleWithReset() {
  await loadCoachingPeople();
  renderCoachingProfile();
}

document.querySelector("#coaching-add-assignment-form").addEventListener("submit", (event) => {
  event.preventDefault();
  submitCoachingForm(event.currentTarget, "/api/coaching/assignments", "add-assignment", loadCoachingAssignments);
});

document.querySelector("#coaching-add-pyq-form").addEventListener("submit", (event) => {
  event.preventDefault();
  submitCoachingForm(event.currentTarget, "/api/coaching/pyqs", "add-pyq", loadCoachingPyqs);
});

document.querySelector("#coaching-teacher-attendance-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  submitCoachingForm(form, "/api/coaching/attendance", "teacher-attendance", () => loadCoachingAttendance("teacher"));
});

document.querySelector("#coaching-student-attendance-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  submitCoachingForm(form, "/api/coaching/attendance", "student-attendance", () => loadCoachingAttendance("student"));
});

document.querySelector("#coaching-teacher-attendance-filter").addEventListener("submit", (event) => {
  event.preventDefault();
  loadCoachingAttendance("teacher", event.currentTarget.elements.from.value, event.currentTarget.elements.to.value);
});

document.querySelector("#coaching-student-attendance-filter").addEventListener("submit", (event) => {
  event.preventDefault();
  loadCoachingAttendance("student", event.currentTarget.elements.from.value, event.currentTarget.elements.to.value);
});

document.querySelector("#coaching-fee-form").addEventListener("submit", (event) => {
  event.preventDefault();
  submitCoachingForm(event.currentTarget, "/api/coaching/fees", "coaching-fee", loadCoachingFees);
});
document.querySelector("#coaching-fee-form [name=classGroup]").addEventListener("change", (event) => {
  const studentSelect = document.querySelector("#coaching-fee-form [name=studentId]");
  const selectedGroup = event.currentTarget.value;
  studentSelect.innerHTML = `<option value="">Select student</option>${coachingPeople.student.filter((person) => person.className === selectedGroup).map((person) => `<option value="${person.id}">${coachingEscape(person.fullName)} · ${coachingEscape(person.memberId)}</option>`).join("")}`;
});
document.querySelector("#coaching-fee-form [name=studentId]").addEventListener("change", (event) => {
  const student = coachingPeople.student.find((person) => String(person.id) === event.currentTarget.value);
  if (!student) return;
  const classSelect = document.querySelector("#coaching-fee-form [name=classGroup]");
  classSelect.value = student.className;
  classSelect.dispatchEvent(new Event("change"));
  event.currentTarget.value = String(student.id);
});

document.querySelectorAll("[data-student-class-filter]").forEach((select) => {
  select.addEventListener("change", () => {
    if (select.closest("#coaching-pyqs-page")) loadCoachingPyqs();
    else loadCoachingAssignments();
  });
});

function toggleCoachingSubnav(button, subnavId) {
  const subnav = document.querySelector(subnavId);
  const open = subnav.classList.toggle("hidden") === false;
  button.setAttribute("aria-expanded", String(open));
}

document.querySelector("#coaching-student-nav").addEventListener("click", (event) => {
  toggleCoachingSubnav(event.currentTarget, "#coaching-student-subnav");
});
document.querySelector("#coaching-teacher-nav").addEventListener("click", (event) => {
  toggleCoachingSubnav(event.currentTarget, "#coaching-teacher-subnav");
});
document.querySelector("#coaching-admin-nav-button").addEventListener("click", (event) => {
  toggleCoachingSubnav(event.currentTarget, "#coaching-admin-subnav");
});

document.querySelector("#coaching-student-attendance-filter [name=personId]").addEventListener("change", () => {
  loadCoachingAttendance("student");
});

document.querySelector("#coaching-logout").addEventListener("click", async () => {
  try {
    await coachingRequest("/api/coaching/logout", { method: "POST" });
    window.location.replace("/");
  } catch (error) { coachingPageError.textContent = error.message; }
});

document.querySelector("#menu-toggle").addEventListener("click", () => {
  const sidebar = document.querySelector("#main-sidebar");
  const open = sidebar.classList.toggle("menu-open");
  document.querySelector("#navigation-backdrop").classList.toggle("hidden", !open);
  document.querySelector("#menu-toggle").setAttribute("aria-expanded", String(open));
});
document.querySelector("#navigation-backdrop").addEventListener("click", () => {
  document.querySelector("#main-sidebar").classList.remove("menu-open");
  document.querySelector("#navigation-backdrop").classList.add("hidden");
  document.querySelector("#menu-toggle").setAttribute("aria-expanded", "false");
});

for (const form of ["#coaching-teacher-attendance-form", "#coaching-student-attendance-form"]) {
  document.querySelector(form).elements.date.value = coachingToday;
}
for (const form of ["#coaching-teacher-attendance-filter", "#coaching-student-attendance-filter"]) {
  document.querySelector(form).elements.from.value = `${coachingCurrentMonth}-01`;
  document.querySelector(form).elements.to.value = coachingToday;
}
document.querySelector("#coaching-fee-form").elements.paidOn.value = coachingToday;
document.querySelector("#coaching-add-pyq-form").elements.examYear.value = String(new Date().getFullYear());
async function startCoachingPortal() {
  const { user } = await coachingRequest("/api/coaching/me");
  coachingUser = user;
  const mobileName = document.querySelector("#mobile-admin-name");
  if (mobileName) mobileName.textContent = user.fullName || "Coaching Portal";
  const welcomeElement = document.querySelector("#coaching-welcome");
  if (welcomeElement) {
    const displayName = String(user.fullName || "").trim() || "Coaching Portal";
    const displayId = String(user.username || "").trim();
    welcomeElement.innerHTML = displayId
      ? `Welcome <strong class="sidebar-welcome-name">${coachingEscape(displayName)}</strong> <span class="sidebar-welcome-id">[${coachingEscape(displayId)}]</span>`
      : `Welcome <strong class="sidebar-welcome-name">${coachingEscape(displayName)}</strong>`;
    welcomeElement.classList.remove("hidden");
  }
  const isAdmin = user.role === "coaching_admin";
  const isTeacher = user.role === "coaching_teacher";
  const isStudent = user.role === "coaching_student";
  document.querySelector("#coaching-admin-nav").classList.toggle("hidden", !isAdmin);
  document.querySelector("#coaching-teacher-nav-group").classList.toggle("hidden", isStudent);
  document.querySelector("#coaching-student-nav-group").classList.toggle("hidden", isTeacher);
  document.querySelector("#coaching-teacher-nav").classList.toggle("hidden", isStudent);
  document.querySelectorAll(".coaching-admin-only").forEach((element) => element.classList.toggle("hidden", !isAdmin));
  document.querySelectorAll(".coaching-admin-browse").forEach((element) => element.classList.toggle("hidden", !isAdmin));
  await loadCoachingPeople();
  renderCoachingProfile();
  if (isTeacher) {
    const teacherSelect = document.querySelector("#coaching-teacher-attendance-form [name=personId]");
    teacherSelect.value = String(user.personId);
  }
  if (isStudent) {
    document.querySelector("#coaching-student-attendance-filter").classList.add("hidden");
    document.querySelector("#coaching-student-attendance-page .page-heading p").textContent = "Your coaching attendance.";
    document.querySelector("#coaching-assignments-page .page-heading p").textContent = "Assignments for your class/batch.";
    document.querySelector("#coaching-pyqs-page .page-heading p").textContent = "Previous year questions for your class/batch.";
  }
  setCoachingPage("profile");
}

startCoachingPortal().catch((error) => {
  if (error.status === 401) window.location.replace("/coaching");
  else coachingPageError.textContent = error.message;
});
