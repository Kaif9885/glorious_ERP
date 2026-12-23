import * as Location from "expo-location";

export function currentMonthString() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function shiftMonth(monthStr, delta) {
  const [year, month] = String(monthStr || currentMonthString()).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function formatMonthLabel(monthStr) {
  const [year, month] = String(monthStr || "").split("-").map(Number);
  if (!year || !month) return monthStr;
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  });
}

export function formatDate(value) {
  if (!value) return "—";
  const raw = String(value).slice(0, 10);
  const date = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC"
  });
}

export function formatTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function formatDuration(checkIn, checkOut) {
  if (!checkIn) return "—";
  if (!checkOut) return "In progress";
  const minutes = Math.max(0, Math.floor((Date.parse(checkOut) - Date.parse(checkIn)) / 60000));
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function formatSalary(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0
  }).format(Number(value));
}

export function addDaysToDate(dateStr, days) {
  const date = new Date(`${dateStr}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function formatClassLabel(classNumber) {
  const num = Number(classNumber);
  if (num === -2) return "Nursery";
  if (num === -1) return "LKG";
  if (num === 0) return "UKG";
  if (Number.isFinite(num)) return `Class ${num}`;
  return "—";
}

export function formatRequestStatus(status) {
  return {
    pending_md: "Pending Managing Director",
    pending_principal: "Pending Principal",
    pending_director: "Pending Director",
    approved: "Approved",
    rejected: "Rejected",
    pending: "Pending",
    paid: "Paid"
  }[status] || status || "Pending";
}

export function formatApprovalStep(status) {
  return {
    approved: "Approved",
    rejected: "Rejected"
  }[status] || "Pending";
}

export async function getCurrentGpsLocation() {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== "granted") {
    throw new Error("Location permission denied. Allow GPS access in your device settings and try again.");
  }
  const position = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High
  });
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracy: position.coords.accuracy
  };
}
