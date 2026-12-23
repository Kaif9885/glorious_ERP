const crypto = require("node:crypto");

const CLASS_LABELS = Object.freeze({
  [-2]: "Nursery",
  [-1]: "LKG",
  0: "UKG"
});

function classLabel(classNumber) {
  const num = Number(classNumber);
  if (Object.hasOwn(CLASS_LABELS, num)) return CLASS_LABELS[num];
  return `Class ${num}`;
}

function generateTemporaryStudentPassword() {
  return `Ghs${crypto.randomBytes(6).toString("hex")}`;
}

function isValidMobile(value) {
  return typeof value === "string" && /^[6-9]\d{9}$/.test(value.trim());
}

function isValidClassNumber(value) {
  const num = Number(value);
  return Number.isSafeInteger(num) && num >= -2 && num <= 10;
}

function isValidRollNumber(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,20}$/.test(value.trim());
}

function validateReferralPayload(body) {
  const { name, studentName, mobileNumber, area, notes = "" } = body || {};
  const className = typeof body?.className === "string" ? body.className : body?.position;

  if (typeof name !== "string" || !name.trim() || name.trim().length > 100) {
    return { error: "Referred person's name is required." };
  }
  if (!isValidMobile(mobileNumber)) {
    return { error: "Enter a valid 10-digit mobile number." };
  }
  if (typeof studentName !== "string" || !studentName.trim() || studentName.trim().length > 100) {
    return { error: "Enter the student's name." };
  }
  if (typeof className !== "string" || !className.trim() || className.trim().length > 100) {
    return { error: "Choose the student's class." };
  }
  if (typeof area !== "string" || !area.trim() || area.trim().length > 100) {
    return { error: "Enter the area." };
  }
  if (typeof notes !== "string" || notes.length > 1000) {
    return { error: "Notes must be 1000 characters or fewer." };
  }

  return {
    data: {
      name: name.trim(),
      studentName: studentName.trim(),
      mobileNumber: mobileNumber.trim(),
      className: className.trim(),
      area: area.trim(),
      notes: notes.trim()
    }
  };
}

function validateStudentCorePayload(body, { requireRoll = false, requireArea = false } = {}) {
  const rawName = typeof body?.name === "string" ? body.name : body?.firstName;
  const rawMobile = typeof body?.mobile === "string" ? body.mobile : body?.mobileNo;
  const name = typeof rawName === "string" ? rawName.trim() : "";
  const mobile = typeof rawMobile === "string" ? rawMobile.trim() : "";
  const rollNumber = typeof body?.rollNumber === "string" ? body.rollNumber.trim() : "";
  const area = typeof body?.area === "string" ? body.area.trim() : "";
  const classNumber = Number(body?.classNumber);

  if (!name || name.length > 100) {
    return { error: "Enter the student's name (100 characters or fewer)." };
  }
  if (!isValidClassNumber(classNumber)) {
    return { error: "Choose a class from Nursery to Class 10." };
  }
  if (requireRoll && !rollNumber) {
    return { error: "Enter a roll number." };
  }
  if (rollNumber && !isValidRollNumber(rollNumber)) {
    return { error: "Roll number can use letters, numbers, - or _." };
  }
  if (!isValidMobile(mobile)) {
    return { error: "Enter a valid 10-digit mobile number." };
  }
  if (requireArea && !area) {
    return { error: "Enter the student's area." };
  }
  if (area.length > 120) {
    return { error: "Area must be 120 characters or fewer." };
  }

  return {
    data: { name, classNumber, rollNumber, mobile, area }
  };
}

module.exports = {
  classLabel,
  generateTemporaryStudentPassword,
  isValidClassNumber,
  isValidMobile,
  isValidRollNumber,
  validateReferralPayload,
  validateStudentCorePayload
};
