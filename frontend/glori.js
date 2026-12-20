(() => {
  const mount = document.createElement("div");
  mount.className = "glori-widget";
  mount.innerHTML = `
    <button class="glori-launcher" type="button" aria-expanded="false" aria-controls="glori-panel">
      <span class="glori-mark" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="12"/><ellipse cx="16" cy="16" rx="5.5" ry="12" transform="rotate(45 16 16)"/><path d="M16 7.5v17M7.5 16h17"/><circle cx="16" cy="16" r="2.3"/></svg></span>
      <span>Ask Glori</span>
    </button>
    <section id="glori-panel" class="glori-panel hidden" aria-label="Glori portal assistant">
      <header class="glori-header"><span class="glori-mark" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="12"/><ellipse cx="16" cy="16" rx="5.5" ry="12" transform="rotate(45 16 16)"/><path d="M16 7.5v17M7.5 16h17"/><circle cx="16" cy="16" r="2.3"/></svg></span><div><strong>Glori</strong><small>Glorious portal guide</small></div><button class="glori-close" type="button" aria-label="Close Glori">×</button></header>
      <div class="glori-messages" aria-live="polite"><p class="glori-message glori-reply">Namaste! Main Glori hoon. Portal mein student, teacher, attendance, fees aur login ke steps poochhiye.</p></div>
      <div class="glori-suggestions"><button type="button" data-glori-prompt="Student admission kaise kare">Student admission</button><button type="button" data-glori-prompt="Teacher add aur offer letter kaise kare">Teacher add</button><button type="button" data-glori-prompt="Attendance kaise dekhe">Attendance</button><button type="button" data-glori-prompt="Fee collection kaise kare">Fee collection</button></div>
      <form class="glori-form"><label class="glori-sr-only" for="glori-question">Ask Glori</label><input id="glori-question" name="question" maxlength="300" placeholder="Apna sawaal likhiye…" autocomplete="off" required><button type="submit">Send</button></form>
      <p class="glori-note">Glori gives help for using this portal.</p>
    </section>`;
  document.body.append(mount);

  const panel = mount.querySelector("#glori-panel");
  const launcher = mount.querySelector(".glori-launcher");
  const messages = mount.querySelector(".glori-messages");
  const input = mount.querySelector("#glori-question");
  const homeCard = document.querySelector(".glori-home-card");
  const homeMessages = document.querySelector("#glori-home-messages");
  const answerFor = (question) => {
    const q = question.toLocaleLowerCase();
    if (/admission|student add|add student|student form/.test(q)) return "School Admin mein Admission → Admission Form kholiye. Student name, class, mobile, area aur admission, transport, tuition aur exam fees bhariye, phir save kijiye. Coaching mein Admin → Add new student se class, mobile, medium, Student ID aur password bhar kar save karein.";
    if (/teacher|offer|salary/.test(q)) return "School Admin mein Teachers → Add Teachers kholiye. Teacher details aur salary bhariye; Teacher ID/password automatically banenge aur save ke baad offer letter download hoga. Coaching Admin → Add new teacher mein name, class group (Class 7-10 ya 11-12), subject, CBSE/BSEB medium aur mobile bhariye; generated ID/password form aur offer letter mein milenge.";
    if (/fee|payment|collection/.test(q)) return "School Fee Collection founder account ke Founder section mein milta hai. Coaching fee ke liye /coaching par Admin login karke Admin → Fee Collection kholiye, student aur Class 7–12 select karke fee details save kijiye.";
    if (/attendance|present|absent|login time/.test(q)) return "Teacher aur student apne portal mein My Attendance kholkar FROM aur TO dates select karke Show Attendance dabayein. Admin teacher login time/attendance aur student attendance sections se records dekh ya update kar sakta hai.";
    if (/driver/.test(q)) return "School Admin → Drivers mein Add Driver kijiye. Driver ID GDI prefix se generate hogi; save par initial password dikhaya jayega. Driver / par Driver role select karke ID aur password se sign in karta hai.";
    if (/founder/.test(q)) return "Login screen par Founder select karke Founder ID/password se sign in karein. Founder section mein My Attendance, Fee Collection aur Daily Expenses milte hain.";
    if (/management|principal|director|admin login/.test(q)) return "School management ke liye /owner kholiye, management ID aur registered mobile-number password se sign in karein. Coaching portal ke liye /coaching kholkar Coaching Admin role use karein.";
    if (/coaching/.test(q)) return "Coaching portal /coaching par hai. Admin se teachers/students add, fee collection aur teacher attendance manage hoti hai. Teacher/student apne role ke My Attendance pages dekh sakte hain.";
    if (/notice/.test(q)) return "Admin sidebar mein Notices kholiye aur school notice add/manage kijiye. Student aur driver portals mein published notices dekhe ja sakte hain.";
    if (/mobile|responsive|menu|navbar|navigation/.test(q)) return "Mobile par top-left hamburger button dabaiye. Sidebar khulega; page select karte hi menu band ho jayega.";
    return "Main portal ke admission, teacher, student, driver, attendance, fees, notices, founder aur coaching steps mein madad kar sakti hoon. Aap inmein se kis kaam ke baare mein poochhna chahte hain?";
  };
  const addMessage = (text, kind, target = messages) => {
    const item = document.createElement("p");
    item.className = `glori-message ${kind === "user" ? "glori-user" : "glori-reply"}`;
    item.textContent = text;
    target.append(item);
    target.scrollTop = target.scrollHeight;
  };
  const open = (visible) => {
    panel.classList.toggle("hidden", !visible);
    launcher.setAttribute("aria-expanded", String(visible));
    if (visible) input.focus();
  };
  launcher.addEventListener("click", () => open(panel.classList.contains("hidden")));
  mount.querySelector(".glori-close").addEventListener("click", () => open(false));
  document.querySelectorAll("[data-glori-prompt]").forEach((button) => button.addEventListener("click", () => {
    const question = button.dataset.gloriPrompt;
    const target = button.closest(".glori-home-card") ? homeMessages : messages;
    addMessage(question, "user", target);
    addMessage(answerFor(question), "reply", target);
  }));
  const handleQuestion = (event, form, target) => {
    event.preventDefault();
    const questionInput = form.elements.question;
    const question = questionInput.value.trim();
    if (!question) return;
    addMessage(question, "user", target);
    addMessage(answerFor(question), "reply", target);
    questionInput.value = "";
    questionInput.focus();
  };
  mount.querySelector(".glori-form").addEventListener("submit", (event) => handleQuestion(event, event.currentTarget, messages));
  if (homeCard && homeMessages) {
    mount.hidden = true;
    mount.classList.add("hidden");
    const homeOpen = document.querySelector("#glori-home-open");
    const homeClose = document.querySelector("#glori-home-close");
    const toggleHomeCard = (visible) => {
      homeCard.classList.toggle("hidden", !visible);
      homeOpen.setAttribute("aria-expanded", String(visible));
      if (visible) {
        homeCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
        window.setTimeout(() => homeCard.querySelector("[name=question]").focus(), 250);
      } else {
        homeOpen.focus();
      }
    };
    homeOpen.addEventListener("click", () => toggleHomeCard(homeCard.classList.contains("hidden")));
    homeClose.addEventListener("click", () => toggleHomeCard(false));
    homeCard.querySelector(".glori-home-form").addEventListener("submit", (event) => handleQuestion(event, event.currentTarget, homeMessages));
  }
})();
