const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { after, test } = require("node:test");
const {
  decryptStudentPassword,
  encryptStudentPassword,
  validateStudentPasswordEncryptionKey
} = require("../database/student-passwords");

const originalKey = process.env.STUDENT_PASSWORD_ENCRYPTION_KEY;

function setTestKey() {
  process.env.STUDENT_PASSWORD_ENCRYPTION_KEY = crypto.randomBytes(32).toString("base64");
}

after(() => {
  if (originalKey === undefined) delete process.env.STUDENT_PASSWORD_ENCRYPTION_KEY;
  else process.env.STUDENT_PASSWORD_ENCRYPTION_KEY = originalKey;
});

test("encrypts passwords with unique ciphertext and decrypts them", () => {
  setTestKey();
  const first = encryptStudentPassword("student-secret-123");
  const second = encryptStudentPassword("student-secret-123");

  assert.notEqual(first, second);
  assert.equal(decryptStudentPassword(first), "student-secret-123");
});

test("rejects modified encrypted password data", () => {
  setTestKey();
  const parts = encryptStudentPassword("student-secret-123").split(":");
  parts[1] = Buffer.alloc(12).toString("base64");

  assert.throws(() => decryptStudentPassword(parts.join(":")));
});

test("requires a persistent 32-byte encryption key", () => {
  delete process.env.STUDENT_PASSWORD_ENCRYPTION_KEY;
  assert.throws(() => validateStudentPasswordEncryptionKey(), /STUDENT_PASSWORD_ENCRYPTION_KEY/);

  process.env.STUDENT_PASSWORD_ENCRYPTION_KEY = "not-a-key";
  assert.throws(() => encryptStudentPassword("student-secret-123"), /32-byte key/);
});
