const loginForm = document.querySelector("#login-form");
const loginError = document.querySelector("#login-error");
const questionEl = document.querySelector("#security-code-question");
const challengeIdEl = document.querySelector("#security-code-challenge-id");
const answerEl = document.querySelector("#security-code-answer");
const refreshBtn = document.querySelector("#refresh-security-code");
const submitBtn = document.querySelector("#login-submit-button");
const loginIdEl = document.querySelector("#login-id");
const loginPasswordEl = document.querySelector("#login-password");
const roleInputEl = document.querySelector("#login-role");

function dashboardPathForRole(role) {
  return {
    admin: "/admin/dashboard",
    founder: "/founder/dashboard",
    teacher: "/teacher/dashboard",
    student: "/student/dashboard",
    driver: "/driver/dashboard"
  }[role] || "/";
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("The server returned an unexpected response. Please make sure the server is running and refresh.");
  }
  if (!response.ok) {
    throw new Error(data.error || "Could not complete request.");
  }
  return data;
}

async function loadSecurityCode() {
  questionEl.textContent = "Loading...";
  try {
    const challenge = await requestJson("/api/security-code", { method: "POST" });
    questionEl.textContent = challenge.question;
    challengeIdEl.value = challenge.challengeId;
  } catch (error) {
    questionEl.textContent = "Unavailable";
    loginError.textContent = error.message;
  }
}

if (refreshBtn) {
  refreshBtn.addEventListener("click", () => {
    loginError.textContent = "";
    answerEl.value = "";
    loadSecurityCode();
  });
}

if (loginForm) {
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    loginError.textContent = "";
    const formData = new FormData(loginForm);
    const role = formData.get("role");
    const defaultText = submitBtn?.dataset.defaultLabel || "Login";

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Signing in...";
    }

    try {
      const { user } = await requestJson("/api/login", {
        method: "POST",
        body: JSON.stringify({
          role,
          username: String(formData.get("username") || "").trim(),
          password: String(formData.get("password") || "").trim(),
          securityCode: String(formData.get("securityCode") || "").trim(),
          challengeId: String(formData.get("challengeId") || "")
        })
      });
      window.location.assign(dashboardPathForRole(user.role));
    } catch (error) {
      loginError.textContent = error.message;
      answerEl.value = "";
      await loadSecurityCode();
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = defaultText;
      }
    }
  });
}

loadSecurityCode();
if (["admin", "founder"].includes(roleInputEl?.value)) {
  loginPasswordEl?.focus();
} else {
  loginIdEl?.focus();
}
