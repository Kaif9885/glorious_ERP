const crypto = require("node:crypto");

function getEncryptionKey() {
  const encodedKey = process.env.STUDENT_PASSWORD_ENCRYPTION_KEY;
  if (!encodedKey) {
    throw new Error("Set STUDENT_PASSWORD_ENCRYPTION_KEY to a persistent base64-encoded 32-byte key.");
  }

  const key = Buffer.from(encodedKey, "base64");
  if (key.length !== 32 || key.toString("base64") !== encodedKey) {
    throw new Error("STUDENT_PASSWORD_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  }
  return key;
}

function validateStudentPasswordEncryptionKey() {
  getEncryptionKey();
}

function encryptStudentPassword(password) {
  if (typeof password !== "string" || password.length === 0) {
    throw new TypeError("Student password must be a non-empty string.");
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(password, "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    ciphertext.toString("base64")
  ].join(":");
}

function decryptStudentPassword(encryptedPassword) {
  if (typeof encryptedPassword !== "string") {
    throw new TypeError("Encrypted student password is invalid.");
  }

  const [version, encodedIv, encodedTag, encodedCiphertext, extra] = encryptedPassword.split(":");
  if (version !== "v1" || !encodedIv || !encodedTag || !encodedCiphertext || extra !== undefined) {
    throw new Error("Encrypted student password has an unsupported format.");
  }

  const iv = Buffer.from(encodedIv, "base64");
  const authTag = Buffer.from(encodedTag, "base64");
  const ciphertext = Buffer.from(encodedCiphertext, "base64");
  if (iv.length !== 12 || authTag.length !== 16) {
    throw new Error("Encrypted student password has an invalid authentication header.");
  }

  const decipher = crypto.createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

module.exports = {
  decryptStudentPassword,
  encryptStudentPassword,
  validateStudentPasswordEncryptionKey
};
