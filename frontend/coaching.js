const coachingPageError = document.querySelector("#coaching-page-error");
const coachingPeople = { teacher: [], student: [] };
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

function setCoachingPage(page) {
  const validPages = ["teacher-attendance", "admin", "student-attendance", "assignments", "pyqs"];
  const selected = validPages.includes(page) ? page : "teacher-attendance";
  document.querySelectorAll(".coaching-shell .page-section").forEach((section) => {
    section.classList.toggle("hidden", section.id !== `coaching-${selected}-page`);
  });
  document.querySelectorAll("[data-coaching-page]").forEach((button) => {
    button.classList.toggle("active", button.dataset.coachingPage === selected);
  });
  const studentOpen = ["student-attendance", "assignments", "pyqs"].includes(selected);
  document.querySelector("#coaching-student-subnav").classList.toggle("hidden", !studentOpen);
  document.querySelector("#coaching-student-nav").classList.toggle("active", studentOpen);
  document.querySelector("#coaching-student-nav").setAttribute("aria-expanded", String(studentOpen));
  if (window.matchMedia("(max-width: 760px)").matches) {
    document.querySelector("#main-sidebar").classList.remove("menu-open");
    document.querySelector("#navigation-backdrop").classList.add("hidden");
    document.querySelector("#menu-toggle").setAttribute("aria-expanded", "false");
  }
  if (selected === "teacher-attendance") loadCoachingAttendance("teacher");
  if (selected === "student-attendance") loadCoachingAttendance("student");
  if (selected === "assignments") loadCoachingAssignments();
  if (selected === "pyqs") loadCoachingPyqs();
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
  const row = (person) => `<tr><td>${coachingEscape(person.memberId)}</td><td>${coachingEscape(person.fullName)}</td><td>${coachingEscape(person.className)}</td><td>${coachingEscape(type === "teacher" ? person.subject : person.mobile)}</td></tr>`;
  const table = people.length
    ? `<table><thead><tr><th>${type === "teacher" ? "Teacher" : "Student"} ID</th><th>Name</th><th>Class / batch</th><th>${type === "teacher" ? "Subject" : "Mobile"}</th></tr></thead><tbody>${people.map(row).join("")}</tbody></table>`
    : `<div class="table-empty">Abhi koi coaching ${type} add nahi hua.</div>`;
  const target = document.querySelector(type === "teacher" ? "#coaching-teacher-list" : "#coaching-student-list");
  target.innerHTML = table;
  if (type === "teacher") {
    document.querySelectorAll("#coaching-teacher-attendance-form select[name=personId]").forEach((select) => fillCoachingSelect(select, people, "Select teacher"));
  } else {
    document.querySelectorAll("#coaching-student-attendance-form select[name=personId], #coaching-student-attendance-filter select[name=personId], [data-student-class-filter]").forEach((select) => fillCoachingSelect(select, people, "Select student"));
  }
}

async function loadCoachingPeople() {
  for (const type of ["teacher", "student"]) {
    const { people } = await coachingRequest(`/api/coaching/people?type=${type}`);
    coachingPeople[type] = people;
    renderCoachingPeople(type);
  }
}

async function loadCoachingAttendance(type, requestedMonth) {
  const month = requestedMonth || coachingCurrentMonth;
  const table = document.querySelector(`#coaching-${type}-attendance-table`);
  try {
    const { records } = await coachingRequest(`/api/coaching/attendance?type=${type}&month=${encodeURIComponent(month)}`);
    const filtered = type === "student"
      ? records.filter((record) => record.memberId === coachingPeople.student.find((person) => String(person.id) === document.querySelector("#coaching-student-attendance-filter select[name=personId]").value)?.memberId)
      : records;
    table.innerHTML = filtered.length ? `<table><thead><tr><th>Date</th><th>Name</th><th>ID</th><th>Class / batch</th><th>Status</th>${type === "teacher" ? "<th>Check-in</th><th>Check-out</th>" : ""}</tr></thead><tbody>${filtered.map((record) => `<tr><td>${coachingEscape(record.date)}</td><td>${coachingEscape(record.fullName)}</td><td>${coachingEscape(record.memberId)}</td><td>${coachingEscape(record.className)}</td><td>${coachingEscape(record.status)}</td>${type === "teacher" ? `<td>${coachingEscape(record.checkIn || "—")}</td><td>${coachingEscape(record.checkOut || "—")}</td>` : ""}</tr>`).join("")}</tbody></table>` : '<div class="table-empty">Is month ka attendance record nahi mila.</div>';
  } catch (error) {
    table.innerHTML = `<div class="table-empty">${coachingEscape(error.message)}</div>`;
  }
}

function renderCoachingItems(target, items, emptyText, columns) {
  target.innerHTML = items.length ? `<div class="coaching-item-list">${items.map((item) => `<article class="content-card coaching-item"><h2>${coachingEscape(item.title)}</h2><p><strong>${coachingEscape(item.subject || "General")}</strong> · ${coachingEscape(item.className)}${item.dueDate ? ` · Due ${coachingEscape(item.dueDate)}` : item.examYear ? ` · ${coachingEscape(item.examYear)}` : ""}</p>${item.details ? `<p>${coachingEscape(item.details)}</p>` : ""}${item.notes ? `<p>${coachingEscape(item.notes)}</p>` : ""}${item.fileUrl ? `<a href="${coachingEscape(item.fileUrl)}" target="_blank" rel="noopener noreferrer">Open question paper</a>` : ""}</article>`).join("")}</div>` : `<div class="table-empty">${emptyText}</div>`;
}

async function loadCoachingAssignments() {
  const target = document.querySelector("#coaching-assignment-list");
  const className = coachingPeople.student.find((person) => String(person.id) === document.querySelectorAll("[data-student-class-filter]")[0].value)?.className;
  try {
    const { assignments } = await coachingRequest("/api/coaching/assignments");
    renderCoachingItems(target, className ? assignments.filter((item) => item.className === className) : [], "Student aur uski class/batch select karein.");
  } catch (error) { target.innerHTML = `<div class="table-empty">${coachingEscape(error.message)}</div>`; }
}

async function loadCoachingPyqs() {
  const target = document.querySelector("#coaching-pyq-list");
  const className = coachingPeople.student.find((person) => String(person.id) === document.querySelectorAll("[data-student-class-filter]")[1].value)?.className;
  try {
    const { pyqs } = await coachingRequest("/api/coaching/pyqs");
    renderCoachingItems(target, className ? pyqs.filter((item) => item.className === className) : [], "Student aur uski class/batch select karein.");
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
  submitCoachingForm(event.currentTarget, "/api/coaching/people", "add-teacher", loadCoachingPeopleWithReset);
});

document.querySelector("#coaching-add-student-form").addEventListener("submit", (event) => {
  event.preventDefault();
  submitCoachingForm(event.currentTarget, "/api/coaching/people", "add-student", loadCoachingPeopleWithReset);
});

async function loadCoachingPeopleWithReset() {
  await loadCoachingPeople();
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
  submitCoachingForm(form, "/api/coaching/attendance", "teacher-attendance", () => loadCoachingAttendance("teacher", document.querySelector("#coaching-teacher-attendance-filter [name=month]").value));
});

document.querySelector("#coaching-student-attendance-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  submitCoachingForm(form, "/api/coaching/attendance", "student-attendance", () => loadCoachingAttendance("student", document.querySelector("#coaching-student-attendance-filter [name=month]").value));
});

document.querySelector("#coaching-teacher-attendance-filter").addEventListener("submit", (event) => {
  event.preventDefault();
  loadCoachingAttendance("teacher", event.currentTarget.elements.month.value);
});

document.querySelector("#coaching-student-attendance-filter").addEventListener("submit", (event) => {
  event.preventDefault();
  loadCoachingAttendance("student", event.currentTarget.elements.month.value);
});

document.querySelectorAll("[data-student-class-filter]").forEach((select) => {
  select.addEventListener("change", () => {
    if (select.closest("#coaching-pyqs-page")) loadCoachingPyqs();
    else loadCoachingAssignments();
  });
});

document.querySelector("#coaching-student-nav").addEventListener("click", () => {
  const subnav = document.querySelector("#coaching-student-subnav");
  const open = subnav.classList.toggle("hidden") === false;
  document.querySelector("#coaching-student-nav").setAttribute("aria-expanded", String(open));
});

document.querySelector("#coaching-student-attendance-filter [name=personId]").addEventListener("change", () => {
  const month = document.querySelector("#coaching-student-attendance-filter [name=month]").value || coachingCurrentMonth;
  loadCoachingAttendance("student", month);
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
document.querySelector("#navigation-backdrop").addEventListener("click", () => setCoachingPage("teacher-attendance"));

for (const form of ["#coaching-teacher-attendance-form", "#coaching-student-attendance-form"]) {
  document.querySelector(form).elements.date.value = coachingToday;
}
for (const form of ["#coaching-teacher-attendance-filter", "#coaching-student-attendance-filter"]) {
  document.querySelector(form).elements.month.value = coachingCurrentMonth;
}
document.querySelector("#coaching-add-pyq-form").elements.examYear.value = String(new Date().getFullYear());
loadCoachingPeople()
  .then(() => setCoachingPage("teacher-attendance"))
  .catch((error) => { coachingPageError.textContent = error.message; });
