const driverError = document.querySelector("#driver-error");
const driverAttendanceError = document.querySelector("#driver-attendance-error");
const driverAttendanceStatus = document.querySelector("#driver-attendance-status");
const locationError = document.querySelector("#driver-location-error");
const offRouteWarning = document.querySelector("#driver-off-route-warning");
const locationStatus = document.querySelector("#driver-location-status");
let currentDriver = null;
let locationWatchId = null;
let lastSentLocationAt = 0;
let isSharingLocation = false;

async function request(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || "Request could not be completed.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

function renderNotices(notices) {
  if (!notices.length) return '<div class="empty-state">No notices found yet.</div>';
  return notices.map((notice) => `
    <article class="notice-card">
      <h3>${escapeHtml(notice.title)} <span class="notice-date">${escapeHtml(String(notice.createdAt || "").slice(0, 10))}</span></h3>
      <p>${escapeHtml(notice.message)}</p>
    </article>`).join("");
}

function formatRouteStatusLabel(status, deviationMeters) {
  if (status === "on_route") {
    return deviationMeters !== null && deviationMeters !== undefined
      ? `On Route (${deviationMeters} m from path)`
      : "On Route";
  }
  if (status === "off_route") {
    return deviationMeters !== null && deviationMeters !== undefined
      ? `OFF ROUTE (${deviationMeters} m away)`
      : "OFF ROUTE";
  }
  return "No route assigned";
}

function renderAssignedRouteAndWarnings(assignedRoute, warnings = [], location = null) {
  const routeInfo = document.querySelector("#driver-assigned-route-info");
  if (routeInfo) {
    if (assignedRoute) {
      routeInfo.innerHTML = `<strong>${escapeHtml(assignedRoute.routeName)}</strong> · ${assignedRoute.waypoints.length} stops · Allowed corridor: ${assignedRoute.toleranceMeters} m · Current status: <strong>${escapeHtml(formatRouteStatusLabel(location?.routeStatus, location?.deviationMeters))}</strong>`;
    } else {
      routeInfo.textContent = "No route assigned yet by school administrator.";
    }
  }
  if (offRouteWarning) {
    if (location?.routeStatus === "off_route" && assignedRoute) {
      offRouteWarning.textContent =
        `WARNING: You are off your assigned route (${assignedRoute.routeName}) by ${location.deviationMeters} m (allowed: ${assignedRoute.toleranceMeters} m). Please return to the route.`;
    } else {
      offRouteWarning.textContent = "";
    }
  }
  const warningsContainer = document.querySelector("#driver-route-warnings");
  if (!warningsContainer) return;
  warningsContainer.innerHTML = warnings.length
    ? `<table>
        <thead><tr><th>Time</th><th>Route</th><th>Deviation</th><th>Status</th></tr></thead>
        <tbody>${warnings.map((item) => `
          <tr>
            <td>${escapeHtml(formatDateTime(item.createdAt))}</td>
            <td>${escapeHtml(item.routeName)}</td>
            <td>${item.deviationMeters} m (limit ${item.toleranceMeters} m)</td>
            <td><span class="status-pill ${item.acknowledged ? "present" : ""}">${item.acknowledged ? "Acknowledged" : "Warning"}</span></td>
          </tr>`).join("")}</tbody>
      </table>`
    : '<div class="table-empty">No off-route warnings recorded.</div>';
}

function renderLocationDetails(location) {
  const pill = document.querySelector("#driver-sharing-pill");
  const toggleButton = document.querySelector("#driver-share-toggle");
  const detailsContainer = document.querySelector("#driver-location-details");
  const activeSharing = isSharingLocation || Boolean(location?.isSharing);

  if (pill) {
    pill.textContent = activeSharing ? "Sharing live" : "Offline";
    pill.classList.toggle("present", activeSharing);
  }
  if (toggleButton) {
    toggleButton.textContent = activeSharing ? "Stop Live Sharing" : "Start Live Sharing";
    toggleButton.classList.toggle("button-secondary", activeSharing);
    toggleButton.classList.toggle("button-primary", !activeSharing);
  }
  if (!detailsContainer) return;
  if (!location) {
    detailsContainer.innerHTML = "";
    return;
  }
  const mapUrl = `https://www.google.com/maps?q=${encodeURIComponent(`${location.latitude},${location.longitude}`)}`;
  detailsContainer.innerHTML = `
    <div class="profile-detail-item"><dt>Latitude</dt><dd>${escapeHtml(Number(location.latitude).toFixed(6))}</dd></div>
    <div class="profile-detail-item"><dt>Longitude</dt><dd>${escapeHtml(Number(location.longitude).toFixed(6))}</dd></div>
    <div class="profile-detail-item"><dt>GPS Accuracy</dt><dd>${location.accuracyMeters !== null && location.accuracyMeters !== undefined ? `±${Math.round(location.accuracyMeters)} m` : "—"}</dd></div>
    <div class="profile-detail-item"><dt>Last Updated</dt><dd>${escapeHtml(formatDateTime(location.updatedAt))}</dd></div>
    <div class="profile-detail-item"><dt>Route</dt><dd>${escapeHtml(location.routeNote || "—")}</dd></div>
    <div class="profile-detail-item"><dt>Map</dt><dd><a class="edit-button" style="font-size:12px;" href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener">Open in Google Maps</a></dd></div>
  `;
}

async function sendPosition(position) {
  locationError.textContent = "";
  const routeNote = document.querySelector("#driver-route-note")?.value || "";
  const { location, message, assignedRoute, warnings } = await request("/api/driver/location", {
    method: "POST",
    body: JSON.stringify({
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
      accuracy: position.coords.accuracy,
      routeNote
    })
  });
  locationStatus.textContent = location.routeStatus === "off_route" ? "" : message;
  renderLocationDetails(location);
  renderAssignedRouteAndWarnings(assignedRoute, warnings, location);
}

function getCurrentPositionOnce() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("GPS location is not supported by this browser."));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, (geoError) => {
      const msg = {
        1: "Location permission denied. Allow GPS access in your browser to share live location.",
        2: "Location unavailable. Enable GPS/location services and try again.",
        3: "Location request timed out. Please try again."
      }[geoError.code] || "Could not read your current location.";
      reject(new Error(msg));
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
  });
}

async function startLiveSharing() {
  locationError.textContent = "";
  locationStatus.textContent = "Starting live GPS sharing...";
  const firstPosition = await getCurrentPositionOnce();
  isSharingLocation = true;
  lastSentLocationAt = Date.now();
  await sendPosition(firstPosition);
  if (locationWatchId === null && navigator.geolocation) {
    locationWatchId = navigator.geolocation.watchPosition(
      (position) => {
        if (!isSharingLocation) return;
        const now = Date.now();
        if (now - lastSentLocationAt < 5000) return;
        lastSentLocationAt = now;
        sendPosition(position).catch((error) => {
          locationError.textContent = error.message;
        });
      },
      (geoError) => {
        locationError.textContent = geoError.message || "Unable to watch GPS location.";
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
  }
}

async function stopLiveSharing() {
  isSharingLocation = false;
  if (locationWatchId !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(locationWatchId);
    locationWatchId = null;
  }
  const result = await request("/api/driver/location/stop", { method: "POST" });
  locationStatus.textContent = result.message;
  const { location, assignedRoute, warnings } = await request("/api/driver/location");
  renderLocationDetails(location);
  renderAssignedRouteAndWarnings(assignedRoute, warnings, location);
}

function formatAttendanceTime(value) {
  return value
    ? new Date(value).toLocaleTimeString("en-IN", {
        hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata"
      })
    : "—";
}

function formatAttendanceDuration(checkIn, checkOut) {
  if (!checkIn || !checkOut) return "";
  const totalMinutes = Math.max(0, Math.floor((Date.parse(checkOut) - Date.parse(checkIn)) / 60000));
  return `${Math.floor(totalMinutes / 60)} hr ${totalMinutes % 60} min`;
}

async function loadDriverAttendance({ clearError = true } = {}) {
  if (clearError && driverAttendanceError) {
    driverAttendanceError.textContent = "";
  }
  const { todayRecord, today } = await request("/api/driver/attendance/my");
  const checkInButton = document.querySelector("#driver-check-in");
  const checkOutButton = document.querySelector("#driver-check-out");
  const dayAndDate = new Date(`${today}T00:00:00Z`).toLocaleDateString("en-IN", {
    weekday: "long", day: "2-digit", month: "short", year: "numeric", timeZone: "UTC"
  });
  const weekday = dayAndDate.split(",")[0];
  const dateLabel = dayAndDate.slice(dayAndDate.indexOf(",") + 1).trim();
  document.querySelector("#driver-attendance-details").innerHTML = `
    <table>
      <thead><tr><th>Driver Name</th><th>Driver ID</th><th>Day</th><th>Date</th><th>Login Time</th><th>Logout Time</th><th>Total Time</th></tr></thead>
      <tbody><tr>
        <td>${escapeHtml(currentDriver?.fullName || "—")}</td>
        <td>${escapeHtml(currentDriver?.username || "—")}</td>
        <td>${escapeHtml(weekday)}</td>
        <td>${escapeHtml(dateLabel)}</td>
        <td>${formatAttendanceTime(todayRecord?.checkIn)}</td>
        <td>${formatAttendanceTime(todayRecord?.checkOut)}</td>
        <td>${todayRecord ? (formatAttendanceDuration(todayRecord.checkIn, todayRecord.checkOut) || "In progress") : "—"}</td>
      </tr></tbody>
    </table>`;
  if (!todayRecord) {
    driverAttendanceStatus.textContent = "Login has not been recorded yet today.";
  } else if (todayRecord.checkOut) {
    driverAttendanceStatus.textContent = "Today's attendance is complete.";
  } else {
    driverAttendanceStatus.textContent = "Today's login is recorded. Click below to log out.";
  }
  document.querySelector("#driver-attendance-duration").textContent = todayRecord?.checkOut
    ? `Total working time: ${formatAttendanceDuration(todayRecord.checkIn, todayRecord.checkOut)}`
    : todayRecord ? "Total working time will appear here after logout." : "";
  checkInButton.disabled = Boolean(todayRecord);
  checkOutButton.disabled = !todayRecord || Boolean(todayRecord.checkOut);
  checkInButton.textContent = todayRecord ? "Logged in" : "Login";
  checkOutButton.textContent = todayRecord?.checkOut ? "Logged out" : "Logout";
}

async function loadDriverMyAttendance() {
  const from = document.querySelector("#driver-attendance-from").value;
  const to = document.querySelector("#driver-attendance-to").value;
  if (!from || !to) throw new Error("Select both FROM and To dates.");
  if (from > to) throw new Error("FROM date cannot be after To date.");
  const { records } = await request(
    `/api/driver/attendance/my?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
  );
  document.querySelector("#driver-attendance-history").innerHTML = records.length
    ? `<table>
        <thead><tr><th>Date</th><th>Status</th><th>Check-in</th><th>Check-out</th></tr></thead>
        <tbody>${records.map((record) => `
          <tr>
            <td>${escapeHtml(record.date)}</td>
            <td>${escapeHtml(record.status)}</td>
            <td>${escapeHtml(formatAttendanceTime(record.checkIn))}</td>
            <td>${escapeHtml(formatAttendanceTime(record.checkOut))}</td>
          </tr>`).join("")}</tbody>
      </table>`
    : '<div class="table-empty">No attendance records found for this date range.</div>';
}

async function submitDriverAttendance(action, button) {
  driverAttendanceError.textContent = "";
  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = "Checking location...";
  try {
    const position = await getCurrentPositionOnce();
    await request(`/api/driver/attendance/${action}`, {
      method: "POST",
      body: JSON.stringify({
        location: {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy
        }
      })
    });
    driverAttendanceStatus.textContent = `${action === "check-in" ? "Login" : "Logout"} recorded.`;
    await loadDriverAttendance();
  } catch (error) {
    button.textContent = originalLabel;
    await loadDriverAttendance({ clearError: false }).catch(() => {});
    driverAttendanceError.textContent = error.message;
  }
}

function renderDriverProfile(driver) {
  const detailsContainer = document.querySelector("#driver-profile-details");
  if (!detailsContainer) return;
  const rows = [
    ["Full Name", driver.fullName || "—"],
    ["Driver ID", driver.username || "—"],
    ["Mobile Number", driver.phone || "Not set"],
    ["Role", "Driver"],
    ["School Code", driver.schoolCode || "GHSC"]
  ];
  detailsContainer.innerHTML = rows.map(([label, value]) => `
    <div class="profile-detail-item">
      <dt>${escapeHtml(label)}</dt>
      <dd>${escapeHtml(value)}</dd>
    </div>
  `).join("");
}

function setDriverPage(pageName) {
  const allowed = new Set(["profile", "check-in", "my-attendance", "location", "notices"]);
  const activePage = allowed.has(pageName) ? pageName : "check-in";
  document.querySelector("#driver-profile-page")?.classList.toggle("hidden", activePage !== "profile");
  document.querySelector("#driver-check-in-page")?.classList.toggle("hidden", activePage !== "check-in");
  document.querySelector("#driver-my-attendance-page")?.classList.toggle("hidden", activePage !== "my-attendance");
  document.querySelector("#driver-location-page")?.classList.toggle("hidden", activePage !== "location");
  document.querySelector("#driver-notices-page")?.classList.toggle("hidden", activePage !== "notices");
  document.querySelectorAll("[data-driver-page]").forEach((button) => {
    button.classList.toggle("active", button.dataset.driverPage === activePage);
  });
  if (activePage === "check-in") {
    loadDriverAttendance().catch((error) => {
      driverAttendanceError.textContent = error.message;
    });
  } else if (activePage === "my-attendance") {
    document.querySelector("#driver-my-attendance-error").textContent = "";
    loadDriverMyAttendance().catch((error) => {
      document.querySelector("#driver-my-attendance-error").textContent = error.message;
    });
  } else if (activePage === "notices") {
    request("/api/driver/notices")
      .then(({ notices }) => {
        document.querySelector("#driver-notices").innerHTML = renderNotices(notices);
      })
      .catch((error) => {
        driverError.textContent = error.message;
      });
  }
}

async function loadDriverDashboard() {
  const [{ driver }, { notices }, { location, assignedRoute, warnings }] = await Promise.all([
    request("/api/driver/me"),
    request("/api/driver/notices"),
    request("/api/driver/location")
  ]);
  currentDriver = driver;
  const welcomeElement = document.querySelector("#driver-welcome");
  if (welcomeElement) {
    const displayName = String(driver.fullName || "").trim() || "Driver";
    const displayId = String(driver.username || "").trim();
    welcomeElement.innerHTML = displayId
      ? `Welcome <strong class="sidebar-welcome-name">${escapeHtml(displayName)}</strong> <span class="sidebar-welcome-id">[${escapeHtml(displayId)}]</span>`
      : `Welcome <strong class="sidebar-welcome-name">${escapeHtml(displayName)}</strong>`;
    welcomeElement.classList.remove("hidden");
  }
  const driverProfileEl = document.querySelector("#driver-profile");
  if (driverProfileEl) {
    driverProfileEl.textContent =
      `${driver.fullName} · Driver ID: ${driver.username} · Mobile: ${driver.phone}`;
  }
  renderDriverProfile(driver);
  document.querySelector("#driver-notices").innerHTML = renderNotices(notices);
  const routeInput = document.querySelector("#driver-route-note");
  if (routeInput && location?.routeNote) routeInput.value = location.routeNote;
  isSharingLocation = Boolean(location?.isSharing);
  renderLocationDetails(location);
  renderAssignedRouteAndWarnings(assignedRoute, warnings, location);
  if (isSharingLocation && navigator.geolocation) {
    startLiveSharing().catch((error) => {
      locationError.textContent = error.message;
    });
  }
  if (new URLSearchParams(window.location.search).get("embed") === "1") {
    document.body.classList.add("embedded-role-portal");
  }
  setDriverPage("profile");
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  document.querySelector("#driver-attendance-from").value = today;
  document.querySelector("#driver-attendance-to").value = today;
  document.querySelector(".role-dashboard").classList.remove("hidden");
}

document.querySelector("#driver-attendance-filter")?.addEventListener("submit", (event) => {
  event.preventDefault();
  document.querySelector("#driver-my-attendance-error").textContent = "";
  loadDriverMyAttendance().catch((error) => {
    document.querySelector("#driver-my-attendance-error").textContent = error.message;
  });
});

document.querySelector("#driver-check-in")?.addEventListener("click", (event) => {
  submitDriverAttendance("check-in", event.currentTarget);
});

document.querySelector("#driver-check-out")?.addEventListener("click", (event) => {
  submitDriverAttendance("check-out", event.currentTarget);
});

document.querySelectorAll("[data-driver-page]").forEach((button) => {
  button.addEventListener("click", () => {
    setDriverPage(button.dataset.driverPage);
    closeDriverNavigation();
  });
});

const driverNavigation = document.querySelector(".role-driver-page .role-sidebar");
const driverMenuToggle = document.querySelector("#driver-menu-toggle");
function closeDriverNavigation() {
  driverNavigation?.classList.remove("menu-open");
  driverMenuToggle?.setAttribute("aria-expanded", "false");
  driverMenuToggle?.setAttribute("aria-label", "Open navigation");
}
driverMenuToggle?.addEventListener("click", () => {
  const open = driverNavigation?.classList.toggle("menu-open") ?? false;
  driverMenuToggle.setAttribute("aria-expanded", String(open));
  driverMenuToggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
});
driverNavigation?.addEventListener("click", (event) => {
  if (event.target === driverNavigation) closeDriverNavigation();
});

document.querySelector("#driver-share-toggle")?.addEventListener("click", async () => {
  try {
    if (isSharingLocation) {
      await stopLiveSharing();
    } else {
      await startLiveSharing();
    }
  } catch (error) {
    isSharingLocation = false;
    locationError.textContent = error.message;
    renderLocationDetails(null);
  }
});

document.querySelector("#driver-update-location")?.addEventListener("click", async () => {
  locationError.textContent = "";
  try {
    const position = await getCurrentPositionOnce();
    lastSentLocationAt = Date.now();
    await sendPosition(position);
  } catch (error) {
    locationError.textContent = error.message;
  }
});

document.querySelector("#driver-logout").addEventListener("click", async () => {
  try {
    if (locationWatchId !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(locationWatchId);
      locationWatchId = null;
    }
    await request("/api/driver/logout", { method: "POST" });
    (window.top || window).location.assign("/driver");
  } catch (error) {
    driverError.textContent = error.message;
  }
});

loadDriverDashboard().catch((error) => {
  if (error.status === 401) {
    (window.top || window).location.replace("/driver");
  } else {
    driverError.textContent = error.message;
  }
});
