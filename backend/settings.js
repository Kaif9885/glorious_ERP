const {
  decryptStudentPassword,
  encryptStudentPassword
} = require("../database/student-passwords");

const SETTING_DEFINITIONS = Object.freeze([
  { key: "GLORI_PROVIDER", label: "Glori AI Provider", type: "select", options: [["disabled", "Disabled"], ["gemini", "Google Gemini"], ["openai", "OpenAI"]], secret: false, defaultValue: "gemini" },
  { key: "GLORI_MODEL", label: "Glori AI Model", type: "text", secret: false, defaultValue: "gemini-2.0-flash", placeholder: "gemini-2.0-flash or gpt-4o-mini" },
  { key: "GLORI_API_KEY", label: "Glori AI API Key", type: "password", secret: true, defaultValue: "", placeholder: "Paste Gemini or OpenAI API key" },
  { key: "ALLOWED_ORIGINS", label: "Allowed CORS Origins", type: "text", secret: false, defaultValue: "", placeholder: "https://example.com,https://app.example.com" },
  { key: "TEACHER_ATTENDANCE_PLACE_NAME", label: "School Attendance Place Name", type: "text", secret: false, defaultValue: "" },
  { key: "TEACHER_ATTENDANCE_LAT", label: "School Attendance Latitude", type: "text", secret: false, defaultValue: "" },
  { key: "TEACHER_ATTENDANCE_LNG", label: "School Attendance Longitude", type: "text", secret: false, defaultValue: "" },
  { key: "TEACHER_ATTENDANCE_RADIUS_METERS", label: "School Attendance Radius (meters)", type: "number", secret: false, defaultValue: "100" },
  { key: "GOOGLE_SHEETS_ENABLED", label: "Google Sheets Live Sync", type: "select", options: [["disabled", "Disabled"], ["enabled", "Enabled"]], secret: false, defaultValue: "disabled" },
  { key: "GOOGLE_SHEETS_SPREADSHEET_ID", label: "Google Sheet ID", type: "text", secret: false, defaultValue: "", placeholder: "From sheet URL: /d/<ID>/edit" },
  { key: "GOOGLE_SERVICE_ACCOUNT_EMAIL", label: "Google Service Account Email", type: "text", secret: false, defaultValue: "", placeholder: "name@project.iam.gserviceaccount.com" },
  { key: "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY", label: "Google Service Account Private Key", type: "password", secret: true, defaultValue: "", placeholder: "-----BEGIN PRIVATE KEY-----..." }
]);

const DEFINITION_MAP = new Map(SETTING_DEFINITIONS.map((def) => [def.key, def]));
const CACHE_TTL_MS = 15_000;
let cachedSettings = null;
let cacheExpiresAt = 0;

function invalidateSettingsCache() {
  cachedSettings = null;
  cacheExpiresAt = 0;
}

function decodeValue(row) {
  if (!row) return "";
  if (row.is_secret && row.setting_value) {
    try {
      return decryptStudentPassword(row.setting_value);
    } catch {
      return "";
    }
  }
  return row.setting_value || "";
}

async function getAllSettings(db, { forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedSettings && now < cacheExpiresAt) {
    return cachedSettings;
  }

  const rows = await db.prepare(
    `SELECT setting_key, setting_value, is_secret, updated_at
     FROM app_settings`
  ).all();
  const byKey = new Map(rows.map((row) => [row.setting_key, row]));

  const resolved = {};
  for (const def of SETTING_DEFINITIONS) {
    const row = byKey.get(def.key);
    if (row) {
      resolved[def.key] = decodeValue(row);
    } else if (process.env[def.key] !== undefined && process.env[def.key] !== "") {
      resolved[def.key] = process.env[def.key];
    } else {
      resolved[def.key] = def.defaultValue;
    }
  }

  cachedSettings = resolved;
  cacheExpiresAt = now + CACHE_TTL_MS;
  return resolved;
}

async function getSetting(db, key) {
  const all = await getAllSettings(db);
  return all[key] ?? process.env[key] ?? "";
}

async function getSettingsForDeveloperUI(db) {
  const rows = await db.prepare(
    `SELECT setting_key, setting_value, is_secret, updated_at
     FROM app_settings`
  ).all();
  const byKey = new Map(rows.map((row) => [row.setting_key, row]));

  return SETTING_DEFINITIONS.map((def) => {
    const row = byKey.get(def.key);
    const hasEnvFallback = Boolean(process.env[def.key]);
    const hasDbValue = Boolean(row && row.setting_value !== "");
    return {
      key: def.key,
      label: def.label,
      type: def.type,
      options: def.options || null,
      placeholder: def.placeholder || "",
      secret: def.secret,
      isSet: hasDbValue || hasEnvFallback,
      source: hasDbValue ? "database" : hasEnvFallback ? "env" : "default",
      value: def.secret ? "" : (hasDbValue ? row.setting_value : (process.env[def.key] || def.defaultValue)),
      updatedAt: row?.updated_at || null
    };
  });
}

async function saveSettings(db, updates) {
  const now = new Date().toISOString();
  const entries = Object.entries(updates || {}).filter(([key]) => DEFINITION_MAP.has(key));
  for (const [key, rawValue] of entries) {
    const def = DEFINITION_MAP.get(key);
    const value = rawValue === null || rawValue === undefined ? "" : String(rawValue).trim();
    if (value.length > 2000) {
      return { error: `${def.label} is too long (2000 characters max).` };
    }
    // Leave existing encrypted secret untouched when submitted blank from UI.
    if (def.secret && value === "") continue;

    if (key === "GLORI_PROVIDER" && !["disabled", "gemini", "openai"].includes(value)) {
      return { error: "Choose a valid Glori AI provider (disabled, gemini, or openai)." };
    }
    if (key === "TEACHER_ATTENDANCE_RADIUS_METERS" && value !== "") {
      const num = Number(value);
      if (!Number.isFinite(num) || num < 10 || num > 50000) {
        return { error: "School attendance radius must be between 10 and 50000 meters." };
      }
    }

    const storedValue = def.secret ? encryptStudentPassword(value) : value;
    await db.prepare(
      `INSERT INTO app_settings (setting_key, setting_value, is_secret, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (setting_key) DO UPDATE SET
         setting_value = excluded.setting_value,
         is_secret = excluded.is_secret,
         updated_at = excluded.updated_at`
    ).run(key, storedValue, def.secret ? 1 : 0, now);
  }

  invalidateSettingsCache();
  return { ok: true };
}

module.exports = {
  SETTING_DEFINITIONS,
  getAllSettings,
  getSetting,
  getSettingsForDeveloperUI,
  invalidateSettingsCache,
  saveSettings
};
