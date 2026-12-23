(() => {
  const mount = document.createElement("div");
  mount.className = "glori-widget";
  mount.innerHTML = `
    <button class="glori-launcher" type="button" aria-expanded="false" aria-controls="glori-panel">
      <span class="glori-mark" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="12"/><ellipse cx="16" cy="16" rx="5.5" ry="12" transform="rotate(45 16 16)"/><path d="M16 7.5v17M7.5 16h17"/><circle cx="16" cy="16" r="2.3"/></svg></span>
      <span>Ask Glori</span>
    </button>
    <section id="glori-panel" class="glori-panel hidden" aria-label="Glori student assistant">
      <header class="glori-header">
        <span class="glori-mark" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="12"/><ellipse cx="16" cy="16" rx="5.5" ry="12" transform="rotate(45 16 16)"/><path d="M16 7.5v17M7.5 16h17"/><circle cx="16" cy="16" r="2.3"/></svg></span>
        <div>
          <strong>Glori</strong>
          <small id="glori-subtitle">Student Help Guide</small>
        </div>
        <button class="glori-close" type="button" aria-label="Close Glori">×</button>
      </header>
      <div class="glori-messages" aria-live="polite"></div>
      <div class="glori-suggestions" id="glori-suggestions"></div>
      <form class="glori-form" id="glori-form">
        <label class="glori-sr-only" for="glori-question">Ask Glori</label>
        <input id="glori-question" name="question" maxlength="500" placeholder="Choose language first…" autocomplete="off" required disabled>
        <button type="submit" id="glori-send" disabled>Send</button>
      </form>
      <p class="glori-note" id="glori-note">Glori helps students use the Student Portal.</p>
    </section>`;
  document.body.append(mount);

  const panel = mount.querySelector("#glori-panel");
  const launcher = mount.querySelector(".glori-launcher");
  const messages = mount.querySelector(".glori-messages");
  const suggestions = mount.querySelector("#glori-suggestions");
  const subtitle = mount.querySelector("#glori-subtitle");
  const note = mount.querySelector("#glori-note");
  const form = mount.querySelector("#glori-form");
  const input = mount.querySelector("#glori-question");
  const sendBtn = mount.querySelector("#glori-send");

  let lang = null; // "en" | "hi"
  let history = [];
  let busy = false;

  const COPY = {
    en: {
      subtitle: "Student AI Guide",
      note: "For students only. Internal school details are never shared.",
      placeholder: "Ask anything about the Student Portal…",
      send: "Send",
      thinking: "Thinking…",
      welcome: "Hi! I am Glori, your Student Portal AI guide. Ask me anything about using the Student section.",
      chips: [
        ["How to log in", "How do I log in as a student?"],
        ["5 Security Questions", "What is the use of those 5 security questions?"],
        ["View attendance", "How do I check my attendance?"],
        ["Need my mentor", "I am stuck, tell me my mentor's name"]
      ],
      error: "Could not reach Glori right now. Please try again in a moment."
    },
    hi: {
      subtitle: "छात्र AI गाइड",
      note: "यह केवल छात्रों के लिए है। कोई आंतरिक जानकारी साझा नहीं की जाती।",
      placeholder: "Student section के बारे में कुछ भी पूछें…",
      send: "भेजें",
      thinking: "सोच रही हूँ…",
      welcome: "नमस्ते! मैं Glori हूँ, आपकी Student Portal AI गाइड। Student section इस्तेमाल करने के बारे में कुछ भी पूछें।",
      chips: [
        ["लॉगिन कैसे करें", "Student login kaise kare?"],
        ["5 सुरक्षा सवाल", "Those 5 security questions ka kya use hai?"],
        ["Attendance देखें", "Apni attendance kaise dekhe?"],
        ["Mentor का नाम", "Mujhe samajh nahi aa raha, mentor ka naam bataye"]
      ],
      error: "अभी Glori से संपर्क नहीं हो पाया। कृपया थोड़ी देर बाद दोबारा कोशिश करें।"
    }
  };

  function addMessage(text, kind) {
    const item = document.createElement("p");
    item.className = `glori-message ${kind === "user" ? "glori-user" : "glori-reply"}`;
    item.textContent = text;
    messages.append(item);
    messages.scrollTop = messages.scrollHeight;
    return item;
  }

  function renderLanguageChoice() {
    messages.innerHTML = "";
    suggestions.innerHTML = "";
    lang = null;
    history = [];
    input.disabled = true;
    sendBtn.disabled = true;
    input.placeholder = "Choose language first…";
    sendBtn.textContent = "Send";
    subtitle.textContent = "Student AI Guide";
    note.textContent = "Choose English or Hindi to continue.";

    addMessage("Namaste! Please choose your preferred language:\nकृपया अपनी पसंदीदा भाषा चुनें:", "reply");

    [["English", "en"], ["हिन्दी (Hindi)", "hi"]].forEach(([label, code]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.addEventListener("click", () => selectLanguage(code));
      suggestions.append(btn);
    });
  }

  function renderChips() {
    suggestions.innerHTML = "";
    COPY[lang].chips.forEach(([label, prompt]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.addEventListener("click", () => handleUserText(prompt));
      suggestions.append(btn);
    });
    const switchBtn = document.createElement("button");
    switchBtn.type = "button";
    switchBtn.textContent = lang === "en" ? "हिन्दी" : "English";
    switchBtn.addEventListener("click", () => selectLanguage(lang === "en" ? "hi" : "en"));
    suggestions.append(switchBtn);
  }

  function selectLanguage(nextLang) {
    lang = nextLang;
    history = [];
    const t = COPY[lang];
    messages.innerHTML = "";
    subtitle.textContent = t.subtitle;
    note.textContent = t.note;
    input.disabled = false;
    sendBtn.disabled = false;
    input.placeholder = t.placeholder;
    sendBtn.textContent = t.send;
    addMessage(t.welcome, "reply");
    renderChips();
    input.focus();
  }

  async function handleUserText(rawText) {
    if (!lang || busy) return;
    const text = rawText.trim();
    if (!text) return;
    const t = COPY[lang];
    busy = true;
    input.disabled = true;
    sendBtn.disabled = true;

    addMessage(text, "user");
    const thinkingEl = addMessage(t.thinking, "reply");

    try {
      const response = await fetch("/api/glori/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          language: lang,
          history: history.slice(-8)
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        thinkingEl.textContent = data.error || t.error;
        return;
      }
      const reply = data.reply || t.error;
      thinkingEl.textContent = reply;
      history.push({ role: "user", text });
      history.push({ role: "assistant", text: reply });
      if (history.length > 16) history = history.slice(-16);
    } catch {
      thinkingEl.textContent = t.error;
    } finally {
      busy = false;
      input.disabled = false;
      sendBtn.disabled = false;
      messages.scrollTop = messages.scrollHeight;
      input.focus();
    }
  }

  function open(visible) {
    panel.classList.toggle("hidden", !visible);
    launcher.setAttribute("aria-expanded", String(visible));
    if (visible && !lang) {
      renderLanguageChoice();
    } else if (visible) {
      input.focus();
    }
  }

  launcher.addEventListener("click", () => open(panel.classList.contains("hidden")));
  mount.querySelector(".glori-close").addEventListener("click", () => open(false));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const question = input.value;
    input.value = "";
    await handleUserText(question);
  });
})();
