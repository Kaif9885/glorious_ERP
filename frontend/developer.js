const userColumns = [
  ["ID", "id"], ["User ID", "userid"], ["Name", "name"],
  ["Password", "passwordSet"], ["Role", "role"], ["School", "schoolCode"],
  ["Subject", "subject"], ["Class teacher", "classTeacher"], ["Phone", "phone"],
  ["Salary", "salary"], ["Founder access", "founderAccess"], ["Status", "isActive"], ["Created", "createdAt"]
];
const userFields = (roles, includeFounderAccess = true) => [
  { key: "userid", label: "User ID", required: true, maxLength: 30 },
  { key: "name", label: "Name", required: true, maxLength: 100 },
  { key: "password", label: "Password", type: "password", requiredOnCreate: true, minLength: 6, maxLength: 64, autocomplete: "new-password" },
  { key: "role", label: "Role", type: "select", required: true, options: roles },
  { key: "schoolCode", label: "School", type: "select", required: true, options: [["GHSC", "GHSC"], ["GCC", "GCC"]] },
  { key: "subject", label: "Subject", maxLength: 100 },
  { key: "classTeacher", label: "Class teacher", maxLength: 100 },
  { key: "phone", label: "Phone", type: "tel", maxLength: 30 },
  { key: "salary", label: "Salary", type: "number", required: true, min: 0, step: 1 },
  ...(includeFounderAccess ? [{ key: "founderAccess", label: "Founder access", type: "select", required: true, options: [["0", "No"], ["1", "Yes"]] }] : []),
  { key: "isActive", label: "Status", type: "select", required: true, options: [["1", "Active"], ["0", "Inactive"]] }
];
const developerSections = {
  students: {
    title: "Student List",
    endpoint: "/api/developer/students",
    key: "students",
    addLabel: "Add student",
    columns: [
      ["ID", "id"], ["Student ID", "studentId"], ["Name", "name"],
      ["Class", "classNumber"], ["Roll number", "rollNumber"],
      ["Mobile", "mobileNo"], ["Password", "passwordAvailable"],
      ["School", "schoolCode"], ["Status", "isActive"], ["Created", "createdAt"]
    ],
    fields: [
      { key: "name", label: "Name", required: true, maxLength: 100 },
      { key: "classNumber", label: "Class", type: "number", required: true, min: 1, max: 10 },
      { key: "rollNumber", label: "Roll number", required: true, maxLength: 20 },
      { key: "mobileNo", label: "Mobile number", type: "tel", required: true, maxLength: 10 },
      { key: "password", label: "Password", type: "password", requiredOnCreate: true, minLength: 6, maxLength: 64, autocomplete: "new-password" },
      { key: "schoolCode", label: "School", type: "select", required: true, options: [["GHSC", "GHSC"], ["GCC", "GCC"]] },
      { key: "isActive", label: "Status", type: "select", required: true, options: [["1", "Active"], ["0", "Inactive"]] }
    ]
  },
  teachers: {
    title: "Teacher List",
    endpoint: "/api/developer/teachers",
    writeEndpoint: "/api/developer/users",
    key: "teachers",
    addLabel: "Add teacher",
    defaultRole: "teacher",
    columns: userColumns.filter(([, key]) => key !== "founderAccess"),
    fields: userFields([["teacher", "Teacher"]], false)
  },
  admins: {
    title: "Admin / Owner",
    endpoint: "/api/developer/admins",
    writeEndpoint: "/api/developer/users",
    key: "admins",
    addLabel: "Add admin / owner",
    defaultRole: "admin",
    columns: userColumns,
    fields: userFields([
      ["admin", "Admin"], ["director", "Director"], ["principal", "Principal"],
      ["managing_director", "Managing director"], ["founder", "Founder"], ["driver", "Driver"]
    ])
  }
};

const loginView = document.querySelector("#login-view");
const dashboardView = document.querySelector("#dashboard-view");
const listContent = document.querySelector("#list-content");
const recordDialog = document.querySelector("#record-dialog");
const recordForm = document.querySelector("#record-form");
const escapeHtml = (value) => String(value ?? "—").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[character]);
let currentSection = "students";
let currentRecords = [];
let editingRecord = null;

async function developerRequest(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed.");
  return result;
}

function showLogin() {
  dashboardView.classList.add("hidden");
  loginView.classList.remove("hidden");
}

function showDashboard() {
  loginView.classList.add("hidden");
  dashboardView.classList.remove("hidden");
  loadDeveloperSection(currentSection);
}

function displayValue(record, key) {
  if (key === "isActive") {
    return `<span class="status ${record[key] ? "" : "inactive"}">${record[key] ? "Active" : "Inactive"}</span>`;
  }
  if (key === "founderAccess") {
    return `<span class="status ${record[key] ? "" : "inactive"}">${record[key] ? "Enabled" : "Disabled"}</span>`;
  }
  if (key === "passwordAvailable") {
    return record[key]
      ? `<button class="edit-button" type="button" data-reveal-student-password="${record.id}">View</button> <span class="password-state" hidden data-revealed-password></span>`
      : '<span class="password-state">Reset required</span>';
  }
  if (key === "createdAt" && record[key]) {
    return escapeHtml(new Date(record[key]).toLocaleString());
  }
  return escapeHtml(record[key]);
}

async function loadDeveloperSection(name = currentSection) {
  const section = developerSections[name];
  if (!section) return;
  currentSection = name;
  document.querySelectorAll(".nav-button").forEach((button) => {
    button.classList.toggle("active", button.dataset.section === name);
  });
  document.querySelector("#page-title").textContent = section.title;
  document.querySelector("#add-record-button").textContent = section.addLabel;
  document.querySelector("#record-count").textContent = "Loading...";
  document.querySelector("#page-error").textContent = "";
  document.querySelector("#page-message").textContent = "";
  document.querySelector("#page-message").hidden = true;
  listContent.innerHTML = '<div class="empty">Loading records...</div>';
  try {
    const result = await developerRequest(section.endpoint);
    currentRecords = result[section.key] || [];
    document.querySelector("#record-count").textContent = `${currentRecords.length} records`;
    if (!currentRecords.length) {
      listContent.innerHTML = '<div class="empty">No records found.</div>';
      return;
    }
    const headings = section.columns.map(([label]) => `<th>${escapeHtml(label)}</th>`).join("");
    const rows = currentRecords.map((record) => {
      const cells = section.columns.map(([, key]) => `<td>${displayValue(record, key)}</td>`).join("");
      return `<tr>${cells}<td><button class="edit-button" type="button" data-edit-id="${record.id}">Edit</button></td></tr>`;
    }).join("");
    listContent.innerHTML = `<table><thead><tr>${headings}<th>Actions</th></tr></thead><tbody>${rows}</tbody></table>`;
  } catch (error) {
    if (error.message.toLowerCase().includes("sign in")) return showLogin();
    document.querySelector("#record-count").textContent = "";
    document.querySelector("#page-error").textContent = error.message;
    listContent.innerHTML = "";
  }
}

function openEditor(record = null) {
  const section = developerSections[currentSection];
  editingRecord = record;
  document.querySelector("#dialog-title").textContent = record
    ? `Edit ${currentSection === "students" ? "student" : currentSection === "teachers" ? "teacher" : "admin / owner"}`
    : section.addLabel;
  document.querySelector("#dialog-error").textContent = "";
  document.querySelector("#save-record").disabled = false;
  const studentIdField = currentSection === "students"
    ? record
      ? `<label class="field"><span>Student ID (permanent)</span><input value="${escapeHtml(record.studentId)}" readonly></label>`
      : '<p class="field-note">Student ID will be generated automatically when saved.</p>'
    : "";
  document.querySelector("#record-fields").innerHTML = studentIdField + section.fields.map((field) => {
    const value = field.key === "isActive"
      ? String(record ? Number(Boolean(record.isActive)) : 1)
      : record?.[field.key] ?? (field.key === "schoolCode" ? "GHSC" : field.key === "role" ? section.defaultRole : "");
    const required = field.required || (!record && field.requiredOnCreate);
    const inputId = `record-${field.key}`;
    if (field.type === "select") {
      return `<label class="field" for="${inputId}"><span>${escapeHtml(field.label)}</span><select id="${inputId}" name="${field.key}"${required ? " required" : ""}>${field.options.map(([optionValue, label]) => `<option value="${escapeHtml(optionValue)}"${String(value) === optionValue ? " selected" : ""}>${escapeHtml(label)}</option>`).join("")}</select></label>`;
    }
    const type = field.type || "text";
    const hint = field.key === "password" && record ? " Leave blank to keep current." : "";
    return `<label class="field" for="${inputId}"><span>${escapeHtml(field.label)}${hint}</span><input id="${inputId}" name="${field.key}" type="${type}" value="${type === "password" ? "" : escapeHtml(value)}"${field.autocomplete ? ` autocomplete="${field.autocomplete}"` : ""}${required ? " required" : ""}${field.min !== undefined ? ` min="${field.min}"` : ""}${field.max !== undefined ? ` max="${field.max}"` : ""}${field.step ? ` step="${field.step}"` : ""}${field.minLength ? ` minlength="${field.minLength}"` : ""}${field.maxLength ? ` maxlength="${field.maxLength}"` : ""}></label>`;
  }).join("");
  recordDialog.showModal();
}

async function saveRecord(event) {
  event.preventDefault();
  const section = developerSections[currentSection];
  const submitButton = document.querySelector("#save-record");
  const error = document.querySelector("#dialog-error");
  error.textContent = "";
  if (!recordForm.reportValidity()) return;

  const isAddingStudent = currentSection === "students" && !editingRecord;
  const formData = new FormData(recordForm);
  const payload = Object.fromEntries(formData.entries());
  if (Object.hasOwn(payload, "classNumber")) payload.classNumber = Number(payload.classNumber);
  if (Object.hasOwn(payload, "salary")) payload.salary = Number(payload.salary);
  if (Object.hasOwn(payload, "isActive")) payload.isActive = payload.isActive === "1";
  if (Object.hasOwn(payload, "founderAccess")) payload.founderAccess = payload.founderAccess === "1";
  submitButton.disabled = true;
  try {
    const writeEndpoint = section.writeEndpoint || section.endpoint;
    const url = editingRecord ? `${writeEndpoint}/${editingRecord.id}` : writeEndpoint;
    const method = editingRecord ? "PUT" : "POST";
    const result = await developerRequest(url, { method, body: JSON.stringify(payload) });
    recordDialog.close();
    await loadDeveloperSection(currentSection);
    if (isAddingStudent) {
      const message = document.querySelector("#page-message");
      message.textContent = `${result.message} Student ID: ${result.studentId}`;
      message.hidden = false;
    }
  } catch (saveError) {
    error.textContent = saveError.message;
  } finally {
    submitButton.disabled = false;
  }
}

document.querySelector("#developer-login").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const errorMessage = document.querySelector("#login-error");
  errorMessage.textContent = "";
  try {
    await developerRequest("/api/developer/login", {
      method: "POST",
      body: JSON.stringify({ username: form.elements.username.value, password: form.elements.password.value })
    });
    form.reset();
    showDashboard();
  } catch (error) {
    errorMessage.textContent = error.message;
  }
});

document.querySelectorAll(".nav-button").forEach((button) => {
  button.addEventListener("click", () => loadDeveloperSection(button.dataset.section));
});
document.querySelector("#add-record-button").addEventListener("click", () => openEditor());
listContent.addEventListener("click", async (event) => {
  const revealButton = event.target.closest("[data-reveal-student-password]");
  if (revealButton) {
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
      const { password } = await developerRequest(
        `/api/developer/students/${encodeURIComponent(revealButton.dataset.revealStudentPassword)}/password`
      );
      passwordValue.textContent = password;
      passwordValue.hidden = false;
      revealButton.dataset.revealed = "true";
      revealButton.textContent = "Hide";
    } catch (error) {
      document.querySelector("#page-error").textContent = error.message;
    } finally {
      revealButton.disabled = false;
    }
    return;
  }

  const editButton = event.target.closest("[data-edit-id]");
  if (!editButton) return;
  const record = currentRecords.find((item) => item.id === Number(editButton.dataset.editId));
  if (record) openEditor(record);
});
recordForm.addEventListener("submit", saveRecord);
document.querySelector("#close-dialog").addEventListener("click", () => recordDialog.close());
document.querySelector("#cancel-dialog").addEventListener("click", () => recordDialog.close());
document.querySelector("#logout-button").addEventListener("click", async () => {
  try {
    await developerRequest("/api/developer/logout", { method: "POST" });
  } catch (error) {
    document.querySelector("#page-error").textContent = error.message;
  }
  showLogin();
});

developerRequest("/api/developer/me")
  .then(({ authenticated }) => authenticated ? showDashboard() : showLogin())
  .catch(showLogin);
