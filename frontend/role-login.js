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
    managing_director: "/admin/dashboard",
    principal: "/admin/dashboard",
    director: "/admin/dashboard",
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
const managementRoleIds = {
  admin: "admin",
  managing_director: "managingdirector",
  principal: "principal",
  director: "director"
};
const managementRoleLabels = {
  admin: "Admin",
  managing_director: "Managing Director",
  principal: "Principal",
  director: "Director"
};
const loginIdLabelEl = document.querySelector("#login-id-label");
roleInputEl?.addEventListener("change", () => {
  const role = roleInputEl.value;
  if (managementRoleIds[role]) loginIdEl.value = managementRoleIds[role];
  if (loginIdLabelEl) loginIdLabelEl.textContent = `${managementRoleLabels[role] || "Account"} ID`;
});
if (["admin", "founder"].includes(roleInputEl?.value)) {
  loginPasswordEl?.focus();
} else {
  loginIdEl?.focus();
}

const changePasswordPanel = document.querySelector("#change-password-panel");
const changePasswordSubtitleEl = document.querySelector("#change-password-subtitle");
const toggleChangePasswordBtn = document.querySelector("#toggle-change-password-button");
const backToLoginBtn = document.querySelector("#back-to-login-button");
const changePasswordStep1Form = document.querySelector("#change-password-step1-form");
const changePasswordStep1Error = document.querySelector("#change-password-step1-error");
const changePasswordNextBtn = document.querySelector("#change-password-next-button");
const changePasswordBackStepBtn = document.querySelector("#change-password-back-step-button");
const changeStudentIdEl = document.querySelector("#change-student-id");
const changePasswordForm = document.querySelector("#change-password-form");
const changePasswordError = document.querySelector("#change-password-error");
const changePasswordSuccess = document.querySelector("#change-password-success");
const changePasswordSubmitBtn = document.querySelector("#change-password-submit-button");

let pendingPasswordChange = null;

const forgotPasswordPanel = document.querySelector("#forgot-password-panel");
const forgotPasswordBtn = document.querySelector("#forgot-password-button");
const forgotBackToLoginBtn = document.querySelector("#forgot-back-to-login-button");
const forgotBackStepBtn = document.querySelector("#forgot-back-step-button");
const forgotSubtitleEl = document.querySelector("#forgot-password-subtitle");
const forgotIdForm = document.querySelector("#forgot-id-form");
const forgotStudentIdEl = document.querySelector("#forgot-student-id");
const forgotIdError = document.querySelector("#forgot-id-error");
const forgotIdMentorNote = document.querySelector("#forgot-id-mentor-note");
const forgotIdSubmitBtn = document.querySelector("#forgot-id-submit-button");
const forgotActiveStudentIdEl = document.querySelector("#forgot-active-student-id");
const forgotVerifyForm = document.querySelector("#forgot-verify-form");
const forgotVerifyError = document.querySelector("#forgot-verify-error");
const forgotVerifySubmitBtn = document.querySelector("#forgot-verify-submit-button");
const forgotResetForm = document.querySelector("#forgot-reset-form");
const forgotResetBanner = document.querySelector("#forgot-reset-banner");
const forgotResetError = document.querySelector("#forgot-reset-error");
const forgotResetSuccess = document.querySelector("#forgot-reset-success");
const forgotResetSubmitBtn = document.querySelector("#forgot-reset-submit-button");
const resetNewPasswordEl = document.querySelector("#reset-new-password");

let activeResetToken = "";
let activeForgotStudentId = "";

function showChangePasswordStep1() {
  changePasswordStep1Form?.classList.remove("hidden");
  changePasswordForm?.classList.add("hidden");
  if (changePasswordSubtitleEl) {
    changePasswordSubtitleEl.textContent = "Enter your Student ID, old password, and new password.";
  }
  if (changePasswordStep1Error) changePasswordStep1Error.textContent = "";
  changePasswordError.textContent = "";
  changePasswordSuccess.textContent = "";
}

function showChangePasswordView() {
  if (!changePasswordPanel || !loginForm) return;
  pendingPasswordChange = null;
  loginForm.classList.add("hidden");
  forgotPasswordPanel?.classList.add("hidden");
  changePasswordPanel.classList.remove("hidden");
  showChangePasswordStep1();
  toggleChangePasswordBtn?.setAttribute("aria-expanded", "true");
  forgotPasswordBtn?.setAttribute("aria-expanded", "false");
  loginError.textContent = "";
  if (changeStudentIdEl && !changeStudentIdEl.value && loginIdEl?.value.trim()) {
    changeStudentIdEl.value = loginIdEl.value.trim();
  }
  if (changeStudentIdEl?.value.trim()) {
    document.querySelector("#old-password")?.focus();
  } else {
    changeStudentIdEl?.focus();
  }
}

function showForgotStep1() {
  activeForgotStudentId = "";
  activeResetToken = "";
  forgotIdForm?.classList.remove("hidden");
  forgotVerifyForm?.classList.add("hidden");
  forgotResetForm?.classList.add("hidden");
  if (forgotSubtitleEl) {
    forgotSubtitleEl.textContent = "Enter your Student ID to check your recovery options.";
  }
  if (forgotIdError) forgotIdError.textContent = "";
  if (forgotIdMentorNote) {
    forgotIdMentorNote.textContent = "";
    forgotIdMentorNote.classList.add("hidden");
  }
  forgotVerifyError.textContent = "";
  forgotResetError.textContent = "";
  forgotResetSuccess.textContent = "";
  if (forgotResetBanner) forgotResetBanner.textContent = "";
}

async function checkForgotStudentId(studentId) {
  if (forgotIdError) forgotIdError.textContent = "";
  if (forgotIdMentorNote) {
    forgotIdMentorNote.textContent = "";
    forgotIdMentorNote.classList.add("hidden");
  }
  const defaultText = forgotIdSubmitBtn?.dataset.defaultLabel || "Continue";
  if (forgotIdSubmitBtn) {
    forgotIdSubmitBtn.disabled = true;
    forgotIdSubmitBtn.textContent = "Checking...";
  }

  try {
    const result = await requestJson("/api/student/forgot-password/check", {
      method: "POST",
      body: JSON.stringify({ studentId })
    });
    if (!result.hasSecurityAnswers) {
      if (forgotIdMentorNote) {
        forgotIdMentorNote.textContent = result.message || "Security questions are not set up for this account yet. Please contact your class mentor to reset your password.";
        forgotIdMentorNote.classList.remove("hidden");
      }
      return;
    }
    activeForgotStudentId = result.studentId;
    if (forgotActiveStudentIdEl) forgotActiveStudentIdEl.textContent = result.studentId;
    forgotIdForm?.classList.add("hidden");
    forgotVerifyForm?.classList.remove("hidden");
    forgotVerifyForm?.reset();
    forgotVerifyError.textContent = "";
    if (forgotSubtitleEl) {
      forgotSubtitleEl.textContent = "Answer your 5 security questions to create a new password.";
    }
    document.querySelector("#forgot-dob")?.focus();
  } catch (error) {
    if (forgotIdError) forgotIdError.textContent = error.message;
  } finally {
    if (forgotIdSubmitBtn) {
      forgotIdSubmitBtn.disabled = false;
      forgotIdSubmitBtn.textContent = defaultText;
    }
  }
}

function showForgotPasswordView() {
  if (!forgotPasswordPanel || !loginForm) return;
  pendingPasswordChange = null;
  loginForm.classList.add("hidden");
  changePasswordPanel?.classList.add("hidden");
  forgotPasswordPanel.classList.remove("hidden");
  showForgotStep1();
  forgotPasswordBtn?.setAttribute("aria-expanded", "true");
  toggleChangePasswordBtn?.setAttribute("aria-expanded", "false");
  loginError.textContent = "";
  const prefilledId = loginIdEl?.value.trim() || "";
  if (forgotStudentIdEl) {
    forgotStudentIdEl.value = prefilledId;
  }
  if (prefilledId) {
    checkForgotStudentId(prefilledId);
  } else {
    forgotStudentIdEl?.focus();
  }
}

function showLoginView() {
  if (!loginForm) return;
  activeResetToken = "";
  activeForgotStudentId = "";
  pendingPasswordChange = null;
  changePasswordPanel?.classList.add("hidden");
  forgotPasswordPanel?.classList.add("hidden");
  loginForm.classList.remove("hidden");
  toggleChangePasswordBtn?.setAttribute("aria-expanded", "false");
  forgotPasswordBtn?.setAttribute("aria-expanded", "false");
  if (loginIdEl?.value.trim()) {
    loginPasswordEl?.focus();
  } else {
    loginIdEl?.focus();
  }
}

if (toggleChangePasswordBtn && changePasswordPanel) {
  toggleChangePasswordBtn.addEventListener("click", showChangePasswordView);
}

if (forgotPasswordBtn && forgotPasswordPanel) {
  forgotPasswordBtn.addEventListener("click", showForgotPasswordView);
}

if (backToLoginBtn) {
  backToLoginBtn.addEventListener("click", showLoginView);
}

if (forgotBackToLoginBtn) {
  forgotBackToLoginBtn.addEventListener("click", showLoginView);
}

if (forgotBackStepBtn) {
  forgotBackStepBtn.addEventListener("click", () => {
    showForgotStep1();
    forgotStudentIdEl?.focus();
  });
}

if (forgotIdForm) {
  forgotIdForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const studentId = String(forgotStudentIdEl?.value || "").trim();
    await checkForgotStudentId(studentId);
  });
}

if (changePasswordBackStepBtn) {
  changePasswordBackStepBtn.addEventListener("click", () => {
    showChangePasswordStep1();
    document.querySelector("#old-password")?.focus();
  });
}

if (changePasswordStep1Form) {
  changePasswordStep1Form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (changePasswordStep1Error) changePasswordStep1Error.textContent = "";
    const formData = new FormData(changePasswordStep1Form);
    const studentId = String(formData.get("studentId") || "").trim();
    const oldPassword = String(formData.get("oldPassword") || "").trim();
    const newPassword = String(formData.get("newPassword") || "").trim();
    const defaultText = changePasswordNextBtn?.dataset.defaultLabel || "Change Password";

    if (changePasswordNextBtn) {
      changePasswordNextBtn.disabled = true;
      changePasswordNextBtn.textContent = "Checking...";
    }

    try {
      await requestJson("/api/student/change-password/verify", {
        method: "POST",
        body: JSON.stringify({ studentId, oldPassword, newPassword })
      });
      pendingPasswordChange = { studentId, oldPassword, newPassword };
      changePasswordStep1Form.classList.add("hidden");
      changePasswordForm.classList.remove("hidden");
      changePasswordError.textContent = "";
      changePasswordSuccess.textContent = "";
      if (changePasswordSubtitleEl) {
        changePasswordSubtitleEl.textContent = "Step 2 of 2: Set your 5 security questions.";
      }
      document.querySelector("#sec-dob")?.focus();
    } catch (error) {
      if (changePasswordStep1Error) changePasswordStep1Error.textContent = error.message;
    } finally {
      if (changePasswordNextBtn) {
        changePasswordNextBtn.disabled = false;
        changePasswordNextBtn.textContent = defaultText;
      }
    }
  });
}

if (changePasswordForm) {
  changePasswordForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    changePasswordError.textContent = "";
    changePasswordSuccess.textContent = "";
    if (!pendingPasswordChange) {
      showChangePasswordStep1();
      if (changePasswordStep1Error) {
        changePasswordStep1Error.textContent = "Please enter your Student ID, old password, and new password first.";
      }
      return;
    }
    const formData = new FormData(changePasswordForm);
    const submittedStudentId = pendingPasswordChange.studentId;
    const defaultText = changePasswordSubmitBtn?.dataset.defaultLabel || "Save & Change Password";

    if (changePasswordSubmitBtn) {
      changePasswordSubmitBtn.disabled = true;
      changePasswordSubmitBtn.textContent = "Saving...";
    }

    try {
      const result = await requestJson("/api/student/change-password", {
        method: "POST",
        body: JSON.stringify({
          studentId: submittedStudentId,
          oldPassword: pendingPasswordChange.oldPassword,
          newPassword: pendingPasswordChange.newPassword,
          dob: String(formData.get("dob") || "").trim(),
          favouriteColor: String(formData.get("favouriteColor") || "").trim(),
          favouriteTeacher: String(formData.get("favouriteTeacher") || "").trim(),
          favouriteFood: String(formData.get("favouriteFood") || "").trim(),
          favouriteHobby: String(formData.get("favouriteHobby") || "").trim()
        })
      });
      pendingPasswordChange = null;
      if (loginIdEl && submittedStudentId) loginIdEl.value = submittedStudentId;
      if (loginPasswordEl) loginPasswordEl.value = "";
      changePasswordSuccess.textContent = result.message || "Password changed successfully.";
      changePasswordForm.reset();
      changePasswordStep1Form?.reset();
    } catch (error) {
      changePasswordError.textContent = error.message;
    } finally {
      if (changePasswordSubmitBtn) {
        changePasswordSubmitBtn.disabled = false;
        changePasswordSubmitBtn.textContent = defaultText;
      }
    }
  });
}

if (forgotVerifyForm) {
  forgotVerifyForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    forgotVerifyError.textContent = "";
    const formData = new FormData(forgotVerifyForm);
    const defaultText = forgotVerifySubmitBtn?.dataset.defaultLabel || "Verify Answers";

    if (forgotVerifySubmitBtn) {
      forgotVerifySubmitBtn.disabled = true;
      forgotVerifySubmitBtn.textContent = "Verifying...";
    }

    try {
      const result = await requestJson("/api/student/forgot-password/verify", {
        method: "POST",
        body: JSON.stringify({
          studentId: activeForgotStudentId || String(forgotStudentIdEl?.value || "").trim(),
          dob: String(formData.get("dob") || "").trim(),
          favouriteColor: String(formData.get("favouriteColor") || "").trim(),
          favouriteTeacher: String(formData.get("favouriteTeacher") || "").trim(),
          favouriteFood: String(formData.get("favouriteFood") || "").trim(),
          favouriteHobby: String(formData.get("favouriteHobby") || "").trim()
        })
      });
      activeResetToken = result.resetToken;
      if (loginIdEl && result.studentId) loginIdEl.value = result.studentId;
      forgotVerifyForm.classList.add("hidden");
      forgotResetForm.classList.remove("hidden");
      forgotResetForm.reset();
      forgotResetError.textContent = "";
      forgotResetSuccess.textContent = "";
      if (forgotSubtitleEl) {
        forgotSubtitleEl.textContent = "Identity verified. Create your new password below.";
      }
      if (forgotResetBanner) {
        forgotResetBanner.textContent = result.message || "All 5 answers verified! Now create your new password.";
      }
      resetNewPasswordEl?.focus();
    } catch (error) {
      forgotVerifyError.textContent = error.message;
    } finally {
      if (forgotVerifySubmitBtn) {
        forgotVerifySubmitBtn.disabled = false;
        forgotVerifySubmitBtn.textContent = defaultText;
      }
    }
  });
}

if (forgotResetForm) {
  forgotResetForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    forgotResetError.textContent = "";
    forgotResetSuccess.textContent = "";
    const formData = new FormData(forgotResetForm);
    const defaultText = forgotResetSubmitBtn?.dataset.defaultLabel || "Create New Password";

    if (forgotResetSubmitBtn) {
      forgotResetSubmitBtn.disabled = true;
      forgotResetSubmitBtn.textContent = "Updating password...";
    }

    try {
      const result = await requestJson("/api/student/forgot-password/reset", {
        method: "POST",
        body: JSON.stringify({
          resetToken: activeResetToken,
          newPassword: String(formData.get("newPassword") || "").trim(),
          confirmPassword: String(formData.get("confirmPassword") || "").trim()
        })
      });
      activeResetToken = "";
      if (loginIdEl && result.studentId) loginIdEl.value = result.studentId;
      if (loginPasswordEl) loginPasswordEl.value = "";
      if (forgotResetBanner) forgotResetBanner.textContent = "";
      forgotResetSuccess.textContent = result.message || "Password reset successfully!";
      forgotResetForm.reset();
    } catch (error) {
      forgotResetError.textContent = error.message;
    } finally {
      if (forgotResetSubmitBtn) {
        forgotResetSubmitBtn.disabled = false;
        forgotResetSubmitBtn.textContent = defaultText;
      }
    }
  });
}
