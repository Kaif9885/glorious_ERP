const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  SHEET_HEADERS,
  appendRowToSheet,
  rowsToExcelCsv,
  sanitizeCsvCell
} = require("../backend/sheets-sync");

test("sanitizeCsvCell escapes quotes, commas, newlines, and prevents formula injection", () => {
  assert.equal(sanitizeCsvCell("Aarav"), "Aarav");
  assert.equal(sanitizeCsvCell("Station, Road"), '"Station, Road"');
  assert.equal(sanitizeCsvCell('Say "hi"'), '"Say ""hi"""');
  assert.equal(sanitizeCsvCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
  assert.equal(sanitizeCsvCell("+919876543210"), "'+919876543210");
  assert.equal(sanitizeCsvCell("@cmd"), "'@cmd");
});

test("rowsToExcelCsv includes UTF-8 BOM and CRLF rows for Excel", () => {
  const csv = rowsToExcelCsv(["Name", "Amount"], [["आराव", "₹500"]]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes("Name,Amount\r\nआराव,₹500\r\n"));
});

test("SHEET_HEADERS defines headers for core ERP tabs", () => {
  for (const tab of ["Students", "Teachers", "Drivers", "FeePayments", "DailyExpenses", "LeaveRequests", "Referrals"]) {
    assert.ok(Array.isArray(SHEET_HEADERS[tab]) && SHEET_HEADERS[tab].length > 3);
  }
});

test("appendRowToSheet skips safely when Google Sheets sync is disabled", async () => {
  const fakeDb = {
    prepare: () => ({
      all: async () => []
    })
  };
  const result = await appendRowToSheet(fakeDb, "Students", ["STU001", "Aarav"]);
  assert.equal(result.synced, false);
  assert.equal(result.reason, "disabled");
});
