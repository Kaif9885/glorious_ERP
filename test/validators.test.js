const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  classLabel,
  generateTemporaryStudentPassword,
  validateReferralPayload,
  validateStudentCorePayload
} = require("../backend/validators");

test("classLabel formats pre-primary and numbered classes", () => {
  assert.equal(classLabel(-2), "Nursery");
  assert.equal(classLabel(-1), "LKG");
  assert.equal(classLabel(0), "UKG");
  assert.equal(classLabel(5), "Class 5");
});

test("generateTemporaryStudentPassword returns secure Ghs-prefixed password", () => {
  const first = generateTemporaryStudentPassword();
  const second = generateTemporaryStudentPassword();
  assert.match(first, /^Ghs[a-f0-9]{12}$/);
  assert.notEqual(first, second);
});

test("validateReferralPayload accepts unified fields and legacy position alias", () => {
  const valid = validateReferralPayload({
    name: "Ramesh Kumar",
    studentName: "Aarav Kumar",
    className: "Class 4",
    mobileNumber: "9876543210",
    area: "Station Road",
    notes: "Referred by neighbour"
  });
  assert.equal(valid.error, undefined);
  assert.equal(valid.data.studentName, "Aarav Kumar");
  assert.equal(valid.data.className, "Class 4");
  assert.equal(valid.data.area, "Station Road");

  const withAlias = validateReferralPayload({
    name: "Sita Devi",
    studentName: "Ananya",
    position: "Class 2",
    mobileNumber: "9876543211",
    area: "Main Market"
  });
  assert.equal(withAlias.error, undefined);
  assert.equal(withAlias.data.className, "Class 2");
  assert.equal(withAlias.data.notes, "");

  const missingStudent = validateReferralPayload({
    name: "Sita Devi",
    className: "Class 2",
    mobileNumber: "9876543211",
    area: "Main Market"
  });
  assert.match(missingStudent.error, /student's name/i);
});

test("validateStudentCorePayload normalizes name/firstName and mobile/mobileNo", () => {
  const fromMentor = validateStudentCorePayload({
    firstName: "Priya",
    classNumber: 3,
    mobile: "9812345678",
    area: "Civil Lines"
  });
  assert.equal(fromMentor.error, undefined);
  assert.equal(fromMentor.data.name, "Priya");
  assert.equal(fromMentor.data.mobile, "9812345678");
  assert.equal(fromMentor.data.area, "Civil Lines");

  const fromDev = validateStudentCorePayload({
    name: "Rohan",
    classNumber: -2,
    rollNumber: "N-01",
    mobileNo: "9812345679"
  }, { requireRoll: true });
  assert.equal(fromDev.error, undefined);
  assert.equal(fromDev.data.classNumber, -2);
  assert.equal(fromDev.data.rollNumber, "N-01");
});
