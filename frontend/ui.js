function decorateSchoolHeadings() {
  document.querySelectorAll("h1, h2").forEach((heading) => {
    if (heading.querySelector(".heading-icon")) return;
    const headingText = heading.textContent.trim();
    if (/^(💰|⏳)/u.test(headingText)) return;
    const label = headingText.toLowerCase();
    const icon = label.includes("student") ? "🎓"
      : label.includes("teacher") ? "👩‍🏫"
      : label.includes("attendance") ? "📅"
      : label.includes("driver") ? "🚌"
      : label.includes("fee") ? "💰"
      : label.includes("expense") ? "⏳"
      : label.includes("notice") ? "📢"
      : label.includes("mentor") ? "👥"
      : label.includes("leave") ? "🌿"
      : label.includes("referral") ? "🤝"
      : label.includes("resign") ? "📝"
      : label.includes("profile") ? "👤"
      : label.includes("dashboard") || label.includes("school") ? "🏫"
      : "";
    if (!icon) return;
    const iconElement = document.createElement("span");
    iconElement.className = "heading-icon";
    iconElement.setAttribute("aria-hidden", "true");
    iconElement.textContent = icon;
    heading.prepend(iconElement);
  });
}

decorateSchoolHeadings();
