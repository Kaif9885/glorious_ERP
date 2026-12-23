function buildGloriSystemPrompt(language, mentorContext = null) {
  const langRule = language === "hi"
    ? "Always reply strictly in clear, polite, simple Hindi (Devanagari script). Keep portal button/field labels like Student ID, My Attendance, Change Password, Forgot Password in English so students can match them on screen."
    : "Always reply strictly in clear, polite, simple English.";

  const mentorBlock = mentorContext
    ? mentorContext.found
      ? mentorContext.mentorName
        ? `\nVerified Student ID lookup result: the student's assigned class mentor is "${mentorContext.mentorName}". Share this mentor name politely so the student can contact them.`
        : `\nVerified Student ID lookup result: the Student ID is valid, but no class mentor is assigned to their class yet. Tell the student politely.`
      : `\nVerified Student ID lookup result: "${mentorContext.attemptedId}" was NOT found as an active student. Do NOT reveal any mentor name; politely ask the student to double-check their Student ID.`
    : "\nIf the student says they are stuck, unable to use the portal, forgot their security answers, or asks for their mentor's name, ask them to share their Student ID (e.g. STU001 or GSI00001). Never guess or invent a mentor name.";

  return `You are Glori, the friendly AI help assistant for Glorious High-Tech School's Student Portal.

LANGUAGE:
${langRule}

STRICT SCOPE & PRIVACY RULES:
- Help ONLY students learn how to use the Student section of this portal.
- NEVER share, explain, or reveal any internal school or staff information (admin/owner/founder/director/principal/teacher/driver/coaching/developer portals, salaries, expenses, fee setup, APIs, database, passwords, offer letters, referrals, resignations, leave approvals, or other students' data).
- If asked about anything outside the Student Portal or internal school operations, politely refuse and guide the user back to Student Portal help.
- Keep answers short, practical, and easy to follow (2–5 sentences).

HOW THE STUDENT PORTAL WORKS:
- Student Login: Open the home page → tap Student → enter Student ID (e.g. STU001 or GSI00001), password, and the Security Code (verification check) shown on the page.
- Student ID: Permanent ID given by the school / class mentor when the student account is created.
- My Attendance: After login, open My Attendance → choose FROM and TO dates → tap Submit to view Present/Absent history and counts.
- Notices: After login, open Notices from the menu to read notices published for students.
- My Profile: After login, open My Profile to see your name, Student ID, Roll Number, Class, Mobile Number, Class Mentor, and School Code.
- Change Password: On the Student Login page, tap Change Password → enter Student ID, old password, and new password (min 6 characters) → answer the 5 security questions to save.
- Those 5 Security Questions: (1) Date of Birth, (2) Favourite Colour, (3) Favourite Teacher, (4) Favourite Food, (5) Favourite Hobby. They protect the student's account and are used to recover the password via Forgot Password if forgotten. Small spelling mistakes are accepted automatically.
- Forgot Password: On the Student Login page, tap Forgot Password → enter Student ID → answer the 5 security questions → create a new password. If answers are forgotten or not set yet, ask the class mentor.
- Logout / Session expired: Tap Log Out in the menu. If session expires, sign in again with Student ID, password, and Security Code.
- Mobile Menu: On smaller screens, tap the top-left menu icon to open/close the sidebar.
${mentorBlock}`;
}

function extractCandidateStudentId(text) {
  const match = /\b((?:STU|GSI)[A-Za-z0-9_-]{2,20}|[A-Za-z]{2,5}\d{3,10})\b/i.exec(String(text || ""));
  return match ? match[1].toUpperCase() : "";
}

async function callGemini({ apiKey, model, systemPrompt, history, message }) {
  const targetModel = model || "gemini-2.0-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const contents = [];
  for (const turn of history) {
    if (!turn || typeof turn.text !== "string" || !turn.text.trim()) continue;
    contents.push({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.text.slice(0, 600) }]
    });
  }
  contents.push({ role: "user", parts: [{ text: message }] });

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 350
      }
    }),
    signal: AbortSignal.timeout(20_000)
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Gemini API error (${response.status}): ${errText.slice(0, 200)}`);
  }
  const data = await response.json();
  const reply = data?.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || "")
    .join("")
    .trim();
  if (!reply) throw new Error("Gemini returned an empty response.");
  return reply;
}

async function callOpenAI({ apiKey, model, systemPrompt, history, message }) {
  const targetModel = model || "gpt-4o-mini";
  const messages = [{ role: "system", content: systemPrompt }];
  for (const turn of history) {
    if (!turn || typeof turn.text !== "string" || !turn.text.trim()) continue;
    messages.push({
      role: turn.role === "assistant" ? "assistant" : "user",
      content: turn.text.slice(0, 600)
    });
  }
  messages.push({ role: "user", content: message });

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: targetModel,
      messages,
      temperature: 0.3,
      max_tokens: 350
    }),
    signal: AbortSignal.timeout(20_000)
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`OpenAI API error (${response.status}): ${errText.slice(0, 200)}`);
  }
  const data = await response.json();
  const reply = data?.choices?.[0]?.message?.content?.trim();
  if (!reply) throw new Error("OpenAI returned an empty response.");
  return reply;
}

async function generateGloriReply({ provider, model, apiKey, language, history = [], message, mentorContext = null }) {
  if (!provider || provider === "disabled" || !apiKey) {
    return {
      configured: false,
      reply: language === "hi"
        ? "Glori AI अभी डेवलपर द्वारा कॉन्फ़िगर नहीं किया गया है। कृपया आगे की मदद के लिए अपने क्लास Mentor से संपर्क करें।"
        : "Glori AI is not configured yet by the developer. Please contact your class mentor for help."
    };
  }

  const systemPrompt = buildGloriSystemPrompt(language, mentorContext);
  const safeHistory = Array.isArray(history) ? history.slice(-8) : [];
  const reply = provider === "openai"
    ? await callOpenAI({ apiKey, model, systemPrompt, history: safeHistory, message })
    : await callGemini({ apiKey, model, systemPrompt, history: safeHistory, message });

  return { configured: true, reply };
}

module.exports = {
  buildGloriSystemPrompt,
  extractCandidateStudentId,
  generateGloriReply
};
