const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  buildGloriSystemPrompt,
  extractCandidateStudentId,
  generateGloriReply
} = require("../backend/glori-ai");
const { SETTING_DEFINITIONS } = require("../backend/settings");

test("SETTING_DEFINITIONS marks GLORI_API_KEY as secret and includes runtime settings", () => {
  const apiKeyDef = SETTING_DEFINITIONS.find((d) => d.key === "GLORI_API_KEY");
  assert.ok(apiKeyDef);
  assert.equal(apiKeyDef.secret, true);
  assert.ok(SETTING_DEFINITIONS.some((d) => d.key === "GLORI_PROVIDER"));
  assert.ok(SETTING_DEFINITIONS.some((d) => d.key === "ALLOWED_ORIGINS"));
  assert.ok(SETTING_DEFINITIONS.some((d) => d.key === "TEACHER_ATTENDANCE_LAT"));
});

test("extractCandidateStudentId detects valid Student IDs inside natural messages", () => {
  assert.equal(extractCandidateStudentId("my id is STU001 please help"), "STU001");
  assert.equal(extractCandidateStudentId("GSI00012"), "GSI00012");
  assert.equal(extractCandidateStudentId("what is the use of those 5 questions"), "");
});

test("buildGloriSystemPrompt enforces language, student-only scope, and mentor lookup", () => {
  const enPrompt = buildGloriSystemPrompt("en", { found: true, mentorName: "Mrs. Kavita Joshi" });
  assert.match(enPrompt, /simple English/i);
  assert.match(enPrompt, /5 Security Questions/i);
  assert.match(enPrompt, /Mrs\. Kavita Joshi/);
  assert.match(enPrompt, /NEVER share, explain, or reveal any internal/i);

  const hiPrompt = buildGloriSystemPrompt("hi", { found: false, attemptedId: "BAD999" });
  assert.match(hiPrompt, /Hindi/i);
  assert.match(hiPrompt, /NOT found/i);
});

test("generateGloriReply returns clear unconfigured message when API key is missing", async () => {
  const en = await generateGloriReply({ provider: "gemini", apiKey: "", language: "en", message: "hi" });
  assert.equal(en.configured, false);
  assert.match(en.reply, /not configured/i);

  const hi = await generateGloriReply({ provider: "disabled", apiKey: "abc", language: "hi", message: "hi" });
  assert.equal(hi.configured, false);
  assert.match(hi.reply, /Mentor/);
});
