function decorateSchoolHeadings() {
  document.querySelectorAll("h1, h2").forEach((heading) => {
    if (heading.querySelector(".heading-icon")) return;
    const label = heading.textContent.trim().toLowerCase();
    const icon = label.includes("student") ? "🎓"
      : label.includes("teacher") ? "👩‍🏫"
      : label.includes("attendance") ? "📅"
      : label.includes("driver") ? "🚌"
      : label.includes("notice") ? "📢"
      : label.includes("mentor") ? "👥"
      : label.includes("leave") ? "🌿"
      : label.includes("referral") ? "🤝"
      : label.includes("resign") ? "📝"
      : label.includes("profile") ? "👤"
      : label.includes("dashboard") || label.includes("school") ? "🏫"
      : "📌";
    const iconElement = document.createElement("span");
    iconElement.className = "heading-icon";
    iconElement.setAttribute("aria-hidden", "true");
    iconElement.textContent = icon;
    heading.prepend(iconElement);
  });
}

decorateSchoolHeadings();
