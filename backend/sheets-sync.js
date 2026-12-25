const crypto = require("node:crypto");
const { getAllSettings } = require("./settings");

const SHEET_HEADERS = Object.freeze({
  Students: ["Synced At", "Student ID", "Name", "Class", "Roll No", "Mobile", "Area", "School", "Admission Fee", "Transport Fee", "Tuition Fee", "Exam Fee"],
  Teachers: ["Synced At", "Teacher ID", "Name", "Subject", "Class Teacher", "Phone", "Salary", "School"],
  Drivers: ["Synced At", "Driver ID", "Name", "Phone", "School"],
  FeePayments: ["Synced At", "Payment ID", "Student ID", "Fee Type", "Month", "Amount", "Method", "Paid On", "Notes"],
  DailyExpenses: ["Synced At", "Expense ID", "Date", "Category", "Description", "Amount", "Method", "Notes"],
  LeaveRequests: ["Synced At", "Request ID", "User ID", "From Date", "To Date", "Reason", "Status"],
  Referrals: ["Synced At", "Referral ID", "Created By User", "Referrer Name", "Student Name", "Class", "Mobile", "Area", "Notes", "Status"]
});

let tokenCache = { token: "", expiresAt: 0, cacheKey: "" };
const initializedTabs = new Set();

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function normalizePrivateKey(rawKey) {
  return String(rawKey || "").replace(/\\n/g, "\n").trim();
}

function sanitizeCsvCell(value) {
  if (value === null || value === undefined) return "";
  let text = String(value);
  // Prevent Excel formula injection (DDE / CSV injection)
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function rowsToExcelCsv(headers, rows) {
  const lines = [
    headers.map(sanitizeCsvCell).join(","),
    ...rows.map((row) => row.map(sanitizeCsvCell).join(","))
  ];
  // UTF-8 BOM makes Excel display Hindi text and ₹ symbols cleanly.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

async function getGoogleAccessToken(email, rawPrivateKey) {
  const privateKey = normalizePrivateKey(rawPrivateKey);
  const cacheKey = `${email}:${privateKey.slice(0, 32)}`;
  const nowSec = Math.floor(Date.now() / 1000);
  if (tokenCache.token && tokenCache.cacheKey === cacheKey && nowSec < tokenCache.expiresAt - 60) {
    return tokenCache.token;
  }

  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64UrlEncode(JSON.stringify({
    iss: email,
    scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: "https://oauth2.googleapis.com/token",
    iat: nowSec,
    exp: nowSec + 3600
  }));
  const signingInput = `${header}.${claim}`;
  const signature = crypto
    .createSign("RSA-SHA256")
    .update(signingInput)
    .sign(privateKey);
  const jwt = `${signingInput}.${base64UrlEncode(signature)}`;

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt
    }),
    signal: AbortSignal.timeout(15_000)
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Google OAuth failed (${response.status}): ${errText.slice(0, 200)}`);
  }
  const data = await response.json();
  tokenCache = {
    token: data.access_token,
    expiresAt: nowSec + (Number(data.expires_in) || 3600),
    cacheKey
  };
  return tokenCache.token;
}

async function ensureTabAndHeaders(spreadsheetId, tabName, accessToken) {
  const cacheId = `${spreadsheetId}:${tabName}`;
  if (initializedTabs.has(cacheId)) return;

  const headers = SHEET_HEADERS[tabName];
  if (!headers) return;

  const range = `${tabName}!A1:Z1`;
  const checkRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000)
    }
  );
  if (!checkRes.ok) return;
  const checkData = await checkRes.json().catch(() => ({}));
  if (!checkData.values || checkData.values.length === 0) {
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${tabName}!A1`)}?valueInputOption=RAW`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ values: [headers] }),
        signal: AbortSignal.timeout(10_000)
      }
    );
  }
  initializedTabs.add(cacheId);
}

async function appendRowToSheet(db, tabName, values) {
  const settings = await getAllSettings(db);
  if (settings.GOOGLE_SHEETS_ENABLED !== "enabled") {
    return { synced: false, reason: "disabled" };
  }
  const spreadsheetId = settings.GOOGLE_SHEETS_SPREADSHEET_ID;
  const email = settings.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const privateKey = settings.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
  if (!spreadsheetId || !email || !privateKey) {
    return { synced: false, reason: "incomplete_config" };
  }

  const accessToken = await getGoogleAccessToken(email, privateKey);
  await ensureTabAndHeaders(spreadsheetId, tabName, accessToken);

  const row = [new Date().toISOString(), ...values.map((v) => (v === null || v === undefined ? "" : v))];
  const appendUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${tabName}!A1`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;
  const response = await fetch(appendUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ values: [row] }),
    signal: AbortSignal.timeout(15_000)
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Google Sheets append failed (${response.status}): ${errText.slice(0, 200)}`);
  }
  return { synced: true };
}

function syncRowInBackground(db, tabName, values) {
  appendRowToSheet(db, tabName, values).catch((error) => {
    console.error(`[sheets-sync:${tabName}]`, error.message);
  });
}

module.exports = {
  SHEET_HEADERS,
  appendRowToSheet,
  rowsToExcelCsv,
  sanitizeCsvCell,
  syncRowInBackground
};
