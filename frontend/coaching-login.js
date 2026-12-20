const loginForm = document.querySelector("#coaching-login-form");
const loginError = document.querySelector("#coaching-login-error");
const roleChooser = document.querySelector("#coaching-login-roles");
const securityQuestion = document.querySelector("#coaching-security-question");
const securityChallengeId = document.querySelector("#coaching-security-challenge-id");

async function coachingLoginRequest(url, options = {}) {
  const response = await fetch(url, { headers: { "Content-Type": "application/json" }, ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Login could not be completed.");
  return data;
}

async function refreshCoachingSecurityCode() {
  securityQuestion.textContent = "Loading security code...";
  try {
    const challenge = await coachingLoginRequest("/api/security-code", { method: "POST" });
    securityQuestion.textContent = challenge.question;
    securityChallengeId.value = challenge.challengeId;
  } catch (error) {
    securityQuestion.textContent = "Security code unavailable";
    loginError.textContent = error.message;
  }
}

function chooseCoachingRole(role) {
  const details = {
    admin: { title: "Admin ID", placeholder: "coachadmin" },
    teacher: { title: "Teacher ID", placeholder: "Enter Teacher ID" },
    student: { title: "Student ID", placeholder: "Enter Student ID" }
  }[role];
  if (!details) return;
  document.querySelector("#coaching-login-role").value = role;
  document.querySelector("#coaching-login-id-label").textContent = details.title;
  const idInput = document.querySelector("#coaching-login-id");
  idInput.placeholder = details.placeholder;
  idInput.value = role === "admin" ? "coachadmin" : "";
  roleChooser.classList.add("hidden");
  loginForm.classList.remove("hidden");
  loginError.textContent = "";
  document.querySelector("#coaching-login-password").value = "";
  const passwordInput = document.querySelector("#coaching-login-password");
  const passwordLabel = document.querySelector("#coaching-login-password-label");
  if (role === "admin") {
    passwordLabel.textContent = "Password (registered 10-digit mobile number)";
    passwordInput.inputMode = "numeric";
    passwordInput.pattern = "[6-9][0-9]{9}";
    passwordInput.maxLength = 10;
  } else {
    passwordLabel.textContent = "Password";
    passwordInput.removeAttribute("inputmode");
    passwordInput.removeAttribute("pattern");
    passwordInput.maxLength = 64;
  }
  if (role === "admin") document.querySelector("#coaching-login-password").focus();
  else idInput.focus();
}

document.querySelectorAll("[data-coaching-role]").forEach((button) => {
  button.addEventListener("click", () => chooseCoachingRole(button.dataset.coachingRole));
});

document.querySelector("#coaching-login-back").addEventListener("click", () => {
  loginForm.reset();
  loginForm.classList.add("hidden");
  roleChooser.classList.remove("hidden");
  loginError.textContent = "";
});

document.querySelector("#coaching-security-refresh").addEventListener("click", () => {
  document.querySelector("#coaching-security-answer").value = "";
  loginError.textContent = "";
  refreshCoachingSecurityCode();
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginError.textContent = "";
  const formData = new FormData(loginForm);
  const payload = Object.fromEntries(formData.entries());
  try {
    await coachingLoginRequest("/api/coaching/login", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    window.location.assign("/coaching/dashboard");
  } catch (error) {
    loginError.textContent = error.message;
    document.querySelector("#coaching-security-answer").value = "";
    await refreshCoachingSecurityCode();
  }
});

refreshCoachingSecurityCode();
