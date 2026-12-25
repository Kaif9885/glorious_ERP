const path = require("node:path");
const crypto = require("node:crypto");
require("dotenv").config();
const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const db = require("../database/db");
const {
  decryptStudentPassword,
  encryptStudentPassword
} = require("../database/student-passwords");
const {
  generateTemporaryStudentPassword,
  validateReferralPayload
} = require("./validators");
const {
  createCorsMiddleware,
  createRateLimiter,
  getSessionSecret,
  securityHeadersMiddleware
} = require("./security");
const {
  getAllSettings,
  getSettingsForDeveloperUI,
  saveSettings
} = require("./settings");
const {
  extractCandidateStudentId,
  generateGloriReply
} = require("./glori-ai");
const {
  rowsToExcelCsv,
  syncRowInBackground
} = require("./sheets-sync");

const app = express();
app.set("trust proxy", 1);
const port = process.env.PORT || 3000;
const schoolCode = "GHSC";
const schoolManagementRoles = new Set(["admin", "managing_director", "principal", "director"]);

app.use(securityHeadersMiddleware);
app.use(express.json({ limit: "1mb" }));
app.use("/api", createCorsMiddleware());

const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: "Too many login attempts. Please wait a few minutes and try again."
});
const passwordRevealRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: "Too many password requests. Please slow down."
});
app.use(["/api/login", "/api/developer/login", "/api/coaching/login", "/api/security-code"], authRateLimiter);
app.use([
  "/api/developer/students/:id/password",
  "/api/management/students/:id/password",
  "/api/mentors/:classNumber/students/:studentId/password",
  "/api/mentor/students/:studentId/password"
], passwordRevealRateLimiter);
const gloriMentorRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 15,
  message: "Too many mentor lookup attempts. Please try again in a few minutes."
});
app.use("/api/glori/mentor", gloriMentorRateLimiter);
const gloriChatRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 30,
  message: "Too many chat messages. Please wait a moment and try again."
});
app.use("/api/glori/chat", gloriChatRateLimiter);
app.use((req, res, next) => {
  if (
    req.method === "GET" &&
    !req.path.startsWith("/assets/") &&
    !/\.(?:js|css|png|jpg|jpeg|gif|svg|ico|webp|woff2?)$/i.test(req.path)
  ) {
    res.setHeader("Cache-Control", "no-store");
  }
  next();
});
function sessionMiddleware(name) {
  return session({
    name,
    secret: getSessionSecret(),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 8 * 60 * 60 * 1000
    }
  })
}

const roleLoginSessions = {
  owner: "connect.sid",
  teacher: "connect.sid",
  student: "connect.sid",
  driver: "connect.sid",
  coaching: "coaching.sid"
};
const sessionMiddlewares = {
  "connect.sid": sessionMiddleware("connect.sid"),
  "coaching.sid": sessionMiddleware("coaching.sid"),
  "mentor.sid": sessionMiddleware("mentor.sid"),
  "student.sid": sessionMiddleware("student.sid"),
  "driver.sid": sessionMiddleware("driver.sid"),
  "developer.sid": sessionMiddleware("developer.sid")
};
app.use((req, res, next) => {
  let sessionName = "connect.sid";
  if (req.path === "/developer" || req.path.startsWith("/api/developer/")) {
    sessionName = "developer.sid";
  } else if (req.path === "/api/login") {
    sessionName = roleLoginSessions[req.body?.role] || "connect.sid";
  } else if (req.path.startsWith("/api/coaching/") || req.path === "/coaching" || req.path === "/coaching/dashboard") {
    sessionName = "coaching.sid";
  } else if (req.path.startsWith("/api/mentor/")) {
    sessionName = "connect.sid";
  } else if (req.path.startsWith("/api/student/")) {
    sessionName = "connect.sid";
  } else if (req.path.startsWith("/api/driver/")) {
    sessionName = "connect.sid";
  }
  sessionMiddlewares[sessionName](req, res, next);
});
const AUTH_CACHE_TTL_MS = 30_000;
const mobileTokenCache = new Map();
const activeUserCache = new Map();

function pruneCache(cache, maxSize = 500) {
  if (cache.size <= maxSize) return;
  const firstKey = cache.keys().next().value;
  if (firstKey !== undefined) cache.delete(firstKey);
}

app.use("/api", async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!req.session.user && typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice(7).trim();
      if (token) {
        const now = Date.now();
        const cached = mobileTokenCache.get(token);
        let tokenRow = null;
        if (cached && cached.cachedUntil > now) {
          tokenRow = cached.tokenRow;
        } else {
          mobileTokenCache.delete(token);
          tokenRow = await db.prepare(
            `SELECT mobile_tokens.token, mobile_tokens.login_session_id AS "loginSessionId",
                    mobile_tokens.attendance_teacher_id AS "attendanceTeacherId",
                    mobile_tokens.expires_at AS "expiresAt",
                    COALESCE(users.id, students.id) AS id,
                    COALESCE(users.userid, students.student_id) AS userid,
                    COALESCE(users.name, students.name) AS "fullName",
                    COALESCE(users.role, 'student') AS role,
                    COALESCE(users.school_code, students.school_code) AS "schoolCode",
                    COALESCE(users.phone, students.mobile_no) AS phone
             FROM mobile_tokens
             LEFT JOIN users ON users.id = mobile_tokens.user_id
             LEFT JOIN students ON students.id = mobile_tokens.student_id
             WHERE mobile_tokens.token = ?
               AND COALESCE(users.is_active, students.is_active) = 1`
          ).get(token);
          if (tokenRow) {
            pruneCache(mobileTokenCache, 500);
            mobileTokenCache.set(token, { tokenRow, cachedUntil: now + AUTH_CACHE_TTL_MS });
          }
        }
        if (tokenRow && tokenRow.expiresAt > new Date().toISOString()) {
          req.session.user = {
            id: tokenRow.id,
            username: tokenRow.userid,
            fullName: tokenRow.fullName,
            role: tokenRow.role,
            schoolCode: tokenRow.schoolCode,
            phone: tokenRow.phone
          };
          req.session.loginSessionId = tokenRow.loginSessionId;
          if (tokenRow.attendanceTeacherId) {
            req.session.attendanceTeacherId = tokenRow.attendanceTeacherId;
          }
          req.mobileToken = token;
        }
      }
    }
    next();
  } catch (error) {
    next(error);
  }
});

const securityChallenges = new Map();
const securityChallengeLifetime = 5 * 60 * 1000;

function getTeacherAttendanceGeofence() {
  const rawLat = process.env.TEACHER_ATTENDANCE_LAT || process.env.TEACHER_LOGIN_LAT;
  const rawLng = process.env.TEACHER_ATTENDANCE_LNG || process.env.TEACHER_LOGIN_LNG;
  if (rawLat === undefined || rawLat === "" || rawLng === undefined || rawLng === "") {
    return { configured: false };
  }
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  const rawRadius = process.env.TEACHER_ATTENDANCE_RADIUS_METERS || process.env.TEACHER_LOGIN_RADIUS_METERS;
  const radiusMeters = rawRadius === undefined || rawRadius === "" ? 200 : Number(rawRadius);
  if (
    !Number.isFinite(lat) || lat < -90 || lat > 90 ||
    !Number.isFinite(lng) || lng < -180 || lng > 180 ||
    !Number.isFinite(radiusMeters) || radiusMeters <= 0
  ) {
    return { configured: false, invalid: true };
  }
  const placeName = (
    process.env.TEACHER_ATTENDANCE_PLACE_NAME ||
    process.env.TEACHER_LOGIN_PLACE_NAME ||
    "School Campus"
  ).trim() || "School Campus";
  return { configured: true, lat, lng, radiusMeters, placeName };
}

function calculateDistanceMeters(lat1, lng1, lat2, lng2) {
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pointToSegmentDistanceMeters(lat, lng, lat1, lng1, lat2, lng2) {
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const earthRadius = 6371000;
  const cosLat = Math.cos(toRadians(lat));
  const ax = toRadians(lng1 - lng) * earthRadius * cosLat;
  const ay = toRadians(lat1 - lat) * earthRadius;
  const bx = toRadians(lng2 - lng) * earthRadius * cosLat;
  const by = toRadians(lat2 - lat) * earthRadius;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(ax, ay);
  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

function distanceToRouteMeters(lat, lng, waypoints) {
  if (!Array.isArray(waypoints) || !waypoints.length) return null;
  if (waypoints.length === 1) {
    return calculateDistanceMeters(lat, lng, waypoints[0].latitude, waypoints[0].longitude);
  }
  let minDistance = Infinity;
  for (let i = 0; i < waypoints.length - 1; i += 1) {
    const start = waypoints[i];
    const end = waypoints[i + 1];
    const d = pointToSegmentDistanceMeters(
      lat, lng, start.latitude, start.longitude, end.latitude, end.longitude
    );
    if (d < minDistance) minDistance = d;
  }
  return minDistance;
}

function parseWaypoints(rawWaypoints) {
  const items = Array.isArray(rawWaypoints)
    ? rawWaypoints
    : typeof rawWaypoints === "string"
      ? rawWaypoints.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
      : [];
  const waypoints = [];
  for (const item of items) {
    let lat;
    let lng;
    if (typeof item === "string") {
      const parts = item.split(/[,\s]+/).filter(Boolean);
      if (parts.length < 2) {
        return { error: `Invalid waypoint "${item}". Use "latitude, longitude" on each line.` };
      }
      lat = Number(parts[0]);
      lng = Number(parts[1]);
    } else if (item && typeof item === "object") {
      lat = Number(item.latitude ?? item.lat);
      lng = Number(item.longitude ?? item.lng);
    } else {
      return { error: "Invalid route waypoint format." };
    }
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      return { error: "Each waypoint must have valid latitude (-90 to 90) and longitude (-180 to 180)." };
    }
    waypoints.push({ latitude: lat, longitude: lng });
  }
  if (waypoints.length < 1 || waypoints.length > 100) {
    return { error: "Enter between 1 and 100 route waypoints (latitude, longitude)." };
  }
  return { waypoints };
}

async function getDriverAssignedRoute(userId) {
  const row = await db.prepare(
    `SELECT route_name AS "routeName", waypoints_json AS "waypointsJson",
            tolerance_meters AS "toleranceMeters", updated_at AS "updatedAt"
     FROM driver_routes
     WHERE user_id = ? AND school_code = ?`
  ).get(userId, schoolCode);
  if (!row) return null;
  let waypoints = [];
  try {
    waypoints = JSON.parse(row.waypointsJson);
  } catch {
    waypoints = [];
  }
  return {
    routeName: row.routeName,
    waypoints,
    toleranceMeters: row.toleranceMeters,
    updatedAt: row.updatedAt
  };
}

function formatDistanceLabel(distanceMeters) {
  return distanceMeters >= 1000
    ? `${(distanceMeters / 1000).toFixed(2)} km`
    : `${distanceMeters} m`;
}

function verifyStaffAttendanceLocation(location, actionLabel, roleLabel = "Teacher") {
  const geofence = getTeacherAttendanceGeofence();
  if (!geofence.configured) {
    return {
      ok: false,
      status: 403,
      error: `School location is not configured yet. Please contact the school administrator.`
    };
  }
  const latitude = Number(location?.latitude);
  const longitude = Number(location?.longitude);
  if (
    !location ||
    typeof location !== "object" ||
    !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
    !Number.isFinite(longitude) || longitude < -180 || longitude > 180
  ) {
    return {
      ok: false,
      status: 400,
      error: `Location permission is required to ${actionLabel}. Please allow GPS/location access in your browser and try again.`
    };
  }
  const distanceMeters = Math.round(
    calculateDistanceMeters(geofence.lat, geofence.lng, latitude, longitude)
  );
  if (distanceMeters > geofence.radiusMeters) {
    return {
      ok: false,
      status: 403,
      error: `You cannot ${actionLabel} from this location. ${roleLabel} ${actionLabel} is only allowed at ${geofence.placeName} (within ${geofence.radiusMeters} m). You are currently ${formatDistanceLabel(distanceMeters)} away.`
    };
  }
  return { ok: true };
}

async function getStaffAttendanceHistory(userId, rawMonth, rawFrom, rawTo) {
  if (rawFrom !== undefined || rawTo !== undefined) {
    const from = typeof rawFrom === "string" ? rawFrom.trim() : "";
    const to = typeof rawTo === "string" ? rawTo.trim() : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      return { ok: false, status: 400, error: "Select valid FROM and To dates." };
    }
    if (from > to) return { ok: false, status: 400, error: "FROM date cannot be after To date." };
    const records = await db.prepare(
      `SELECT attendance_date AS date, check_in AS "checkIn", check_out AS "checkOut", status
       FROM attendance WHERE user_id = ? AND attendance_date BETWEEN ? AND ?
       ORDER BY attendance_date DESC`
    ).all(userId, from, to);
    return { ok: true, data: { today: getSchoolDate(), todayRecord: null, records } };
  }
  const month = rawMonth === undefined ? getSchoolDate().slice(0, 7) : rawMonth;
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return { ok: false, status: 400, error: "Choose a valid attendance month." };
  }
  const today = getSchoolDate();
  const dates = getMonthDates(month);
  const lastDate = dates.at(-1) || `${month}-00`;
  const records = dates.length
    ? await db.prepare(
        `SELECT attendance_date AS date, check_in AS "checkIn",
                check_out AS "checkOut", status
         FROM attendance
         WHERE user_id = ? AND attendance_date BETWEEN ? AND ?
         ORDER BY attendance_date DESC`
      ).all(userId, `${month}-01`, lastDate)
    : [];
  const todayRecord = await db.prepare(
    `SELECT attendance_date AS date, check_in AS "checkIn",
            check_out AS "checkOut", status
     FROM attendance
     WHERE user_id = ? AND attendance_date = ?`
  ).get(userId, today) || null;
  return { ok: true, data: { today, todayRecord, records } };
}

async function performStaffCheckIn(userId, location, roleLabel) {
  const locationCheck = verifyStaffAttendanceLocation(location, "check-in", roleLabel);
  if (!locationCheck.ok) return locationCheck;

  const today = getSchoolDate();
  const existing = await db.prepare(
    `SELECT check_out AS "checkOut" FROM attendance
     WHERE user_id = ? AND attendance_date = ?`
  ).get(userId, today);
  if (existing) {
    return {
      ok: false,
      status: 409,
      error: existing.checkOut
        ? "Today's attendance has already been completed."
        : "You have already checked in today."
    };
  }
  const checkIn = new Date().toISOString();
  await db.prepare(
    `INSERT INTO attendance (user_id, attendance_date, check_in, status)
     VALUES (?, ?, ?, 'Present')`
  ).run(userId, today, checkIn);
  return { ok: true, status: 201, data: { message: "Check-in recorded.", checkIn } };
}

async function performStaffCheckOut(userId, location, roleLabel) {
  const locationCheck = verifyStaffAttendanceLocation(location, "check-out", roleLabel);
  if (!locationCheck.ok) return locationCheck;

  const today = getSchoolDate();
  const existing = await db.prepare(
    `SELECT check_out AS "checkOut" FROM attendance
     WHERE user_id = ? AND attendance_date = ?`
  ).get(userId, today);
  if (!existing) {
    return { ok: false, status: 409, error: "Check in before checking out." };
  }
  if (existing.checkOut) {
    return { ok: false, status: 409, error: "You have already checked out today." };
  }
  const checkOut = new Date().toISOString();
  await db.prepare(
    `UPDATE attendance SET check_out = ?
     WHERE user_id = ? AND attendance_date = ? AND check_out IS NULL`
  ).run(checkOut, userId, today);
  return { ok: true, status: 200, data: { message: "Check-out recorded.", checkOut } };
}

function getSchoolDate() {
  const dateParts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const part = (name) => dateParts.find((item) => item.type === name).value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function getSchoolTime() {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).format(new Date());
}

function isSunday(date) {
  return new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
}

function requireAdmin(req, res, next) {
  if (!schoolManagementRoles.has(req.session.user?.role) || req.session.user.schoolCode !== schoolCode) {
    return res.status(401).json({ error: "Please sign in to School Management." });
  }

  next();
}

function requireFinanceAccess(req, res, next) {
  if (!req.session.user || (!schoolManagementRoles.has(req.session.user.role) && req.session.user.role !== "founder") || req.session.user.schoolCode !== schoolCode) {
    return res.status(401).json({ error: "Please sign in as an administrator or founder." });
  }
  next();
}

function requireFounder(req, res, next) {
  if (req.session.user?.role !== "founder" || req.session.user.schoolCode !== schoolCode) {
    return res.status(401).json({ error: "Please sign in as the founder." });
  }
  isSessionActiveForRole(req.session.user, "founder").then((active) => {
    if (!active) return res.status(401).json({ error: "Founder access is not enabled for this account." });
    next();
  }).catch(next);
}

async function requireCoachingAdmin(req, res, next) {
  const user = req.session?.user;
  if (user?.role !== "admin" || user.schoolCode !== "GCC") {
    return res.status(401).json({ error: "Please sign in to the Coaching Portal." });
  }
  const active = await db.prepare(
    "SELECT id FROM users WHERE id = ? AND role = 'admin' AND school_code = 'GCC' AND is_active = 1"
  ).get(user.id);
  if (!active) return res.status(401).json({ error: "This Coaching Admin account is no longer active." });
  next();
}

function requireCoachingRoles(allowedRoles) {
  return async (req, res, next) => {
    const user = req.session?.user;
    if (!user || !allowedRoles.includes(user.role) || user.schoolCode !== "GCC") {
      return res.status(401).json({ error: "Please sign in with your Coaching account." });
    }
    if (user.role === "coaching_admin" || user.role === "admin") {
      const active = await db.prepare(
        "SELECT id FROM users WHERE id = ? AND role = 'admin' AND school_code = 'GCC' AND is_active = 1"
      ).get(user.id);
      if (!active) return res.status(401).json({ error: "This Coaching Admin account is no longer active." });
    } else {
      const active = await db.prepare(
        "SELECT id FROM coaching_people WHERE id = ? AND person_type = ?"
      ).get(user.personId, user.role === "coaching_teacher" ? "teacher" : "student");
      if (!active) return res.status(401).json({ error: "This Coaching account is no longer active." });
    }
    next();
  };
}

function requireAuthenticated(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: "Please sign in to continue." });
  }
  next();
}

async function isActiveEntityCached(table, id, role) {
  const key = `${table}:${id}:${role || ""}`;
  const now = Date.now();
  const cached = activeUserCache.get(key);
  if (cached && cached.cachedUntil > now) {
    return cached.active;
  }
  const row = table === "students"
    ? await db.prepare(
        `SELECT id FROM students WHERE id = ? AND school_code = ? AND is_active = 1`
      ).get(id, schoolCode)
    : await db.prepare(
        `SELECT id FROM users WHERE id = ? AND role = ? AND school_code = ? AND is_active = 1`
      ).get(id, role, schoolCode);
  const active = Boolean(row);
  if (active) {
    pruneCache(activeUserCache, 1000);
    activeUserCache.set(key, { active: true, cachedUntil: now + AUTH_CACHE_TTL_MS });
  } else {
    activeUserCache.delete(key);
  }
  return active;
}

async function requireMentor(req, res, next) {
  if (req.session.user?.role !== "teacher" || req.session.user.schoolCode !== schoolCode) {
    return res.status(401).json({ error: "Please sign in as a teacher." });
  }
  if (!(await isActiveEntityCached("users", req.session.user.id, "teacher"))) {
    return res.status(401).json({ error: "This teacher account is no longer active." });
  }

  next();
}

async function requireStudent(req, res, next) {
  if (req.session.user?.role !== "student" || req.session.user.schoolCode !== schoolCode) {
    return res.status(401).json({ error: "Please sign in with your mobile number and password." });
  }
  if (!(await isActiveEntityCached("students", req.session.user.id, "student"))) {
    return res.status(401).json({ error: "This student account is no longer active." });
  }

  next();
}

async function requireDriver(req, res, next) {
  if (req.session.user?.role !== "driver" || req.session.user.schoolCode !== schoolCode) {
    return res.status(401).json({ error: "Please sign in as a driver." });
  }
  if (!(await isActiveEntityCached("users", req.session.user.id, "driver"))) {
    return res.status(401).json({ error: "This driver account is no longer active." });
  }

  next();
}

function createSecurityChallenge() {
  const now = Date.now();
  for (const [id, challenge] of securityChallenges) {
    if (challenge.expiresAt <= now) securityChallenges.delete(id);
  }
  while (securityChallenges.size >= 1000) {
    securityChallenges.delete(securityChallenges.keys().next().value);
  }

  const first = crypto.randomInt(2, 10);
  const second = crypto.randomInt(2, 10);
  const challengeId = crypto.randomUUID();
  securityChallenges.set(challengeId, {
    answer: String(first + second),
    expiresAt: now + securityChallengeLifetime
  });
  return { challengeId, question: `${first} + ${second} = ?` };
}

function verifySecurityChallenge(challengeId, answer) {
  if (typeof challengeId !== "string" || typeof answer !== "string") return false;
  const challenge = securityChallenges.get(challengeId);
  securityChallenges.delete(challengeId);
  return Boolean(
    challenge &&
    challenge.expiresAt > Date.now() &&
    challenge.answer === answer.trim()
  );
}

async function getAttendanceTeacher(req) {
  const teacherId = req.session.attendanceTeacherId;
  if (!teacherId) return null;

  return await db.prepare(
    `SELECT id, userid AS "username", name AS "fullName"
     FROM users WHERE id = ? AND role = 'teacher' AND school_code = ?`
  ).get(teacherId, schoolCode) || null;
}

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function classLabel(value) {
  const number = Number(value);
  if (number === -2) return "Nursery";
  if (number === -1) return "LKG";
  if (number === 0) return "UKG";
  return `Class ${number}`;
}

async function endPortalSession(req, res, next, cookieName) {
  if (req.session.loginSessionId) {
    await db.prepare(
      "UPDATE login_sessions SET logged_out_at = ? WHERE id = ? AND logged_out_at IS NULL"
    ).run(new Date().toISOString(), req.session.loginSessionId);
  }
  if (req.mobileToken) {
    mobileTokenCache.delete(req.mobileToken);
    await db.prepare("DELETE FROM mobile_tokens WHERE token = ?").run(req.mobileToken);
    return req.session.destroy(() => {
      res.json({ message: "Logged out." });
    });
  }

  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie(cookieName);
    res.json({ message: "Logged out." });
  });
}

function beginPortalSession(req, res, next, user, responseKey) {
  const isMobileClient = req.headers["x-client-type"] === "mobile" || req.body?.client === "mobile";
  req.session.regenerate(async (sessionError) => {
    if (sessionError) return next(sessionError);

    try {
      const loggedInAt = new Date().toISOString();
      const isStudent = user.role === "student";
      const result = await db.prepare(
        isStudent
          ? `INSERT INTO login_sessions (student_id, school_code, role, logged_in_at)
             VALUES (?, ?, ?, ?)`
          : `INSERT INTO login_sessions (user_id, school_code, role, logged_in_at)
             VALUES (?, ?, ?, ?)`
      ).run(user.id, user.school_code, user.role, loggedInAt);
      const sessionUser = {
        id: user.id,
        username: user.userid || user.student_id,
        fullName: user.name || user.full_name,
        role: user.role,
        schoolCode: user.school_code,
        phone: user.phone || user.mobile_no
      };
      req.session.user = sessionUser;
      req.session.loginSessionId = Number(result.lastInsertRowid);

      if (isMobileClient) {
        const token = crypto.randomBytes(32).toString("hex");
        const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        await db.prepare(
          `INSERT INTO mobile_tokens (token, ${isStudent ? "student_id" : "user_id"}, login_session_id, role, school_code, expires_at)
           VALUES (?, ?, ?, ?, ?, ?)
           RETURNING token`
        ).run(token, user.id, req.session.loginSessionId, user.role, user.school_code, expiresAt);
        return res.json({ [responseKey]: sessionUser, token });
      }

      req.session.save(async (saveError) => {
        if (saveError) {
          await db.prepare("UPDATE login_sessions SET logged_out_at = ? WHERE id = ?").run(
            new Date().toISOString(), req.session.loginSessionId
          );
          return next(saveError);
        }
        res.json({ [responseKey]: sessionUser });
      });
    } catch (error) {
      next(error);
    }
  });
}

function getMonthDates(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  const firstDay = new Date(Date.UTC(year, monthNumber - 1, 1));
  const lastDay = new Date(Date.UTC(year, monthNumber, 0));
  const today = getSchoolDate();
  const currentMonth = today.slice(0, 7);
  const endDate = month === currentMonth
    ? new Date(`${today}T00:00:00Z`)
    : lastDay;

  if (month > currentMonth) return [];

  const dates = [];
  for (let date = firstDay; date <= endDate; date.setUTCDate(date.getUTCDate() + 1)) {
    dates.push(date.toISOString().slice(0, 10));
  }
  return dates;
}

app.post("/api/security-code", async (req, res) => {
  res.json(createSecurityChallenge());
});

function requireDeveloper(req, res, next) {
  if (req.session.developerAuthenticated !== true) {
    return res.status(401).json({ error: "Sign in to the developer portal." });
  }
  next();
}

async function respondWithStudentPassword(res, student, accessorType, accessorUserId = null) {
  if (!student) {
    return res.status(404).json({ error: "Student was not found." });
  }
  if (!student.passwordEncrypted) {
    return res.status(409).json({ error: "This password was saved before encrypted recovery was enabled. Set a new password first." });
  }

  let password;
  try {
    password = decryptStudentPassword(student.passwordEncrypted);
  } catch {
    return res.status(409).json({
      error: "This password cannot be decrypted with the current encryption key. Reset or update the student's password first."
    });
  }
  await db.prepare(
    `INSERT INTO student_password_access_log (student_id, accessor_type, accessor_user_id)
     VALUES (?, ?, ?)`
  ).run(student.id, accessorType, accessorUserId);
  res.json({ password });
}

app.post("/api/developer/login", (req, res) => {
  const expectedUsername = process.env.DEVELOPER_USERNAME;
  const expectedPassword = process.env.DEVELOPER_PASSWORD;
  if (!expectedUsername || !expectedPassword) {
    return res.status(503).json({ error: "Developer login is not configured. Set DEVELOPER_USERNAME and DEVELOPER_PASSWORD in the server environment." });
  }

  const username = typeof req.body?.username === "string" ? req.body.username : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const usernameBuffer = Buffer.from(username);
  const passwordBuffer = Buffer.from(password);
  const expectedUsernameBuffer = Buffer.from(expectedUsername);
  const expectedPasswordBuffer = Buffer.from(expectedPassword);
  const usernameMatches = usernameBuffer.length === expectedUsernameBuffer.length && crypto.timingSafeEqual(usernameBuffer, expectedUsernameBuffer);
  const passwordMatches = passwordBuffer.length === expectedPasswordBuffer.length && crypto.timingSafeEqual(passwordBuffer, expectedPasswordBuffer);
  if (!usernameMatches || !passwordMatches) {
    return res.status(401).json({ error: "Username or password is incorrect." });
  }

  req.session.regenerate((error) => {
    if (error) return res.status(500).json({ error: "Could not start a developer session." });
    req.session.developerAuthenticated = true;
    req.session.save((saveError) => {
      if (saveError) return res.status(500).json({ error: "Could not start a developer session." });
      res.json({ authenticated: true });
    });
  });
});

app.get("/api/developer/me", (req, res) => {
  res.json({ authenticated: req.session.developerAuthenticated === true });
});

app.post("/api/developer/logout", requireDeveloper, (req, res) => {
  req.session.destroy((error) => {
    if (error) return res.status(500).json({ error: "Could not end the developer session." });
    res.clearCookie("developer.sid", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
    res.json({ authenticated: false });
  });
});

app.get("/api/developer/students", requireDeveloper, async (req, res) => {
  const students = await db.prepare(
    `SELECT students.id, students.student_id AS "studentId", students.name AS "name",
            students.class_number AS "classNumber", students.roll_number AS "rollNumber",
            students.mobile_no AS "mobileNo", students.area,
            students.school_code AS "schoolCode",
            students.is_active AS "isActive", students.created_at AS "createdAt",
            (students.password_encrypted <> '') AS "passwordAvailable"
     FROM students
     ORDER BY students.class_number, students.roll_number, students.name`
  ).all();
  res.json({ students });
});

app.get("/api/developer/students/:id/password", requireDeveloper, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ error: "Choose a valid student." });
  }
  const student = await db.prepare(
    `SELECT id, password_encrypted AS "passwordEncrypted"
     FROM students WHERE id = ?`
  ).get(id);
  await respondWithStudentPassword(res, student, "developer");
});

app.get("/api/developer/teachers", requireDeveloper, async (req, res) => {
  const teachers = await db.prepare(
    `SELECT id, userid, name, role, school_code AS "schoolCode", subject,
            class_teacher AS "classTeacher", phone, salary, is_active AS "isActive",
            founder_access AS "founderAccess",
            created_at AS "createdAt", (password_hash <> '') AS "passwordSet"
     FROM users WHERE role = 'teacher' ORDER BY name`
  ).all();
  res.json({ teachers });
});

app.get("/api/developer/admins", requireDeveloper, async (req, res) => {
  const admins = await db.prepare(
    `SELECT id, userid, name, role, school_code AS "schoolCode", subject,
            class_teacher AS "classTeacher", phone, salary, is_active AS "isActive",
            founder_access AS "founderAccess",
            created_at AS "createdAt", (password_hash <> '') AS "passwordSet"
     FROM users WHERE role <> 'teacher' ORDER BY role, name`
  ).all();
  res.json({ admins });
});

function isValidDeveloperSchoolCode(value) {
  return value === "GCC" || value === "GHSC";
}

function isValidDeveloperPassword(value, required) {
  return typeof value === "string" &&
    (required ? value.length >= 6 : value.length === 0 || value.length >= 6) &&
    value.length <= 64;
}

app.post("/api/developer/students", requireDeveloper, async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const classNumber = Number(req.body?.classNumber);
  const rollNumber = typeof req.body?.rollNumber === "string" ? req.body.rollNumber.trim() : "";
  const mobileNo = typeof req.body?.mobileNo === "string" ? req.body.mobileNo.trim() : "";
  const area = typeof req.body?.area === "string" ? req.body.area.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const targetSchoolCode = req.body?.schoolCode;
  if (!name || name.length > 100 ||
      !Number.isSafeInteger(classNumber) || classNumber < -2 || classNumber > 10 ||
      !/^[A-Za-z0-9_-]{1,20}$/.test(rollNumber) || !/^[6-9]\d{9}$/.test(mobileNo) ||
      area.length > 120 ||
      !isValidDeveloperSchoolCode(targetSchoolCode) || !isValidDeveloperPassword(password, false)) {
    return res.status(400).json({ error: "Enter a valid name, class, roll number, mobile, area, and school. If provided, password must be 6–64 characters." });
  }

  let student;
  try {
    student = await createStudentAccount({
      firstName: name,
      classNumber,
      rollNumber,
      mobile: mobileNo,
      area,
      password: password || generateTemporaryStudentPassword(),
      schoolCode: targetSchoolCode
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ error: "Roll number or mobile number is already in use at this school." });
    }
    throw error;
  }
  res.status(201).json({
    message: "Student added.",
    studentId: student.studentId,
    temporaryPassword: student.password
  });
});

app.put("/api/developer/students/:id", requireDeveloper, async (req, res) => {
  const id = Number(req.params.id);
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const classNumber = Number(req.body?.classNumber);
  const rollNumber = typeof req.body?.rollNumber === "string" ? req.body.rollNumber.trim() : "";
  const mobileNo = typeof req.body?.mobileNo === "string" ? req.body.mobileNo.trim() : "";
  const area = typeof req.body?.area === "string" ? req.body.area.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const targetSchoolCode = req.body?.schoolCode;
  const isActive = req.body?.isActive === false || req.body?.isActive === 0 ? 0 : 1;
  if (!Number.isSafeInteger(id) || id < 1 || !name || name.length > 100 ||
      !Number.isSafeInteger(classNumber) || classNumber < -2 ||
      classNumber > 10 || !/^[A-Za-z0-9_-]{1,20}$/.test(rollNumber) ||
      !/^[6-9]\d{9}$/.test(mobileNo) || area.length > 120 ||
      !isValidDeveloperSchoolCode(targetSchoolCode) ||
      !isValidDeveloperPassword(password, false)) {
    return res.status(400).json({ error: "Enter valid student details. A new password must be at least 6 characters." });
  }

  try {
    const newPasswordHash = password ? bcrypt.hashSync(password, 10) : "";
    const newEncryptedPassword = password ? encryptStudentPassword(password) : "";
    const result = await db.prepare(
      `UPDATE students
       SET name = ?, class_number = ?, roll_number = ?, mobile_no = ?, area = ?,
           school_code = ?, is_active = ?,
           password_hash = CASE WHEN ? = '' THEN password_hash ELSE ? END,
           password_encrypted = CASE WHEN ? = '' THEN password_encrypted ELSE ? END
       WHERE id = ?`
    ).run(name, classNumber, rollNumber, mobileNo, area, targetSchoolCode, isActive,
      password, newPasswordHash, password, newEncryptedPassword, id);
    if (!result.changes) return res.status(404).json({ error: "Student was not found." });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ error: "Roll number or mobile number is already in use at this school." });
    }
    throw error;
  }
  res.json({ message: "Student updated." });
});

const developerUserRoles = ["director", "principal", "managing_director", "admin", "teacher", "driver", "founder"];

app.get("/api/developer/drivers", requireDeveloper, async (req, res) => {
  const drivers = await db.prepare(
    `SELECT users.id, users.userid AS "driverId", users.name AS "fullName",
            users.school_code AS "schoolCode", users.phone,
            users.is_active AS "isActive",
            driver_routes.route_name AS "assignedRouteName",
            driver_routes.waypoints_json AS "assignedWaypointsJson",
            driver_routes.tolerance_meters AS "toleranceMeters",
            driver_routes.updated_at AS "routeUpdatedAt"
     FROM users
     LEFT JOIN driver_routes ON driver_routes.user_id = users.id
     WHERE users.role = 'driver'
     ORDER BY users.school_code, users.name, users.userid`
  ).all();
  res.json({
    drivers: drivers.map((driver) => {
      let assignedWaypoints = [];
      if (driver.assignedWaypointsJson) {
        try {
          const parsed = JSON.parse(driver.assignedWaypointsJson);
          if (Array.isArray(parsed)) assignedWaypoints = parsed;
        } catch {
          assignedWaypoints = [];
        }
      }
      const { assignedWaypointsJson, ...rest } = driver;
      return { ...rest, assignedWaypoints };
    })
  });
});

app.put("/api/developer/drivers/:id/route", requireDeveloper, async (req, res) => {
  const driverId = Number(req.params.id);
  if (!Number.isSafeInteger(driverId) || driverId < 1) {
    return res.status(400).json({ error: "Choose a valid driver." });
  }
  const existing = await db.prepare(
    `SELECT id, school_code AS "schoolCode" FROM users
     WHERE id = ? AND role = 'driver'`
  ).get(driverId);
  if (!existing) {
    return res.status(404).json({ error: "Driver was not found." });
  }
  const { routeName, waypoints: rawWaypoints, toleranceMeters } = req.body || {};
  const normalizedName = typeof routeName === "string" ? routeName.trim() : "";
  if (!normalizedName || normalizedName.length > 100) {
    return res.status(400).json({ error: "Enter a route name (100 characters or fewer)." });
  }
  const parsedTolerance = Number(toleranceMeters ?? 150);
  if (!Number.isSafeInteger(parsedTolerance) || parsedTolerance < 20 || parsedTolerance > 5000) {
    return res.status(400).json({ error: "Allowed off-route distance must be between 20 and 5000 meters." });
  }
  const parsedWaypoints = parseWaypoints(rawWaypoints);
  if (parsedWaypoints.error) {
    return res.status(400).json({ error: parsedWaypoints.error });
  }
  const updatedAt = new Date().toISOString();
  await db.prepare(
    `INSERT INTO driver_routes
       (user_id, school_code, route_name, waypoints_json, tolerance_meters, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET
       school_code = EXCLUDED.school_code,
       route_name = EXCLUDED.route_name,
       waypoints_json = EXCLUDED.waypoints_json,
       tolerance_meters = EXCLUDED.tolerance_meters,
       updated_at = EXCLUDED.updated_at`
  ).run(driverId, existing.schoolCode, normalizedName, JSON.stringify(parsedWaypoints.waypoints), parsedTolerance, updatedAt);
  res.json({ message: "Driver route saved." });
});

app.delete("/api/developer/drivers/:id/route", requireDeveloper, async (req, res) => {
  const driverId = Number(req.params.id);
  if (!Number.isSafeInteger(driverId) || driverId < 1) {
    return res.status(400).json({ error: "Choose a valid driver." });
  }
  await db.prepare("DELETE FROM driver_routes WHERE user_id = ?").run(driverId);
  await db.prepare(
    `UPDATE driver_locations SET route_status = 'unassigned', deviation_meters = NULL
     WHERE user_id = ?`
  ).run(driverId);
  res.json({ message: "Driver route removed." });
});

app.get("/api/developer/export/:type", requireDeveloper, async (req, res) => {
  const type = String(req.params.type || "").toLowerCase();
  const exporters = {
    students: async () => {
      const rows = await db.prepare(
        `SELECT student_id, name, class_number, roll_number, mobile_no, area, school_code,
                admission_fee, transport_fee, tuition_fee, exam_fee, is_active, created_at
         FROM students ORDER BY school_code, class_number, roll_number, name`
      ).all();
      return {
        filename: "students.csv",
        headers: ["Student ID", "Name", "Class", "Roll No", "Mobile", "Area", "School", "Admission Fee", "Transport Fee", "Tuition Fee", "Exam Fee", "Active", "Created At"],
        rows: rows.map((r) => [r.student_id, r.name, classLabel(r.class_number), r.roll_number, r.mobile_no, r.area, r.school_code, r.admission_fee, r.transport_fee, r.tuition_fee, r.exam_fee, r.is_active ? "Yes" : "No", r.created_at])
      };
    },
    teachers: async () => {
      const rows = await db.prepare(
        `SELECT userid, name, school_code, subject, class_teacher, phone, salary, is_active, created_at
         FROM users WHERE role = 'teacher' ORDER BY school_code, name`
      ).all();
      return {
        filename: "teachers.csv",
        headers: ["Teacher ID", "Name", "School", "Subject", "Class Teacher", "Phone", "Salary", "Active", "Created At"],
        rows: rows.map((r) => [r.userid, r.name, r.school_code, r.subject, r.class_teacher, r.phone, r.salary, r.is_active ? "Yes" : "No", r.created_at])
      };
    },
    drivers: async () => {
      const rows = await db.prepare(
        `SELECT users.userid, users.name, users.school_code, users.phone, users.is_active,
                driver_routes.route_name, driver_routes.tolerance_meters
         FROM users LEFT JOIN driver_routes ON driver_routes.user_id = users.id
         WHERE users.role = 'driver' ORDER BY users.school_code, users.name`
      ).all();
      return {
        filename: "drivers.csv",
        headers: ["Driver ID", "Name", "School", "Phone", "Active", "Route Name", "Tolerance (m)"],
        rows: rows.map((r) => [r.userid, r.name, r.school_code, r.phone, r.is_active ? "Yes" : "No", r.route_name || "", r.tolerance_meters || ""])
      };
    },
    fees: async () => {
      const rows = await db.prepare(
        `SELECT fee_payments.id, students.student_id, students.name, fee_payments.fee_type,
                fee_payments.fee_month, fee_payments.fee_month_end, fee_payments.amount,
                fee_payments.payment_method, fee_payments.paid_on, fee_payments.school_code
         FROM fee_payments JOIN students ON students.id = fee_payments.student_id
         ORDER BY fee_payments.paid_on DESC, fee_payments.id DESC`
      ).all();
      return {
        filename: "fee-payments.csv",
        headers: ["Payment ID", "Student ID", "Student Name", "Fee Type", "Month From", "Month To", "Amount", "Method", "Paid On", "School"],
        rows: rows.map((r) => [r.id, r.student_id, r.name, r.fee_type, r.fee_month, r.fee_month_end, r.amount, r.payment_method, r.paid_on, r.school_code])
      };
    },
    expenses: async () => {
      const rows = await db.prepare(
        `SELECT id, expense_date, expense_date_end, category, description, amount, payment_method, school_code
         FROM daily_expenses ORDER BY expense_date DESC, id DESC`
      ).all();
      return {
        filename: "daily-expenses.csv",
        headers: ["Expense ID", "Date", "End Date", "Category", "Description", "Amount", "Method", "School"],
        rows: rows.map((r) => [r.id, r.expense_date, r.expense_date_end, r.category, r.description, r.amount, r.payment_method, r.school_code])
      };
    },
    leaves: async () => {
      const rows = await db.prepare(
        `SELECT leave_requests.id, users.userid, users.name, leave_requests.from_date,
                leave_requests.to_date, leave_requests.reason, leave_requests.status, leave_requests.created_at
         FROM leave_requests JOIN users ON users.id = leave_requests.user_id
         ORDER BY leave_requests.created_at DESC, leave_requests.id DESC`
      ).all();
      return {
        filename: "leave-requests.csv",
        headers: ["Request ID", "Teacher ID", "Name", "From", "To", "Reason", "Status", "Created At"],
        rows: rows.map((r) => [r.id, r.userid, r.name, r.from_date, r.to_date, r.reason, r.status, r.created_at])
      };
    },
    referrals: async () => {
      const rows = await db.prepare(
        `SELECT referrals.id, users.userid, users.name AS teacher_name, referrals.referred_name,
                referrals.student_name, referrals.position, referrals.mobile_number,
                CASE WHEN referrals.area <> '' THEN referrals.area ELSE referrals.notes END AS area,
                CASE WHEN referrals.area <> '' THEN referrals.notes ELSE '' END AS notes,
                referrals.reward_status, referrals.reward_amount, referrals.created_at
         FROM referrals JOIN users ON users.id = referrals.created_by
         ORDER BY referrals.created_at DESC, referrals.id DESC`
      ).all();
      return {
        filename: "referrals.csv",
        headers: ["Referral ID", "Teacher ID", "Teacher Name", "Referrer Name", "Student Name", "Class", "Mobile", "Area", "Notes", "Reward Status", "Reward Amount", "Created At"],
        rows: rows.map((r) => [r.id, r.userid, r.teacher_name, r.referred_name, r.student_name, r.position, r.mobile_number, r.area, r.notes, r.reward_status, r.reward_amount, r.created_at])
      };
    }
  };

  if (!Object.hasOwn(exporters, type)) {
    return res.status(400).json({ error: "Invalid export type." });
  }
  const { filename, headers, rows } = await exporters[type]();
  const csv = rowsToExcelCsv(headers, rows);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(csv);
});

app.get("/api/developer/settings", requireDeveloper, async (req, res) => {
  const settings = await getSettingsForDeveloperUI(db);
  res.json({ settings });
});

app.put("/api/developer/settings", requireDeveloper, async (req, res) => {
  const result = await saveSettings(db, req.body?.settings || req.body);
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  const settings = await getSettingsForDeveloperUI(db);
  res.json({ message: "Settings saved to database.", settings });
});

app.post("/api/developer/users", requireDeveloper, async (req, res) => {
  const userid = typeof req.body?.userid === "string" ? req.body.userid.trim() : "";
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const role = req.body?.role;
  const targetSchoolCode = req.body?.schoolCode;
  const subject = typeof req.body?.subject === "string" ? req.body.subject.trim() : "";
  const classTeacher = typeof req.body?.classTeacher === "string" ? req.body.classTeacher.trim() : "";
  const phone = typeof req.body?.phone === "string" ? req.body.phone.trim() : "";
  const salary = Number(req.body?.salary);
  const founderAccess = role === "teacher" ? 0 : req.body?.founderAccess === true || req.body?.founderAccess === 1 ? 1 : 0;
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(userid) || !name || name.length > 100 ||
      !developerUserRoles.includes(role) || !isValidDeveloperSchoolCode(targetSchoolCode) ||
      subject.length > 100 || classTeacher.length > 100 || phone.length > 30 ||
      !Number.isSafeInteger(salary) || salary < 0 || !isValidDeveloperPassword(password, true)) {
    return res.status(400).json({ error: "Enter valid user details and a password of 6–64 characters." });
  }
  try {
    await db.prepare(
      `INSERT INTO users
       (userid, name, password_hash, role, school_code, subject, class_teacher, phone, salary, founder_access)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(userid, name, bcrypt.hashSync(password, 10), role, targetSchoolCode, subject, classTeacher, phone, salary, founderAccess);
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "This user ID is already in use at this school." });
    throw error;
  }
  res.status(201).json({ message: "User added." });
});

app.put("/api/developer/users/:id", requireDeveloper, async (req, res) => {
  const id = Number(req.params.id);
  const userid = typeof req.body?.userid === "string" ? req.body.userid.trim() : "";
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const role = req.body?.role;
  const targetSchoolCode = req.body?.schoolCode;
  const subject = typeof req.body?.subject === "string" ? req.body.subject.trim() : "";
  const classTeacher = typeof req.body?.classTeacher === "string" ? req.body.classTeacher.trim() : "";
  const phone = typeof req.body?.phone === "string" ? req.body.phone.trim() : "";
  const salary = Number(req.body?.salary);
  const isActive = req.body?.isActive === false || req.body?.isActive === 0 ? 0 : 1;
  const founderAccess = role === "teacher" ? 0 : req.body?.founderAccess === true || req.body?.founderAccess === 1 ? 1 : 0;
  if (!Number.isSafeInteger(id) || id < 1 || !/^[A-Za-z0-9_-]{1,30}$/.test(userid) ||
      !name || name.length > 100 || !developerUserRoles.includes(role) ||
      !isValidDeveloperSchoolCode(targetSchoolCode) || subject.length > 100 ||
      classTeacher.length > 100 || phone.length > 30 || !Number.isSafeInteger(salary) ||
      salary < 0 || !isValidDeveloperPassword(password, false)) {
    return res.status(400).json({ error: "Enter valid user details. A new password must be at least 6 characters." });
  }
  try {
    const result = await db.prepare(
      `UPDATE users
       SET userid = ?, name = ?, role = ?, school_code = ?, subject = ?,
           class_teacher = ?, phone = ?, salary = ?, is_active = ?, founder_access = ?,
           password_hash = CASE WHEN ? = '' THEN password_hash ELSE ? END
       WHERE id = ?`
    ).run(userid, name, role, targetSchoolCode, subject, classTeacher, phone, salary, isActive, founderAccess,
      password, password ? bcrypt.hashSync(password, 10) : "", id);
    if (!result.changes) return res.status(404).json({ error: "User was not found." });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "This user ID is already in use at this school." });
    throw error;
  }
  res.json({ message: "User updated." });
});

app.post("/api/login", async (req, res, next) => {
  const { role, username, password, challengeId, securityCode } = req.body || {};
  const normalizedUsername = typeof username === "string" ? username.trim() : "";
  const normalizedPassword = typeof password === "string" ? password.trim() : "";
  const normalizedMobile = normalizedPassword;
  if (!["admin", "owner", "management", "managing_director", "principal", "director", "founder", "teacher", "student", "driver", "coaching"].includes(role)) {
    return res.status(400).json({ error: "Choose a School Management role, Founder, Teacher, Student, Driver, or Coaching." });
  }
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(normalizedUsername)) {
    return res.status(400).json({ error: "Enter a valid ID for the selected role." });
  }
  if (role === "student") {
    if (!normalizedPassword || normalizedPassword.length > 64) {
      return res.status(400).json({ error: "Enter your password." });
    }
  } else if (role === "teacher") {
    if (!normalizedPassword || normalizedPassword.length > 64) {
      return res.status(400).json({ error: "Enter your password." });
    }
  } else if (role === "founder") {
    if (!normalizedPassword || normalizedPassword.length > 64) {
      return res.status(400).json({ error: "Enter your password." });
    }
  } else if (role === "driver") {
    if (!normalizedPassword || normalizedPassword.length > 64) {
      return res.status(400).json({ error: "Enter your password." });
    }
  } else if (!/^[6-9]\d{9}$/.test(normalizedMobile)) {
    return res.status(400).json({ error: "Enter your registered 10-digit mobile number in the password field." });
  }
  if (!verifySecurityChallenge(challengeId, securityCode)) {
    return res.status(400).json({ error: "Security code is incorrect or expired. Please try a new code." });
  }

  let user;
  if (role === "management") {
    const matches = await db.prepare(
      `SELECT * FROM users
       WHERE userid = ? AND role IN ('admin', 'managing_director', 'principal', 'director')
         AND school_code = ? AND is_active = 1`
    ).all(normalizedUsername, schoolCode);
    if (matches.length !== 1) {
      return res.status(401).json({ error: "Management ID or mobile password is incorrect." });
    }
    user = matches[0];
    if (user.role === "admin" && !user.phone) {
      if (!bcrypt.compareSync(normalizedMobile, user.password_hash)) {
        return res.status(401).json({ error: "Management ID or mobile password is incorrect." });
      }
      await db.prepare("UPDATE users SET phone = ?, password_hash = ? WHERE id = ? AND phone = ''")
        .run(normalizedMobile, bcrypt.hashSync(normalizedMobile, 10), user.id);
      user.phone = normalizedMobile;
    }
    if (user.phone !== normalizedMobile || !bcrypt.compareSync(normalizedMobile, user.password_hash)) {
      return res.status(401).json({ error: "Management ID or mobile password is incorrect." });
    }
  } else if (role === "admin" || role === "owner") {
    user = await db.prepare(
      `SELECT * FROM users
       WHERE userid = ? AND role = 'admin' AND school_code = ? AND is_active = 1`
    ).get(normalizedUsername, schoolCode);
    if (!user || (user.phone && user.phone !== normalizedMobile)) {
      return res.status(401).json({ error: "Mobile number or password is incorrect." });
    }
    if (!user.phone) {
      if (!bcrypt.compareSync(normalizedMobile, user.password_hash)) {
        return res.status(401).json({ error: "Admin account is not set up for mobile-number login." });
      }
      await db.prepare("UPDATE users SET phone = ?, password_hash = ? WHERE id = ? AND phone = ''")
        .run(normalizedMobile, bcrypt.hashSync(normalizedMobile, 10), user.id);
      user.phone = normalizedMobile;
    }
  } else if (role === "founder") {
    user = await db.prepare(
      `SELECT * FROM users
       WHERE userid = ? AND (role = 'founder' OR founder_access = 1)
         AND school_code = ? AND is_active = 1`
    ).get(normalizedUsername, schoolCode);
    if (!user || !bcrypt.compareSync(normalizedPassword, user.password_hash)) {
      return res.status(401).json({ error: "Founder ID or mobile password is incorrect." });
    }
    user.role = "founder";
  } else if (role === "coaching") {
    const coachingAdminId = process.env.COACHING_ADMIN_ID || "coachadmin";
    user = await db.prepare(
      `SELECT * FROM users
       WHERE userid = ? AND role = 'admin' AND school_code = 'GCC' AND is_active = 1`
    ).get(normalizedUsername);
    if (
      !user || user.userid !== coachingAdminId ||
      user.phone !== normalizedMobile || !bcrypt.compareSync(normalizedMobile, user.password_hash)
    ) {
      return res.status(401).json({ error: "Coaching ID or mobile password is incorrect." });
    }
  } else if (role === "student") {
    const matches = await db.prepare(
      `SELECT id, student_id, name, roll_number, class_number, mobile_no,
              password_hash, school_code, is_active
       FROM students
       WHERE student_id = ? AND school_code = ? AND is_active = 1`
    ).all(normalizedUsername, schoolCode);
    if (
      matches.length !== 1 ||
      !matches[0].password_hash ||
      !bcrypt.compareSync(normalizedPassword, matches[0].password_hash)
    ) {
      return res.status(401).json({ error: "Student ID or password is incorrect." });
    }
    user = matches[0];
    user.role = "student";
    user.userid = user.student_id;
    user.phone = user.mobile_no;
  } else if (role === "teacher") {
    const matches = await db.prepare(
      `SELECT * FROM users
       WHERE role = 'teacher' AND userid = ? AND school_code = ? AND is_active = 1`
    ).all(normalizedUsername, schoolCode);
    if (matches.length !== 1 || !bcrypt.compareSync(normalizedPassword, matches[0].password_hash)) {
      return res.status(401).json({ error: "Teacher ID or password is incorrect." });
    }
    user = matches[0];
  } else if (role === "driver") {
    user = await db.prepare(
      `SELECT * FROM users
       WHERE role = 'driver' AND userid = ? AND school_code = ? AND is_active = 1`
    ).get(normalizedUsername, schoolCode);
    if (!user || !bcrypt.compareSync(normalizedPassword, user.password_hash)) {
      return res.status(401).json({ error: "Driver ID or password is incorrect." });
    }
  } else {
    const matches = await db.prepare(
      `SELECT * FROM users
       WHERE phone = ? AND role = ? AND userid = ? AND school_code = ? AND is_active = 1`
    ).all(normalizedMobile, role, normalizedUsername, schoolCode);
    if (matches.length !== 1) {
      return res.status(401).json({ error: "Mobile number or password is incorrect." });
    }
    user = matches[0];
  }

  beginPortalSession(req, res, next, user, "user");
});

const studentResetTokens = new Map();
const studentResetTokenLifetime = 10 * 60 * 1000;

function createStudentResetToken(userId, studentId) {
  const now = Date.now();
  for (const [token, entry] of studentResetTokens) {
    if (entry.expiresAt <= now) studentResetTokens.delete(token);
  }
  while (studentResetTokens.size >= 1000) {
    studentResetTokens.delete(studentResetTokens.keys().next().value);
  }
  const token = crypto.randomBytes(32).toString("hex");
  studentResetTokens.set(token, {
    userId,
    studentId,
    expiresAt: now + studentResetTokenLifetime
  });
  return token;
}

function getValidStudentResetToken(token) {
  if (typeof token !== "string" || !token) return null;
  const entry = studentResetTokens.get(token);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    studentResetTokens.delete(token);
    return null;
  }
  return entry;
}

function normalizeDob(value) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const [year, month, day] = text.split("-").map(Number);
  const currentYear = new Date().getFullYear();
  if (year < 1990 || year > currentYear || month < 1 || month > 12 || day < 1 || day > 31) return "";
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return "";
  }
  return text;
}

function normalizeSecurityText(value, kind = "general") {
  let cleaned = (typeof value === "string" ? value : "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";

  const tokens = cleaned.split(" ");
  const fillerWords = kind === "teacher"
    ? new Set(["mr", "mrs", "ms", "miss", "dr", "sir", "madam", "maam", "mam", "ji", "teacher"])
    : kind === "color"
      ? new Set(["color", "colour"])
      : new Set();
  if (fillerWords.size > 0) {
    const filtered = tokens.filter((word) => !fillerWords.has(word));
    if (filtered.length > 0) cleaned = filtered.join(" ");
  }
  return cleaned;
}

function collapseRepeatedLetters(value) {
  return value.replace(/(.)\1+/g, "$1");
}

function damerauLevenshtein(a, b) {
  const lenA = a.length;
  const lenB = b.length;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;

  const dp = Array.from({ length: lenA + 1 }, () => new Array(lenB + 1).fill(0));
  for (let i = 0; i <= lenA; i += 1) dp[i][0] = i;
  for (let j = 0; j <= lenB; j += 1) dp[0][j] = j;

  for (let i = 1; i <= lenA; i += 1) {
    for (let j = 1; j <= lenB; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[lenA][lenB];
}

function isFuzzyAnswerMatch(saved, input, kind = "general") {
  const normSaved = normalizeSecurityText(saved, kind);
  const normInput = normalizeSecurityText(input, kind);
  if (!normSaved || !normInput) return false;
  if (normSaved === normInput) return true;

  const collapsedSaved = collapseRepeatedLetters(normSaved);
  const collapsedInput = collapseRepeatedLetters(normInput);
  if (collapsedSaved === collapsedInput) return true;

  const maxLen = Math.max(normSaved.length, normInput.length);
  const distance = damerauLevenshtein(normSaved, normInput);
  const allowedDistance = maxLen <= 3
    ? 0
    : maxLen <= 5
      ? 1
      : maxLen <= 9
        ? 2
        : Math.min(4, Math.floor(maxLen * 0.25));
  if (distance <= allowedDistance) return true;

  if (Math.max(collapsedSaved.length, collapsedInput.length) >= 4) {
    const collapsedDistance = damerauLevenshtein(collapsedSaved, collapsedInput);
    if (collapsedDistance <= 1) return true;
  }
  return false;
}

function parseStudentSecurityAnswers(body) {
  const dob = normalizeDob(body?.dob);
  const favouriteColor = normalizeSecurityText(body?.favouriteColor, "color");
  const favouriteTeacher = normalizeSecurityText(body?.favouriteTeacher, "teacher");
  const favouriteFood = normalizeSecurityText(body?.favouriteFood, "general");
  const favouriteHobby = normalizeSecurityText(body?.favouriteHobby, "general");

  if (!dob) {
    return { error: "Select a valid Date of Birth." };
  }
  if (!favouriteColor || favouriteColor.length > 100) {
    return { error: "Enter your Favourite Colour." };
  }
  if (!favouriteTeacher || favouriteTeacher.length > 100) {
    return { error: "Enter your Favourite Teacher's name." };
  }
  if (!favouriteFood || favouriteFood.length > 100) {
    return { error: "Enter your Favourite Food." };
  }
  if (!favouriteHobby || favouriteHobby.length > 100) {
    return { error: "Enter your Favourite Hobby." };
  }

  return {
    dob,
    favouriteColor,
    favouriteTeacher,
    favouriteFood,
    favouriteHobby
  };
}

app.post("/api/student/change-password/verify", async (req, res) => {
  const { studentId, oldPassword, newPassword } = req.body || {};
  const normalizedStudentId = typeof studentId === "string" ? studentId.trim() : "";
  const normalizedOldPassword = typeof oldPassword === "string" ? oldPassword.trim() : "";
  const normalizedNewPassword = typeof newPassword === "string" ? newPassword.trim() : "";

  if (!/^[A-Za-z0-9_-]{1,30}$/.test(normalizedStudentId)) {
    return res.status(400).json({ error: "Enter a valid Student ID." });
  }
  if (!normalizedOldPassword) {
    return res.status(400).json({ error: "Enter your old password." });
  }
  if (normalizedNewPassword.length < 6 || normalizedNewPassword.length > 64) {
    return res.status(400).json({ error: "New password must be between 6 and 64 characters." });
  }
  if (normalizedOldPassword === normalizedNewPassword) {
    return res.status(400).json({ error: "New password must be different from your old password." });
  }

  const matches = await db.prepare(
    `SELECT id, password_hash
     FROM students
     WHERE student_id = ? AND school_code = ? AND is_active = 1`
  ).all(normalizedStudentId, schoolCode);

  if (
    matches.length !== 1 ||
    !matches[0].password_hash ||
    !bcrypt.compareSync(normalizedOldPassword, matches[0].password_hash)
  ) {
    return res.status(401).json({ error: "Student ID or old password is incorrect." });
  }

  res.json({ ok: true });
});

app.post("/api/student/change-password", async (req, res) => {
  const { studentId, oldPassword, newPassword } = req.body || {};
  const normalizedStudentId = typeof studentId === "string" ? studentId.trim() : "";
  const normalizedOldPassword = typeof oldPassword === "string" ? oldPassword.trim() : "";
  const normalizedNewPassword = typeof newPassword === "string" ? newPassword.trim() : "";

  if (!/^[A-Za-z0-9_-]{1,30}$/.test(normalizedStudentId)) {
    return res.status(400).json({ error: "Enter a valid Student ID." });
  }
  if (!normalizedOldPassword) {
    return res.status(400).json({ error: "Enter your old password." });
  }
  if (normalizedNewPassword.length < 6 || normalizedNewPassword.length > 64) {
    return res.status(400).json({ error: "New password must be between 6 and 64 characters." });
  }
  if (normalizedOldPassword === normalizedNewPassword) {
    return res.status(400).json({ error: "New password must be different from your old password." });
  }

  const security = parseStudentSecurityAnswers(req.body);
  if (security.error) {
    return res.status(400).json({ error: security.error });
  }

  const matches = await db.prepare(
    `SELECT id, password_hash
     FROM students
     WHERE student_id = ? AND school_code = ? AND is_active = 1`
  ).all(normalizedStudentId, schoolCode);

  if (
    matches.length !== 1 ||
    !matches[0].password_hash ||
    !bcrypt.compareSync(normalizedOldPassword, matches[0].password_hash)
  ) {
    return res.status(401).json({ error: "Student ID or old password is incorrect." });
  }

  const savePasswordAndSecurity = db.transaction(async () => {
    await db.prepare(
      `UPDATE students
       SET password_hash = ?, password_encrypted = ?
       WHERE id = ? AND school_code = ?`
    ).run(
      bcrypt.hashSync(normalizedNewPassword, 10),
      encryptStudentPassword(normalizedNewPassword),
      matches[0].id,
      schoolCode
    );

    await db.prepare(
      `INSERT INTO student_security_answers
         (student_id, dob, favourite_color, favourite_teacher, favourite_food, favourite_hobby, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (student_id) DO UPDATE SET
         dob = EXCLUDED.dob,
         favourite_color = EXCLUDED.favourite_color,
         favourite_teacher = EXCLUDED.favourite_teacher,
         favourite_food = EXCLUDED.favourite_food,
         favourite_hobby = EXCLUDED.favourite_hobby,
         updated_at = EXCLUDED.updated_at`
    ).run(
      matches[0].id,
      security.dob,
      security.favouriteColor,
      security.favouriteTeacher,
      security.favouriteFood,
      security.favouriteHobby,
      new Date().toISOString()
    );
  });

  await savePasswordAndSecurity();

  res.json({
    message: "Password changed and security questions saved! You can now log in with your new password."
  });
});

app.post("/api/student/forgot-password/check", async (req, res) => {
  const normalizedStudentId = typeof req.body?.studentId === "string" ? req.body.studentId.trim() : "";
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(normalizedStudentId)) {
    return res.status(400).json({ error: "Enter a valid Student ID." });
  }

  const matches = await db.prepare(
    `SELECT students.student_id, ssa.dob
     FROM students
     LEFT JOIN student_security_answers ssa ON ssa.student_id = students.id
     WHERE students.student_id = ? AND students.school_code = ? AND students.is_active = 1`
  ).all(normalizedStudentId, schoolCode);

  if (matches.length !== 1) {
    return res.status(404).json({ error: "Student ID was not found or is inactive." });
  }

  if (!matches[0].dob) {
    return res.json({
      hasSecurityAnswers: false,
      studentId: matches[0].student_id,
      message: "Security questions are not set up for this account yet. Please contact your class mentor to reset your password."
    });
  }

  res.json({
    hasSecurityAnswers: true,
    studentId: matches[0].student_id
  });
});

app.post("/api/student/forgot-password/verify", async (req, res) => {
  const normalizedStudentId = typeof req.body?.studentId === "string" ? req.body.studentId.trim() : "";
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(normalizedStudentId)) {
    return res.status(400).json({ error: "Enter a valid Student ID." });
  }

  const security = parseStudentSecurityAnswers(req.body);
  if (security.error) {
    return res.status(400).json({ error: security.error });
  }

  const matches = await db.prepare(
    `SELECT students.id, students.student_id,
            ssa.dob, ssa.favourite_color, ssa.favourite_teacher,
            ssa.favourite_food, ssa.favourite_hobby
     FROM students
     LEFT JOIN student_security_answers ssa ON ssa.student_id = students.id
     WHERE students.student_id = ? AND students.school_code = ? AND students.is_active = 1`
  ).all(normalizedStudentId, schoolCode);

  if (matches.length !== 1) {
    return res.status(401).json({ error: "Student ID was not found or is inactive." });
  }

  const record = matches[0];
  if (!record.dob) {
    return res.status(400).json({
      error: "Security questions are not set up for this account yet. Please contact your class mentor to reset your password."
    });
  }

  const allMatch =
    record.dob === security.dob &&
    isFuzzyAnswerMatch(record.favourite_color, req.body?.favouriteColor, "color") &&
    isFuzzyAnswerMatch(record.favourite_teacher, req.body?.favouriteTeacher, "teacher") &&
    isFuzzyAnswerMatch(record.favourite_food, req.body?.favouriteFood, "general") &&
    isFuzzyAnswerMatch(record.favourite_hobby, req.body?.favouriteHobby, "general");

  if (!allMatch) {
    return res.status(401).json({
      error: "One or more security answers did not match. Please contact your class mentor to reset your password."
    });
  }

  const resetToken = createStudentResetToken(record.id, record.student_id);
  res.json({
    resetToken,
    studentId: record.student_id,
    message: "All 5 answers verified! Now create your new password."
  });
});

app.post("/api/student/forgot-password/reset", async (req, res) => {
  const { resetToken, newPassword, confirmPassword } = req.body || {};
  const tokenEntry = getValidStudentResetToken(resetToken);
  if (!tokenEntry) {
    return res.status(401).json({
      error: "Your verification session expired. Please verify your 5 security answers again."
    });
  }

  const normalizedNewPassword = typeof newPassword === "string" ? newPassword.trim() : "";
  const normalizedConfirmPassword = typeof confirmPassword === "string" ? confirmPassword.trim() : "";

  if (normalizedNewPassword.length < 6 || normalizedNewPassword.length > 64) {
    return res.status(400).json({ error: "New password must be between 6 and 64 characters." });
  }
  if (normalizedNewPassword !== normalizedConfirmPassword) {
    return res.status(400).json({ error: "New password and confirm password do not match." });
  }

  studentResetTokens.delete(resetToken);

  await db.prepare(
    `UPDATE students
     SET password_hash = ?, password_encrypted = ?
     WHERE id = ? AND school_code = ?`
  ).run(
    bcrypt.hashSync(normalizedNewPassword, 10),
    encryptStudentPassword(normalizedNewPassword),
    tokenEntry.userId,
    schoolCode
  );

  res.json({
    studentId: tokenEntry.studentId,
    message: "Password reset successfully! You can now log in with your new password."
  });
});

app.post("/api/coaching/login", async (req, res, next) => {
  const role = typeof req.body?.role === "string" ? req.body.role : "";
  const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password.trim() : "";
  if (!["admin", "teacher", "student"].includes(role) || !/^[A-Za-z0-9_-]{1,30}$/.test(username)) {
    return res.status(400).json({ error: "Select Admin, Teacher, or Student and enter a valid ID." });
  }
  if (["teacher", "student"].includes(role) && (password.length < 6 || password.length > 64)) {
    return res.status(400).json({ error: "Enter a password between 6 and 64 characters." });
  }
  if (!verifySecurityChallenge(req.body?.challengeId, req.body?.securityCode)) {
    return res.status(400).json({ error: "Security code is incorrect or expired. Please try a new code." });
  }
  if (role === "admin") {
    const expectedId = process.env.COACHING_ADMIN_ID || "coachadmin";
    const admin = await db.prepare(
      "SELECT * FROM users WHERE userid = ? AND role = 'admin' AND school_code = 'GCC' AND is_active = 1"
    ).get(username);
    if (
      username !== expectedId || !admin || admin.phone !== password ||
      !bcrypt.compareSync(password, admin.password_hash)
    ) return res.status(401).json({ error: "Coaching Admin ID or password is incorrect." });
    return beginPortalSession(req, res, next, admin, "user");
  }

  const person = await db.prepare(
    `SELECT * FROM coaching_people WHERE person_type = ? AND member_id = ?`
  ).get(role, username);
  const passwordMatches = person && (role === "teacher"
    ? person.password_hash
      ? bcrypt.compareSync(password, person.password_hash)
      : person.mobile === password
    : person.password_hash
      ? bcrypt.compareSync(password, person.password_hash)
      : person.mobile === password);
  if (!passwordMatches) return res.status(401).json({ error: `${role === "teacher" ? "Teacher" : "Student"} ID or password is incorrect.` });
  if (!person.password_hash) {
    await db.prepare("UPDATE coaching_people SET password_hash = ? WHERE id = ?")
      .run(bcrypt.hashSync(password, 10), person.id);
  }
  if (role === "teacher") {
    await db.prepare(
      `INSERT INTO coaching_attendance (person_id, attendance_date, check_in, status, created_by)
       VALUES (?, ?, ?, 'Present', ?)
       ON CONFLICT (person_id, attendance_date) DO UPDATE SET
         check_in = CASE WHEN coaching_attendance.check_in = '' THEN EXCLUDED.check_in ELSE coaching_attendance.check_in END,
         status = 'Present'`
    ).run(person.id, getSchoolDate(), getSchoolTime(), person.created_by);
  }
  req.session.regenerate((error) => {
    if (error) return next(error);
    req.session.user = {
      id: person.id,
      personId: person.id,
      username: person.member_id,
      fullName: person.full_name,
      role: `coaching_${role}`,
      schoolCode: "GCC",
      className: person.class_name
    };
    req.session.save((saveError) => {
      if (saveError) return next(saveError);
      res.json({ user: req.session.user });
    });
  });
});

app.get("/api/coaching/me", requireCoachingRoles(["coaching_admin", "coaching_teacher", "coaching_student", "admin"]), async (req, res) => {
  const user = req.session.user;
  res.json({ user: { ...user, role: user.role === "admin" ? "coaching_admin" : user.role } });
});

app.get("/api/coaching/people", requireCoachingRoles(["coaching_admin", "coaching_teacher", "coaching_student", "admin"]), async (req, res) => {
  const type = req.query.type;
  if (type && !["teacher", "student"].includes(type)) {
    return res.status(400).json({ error: "Choose teacher or student." });
  }
  const user = req.session.user;
  const ownType = user.role === "coaching_teacher" ? "teacher" : user.role === "coaching_student" ? "student" : "";
  if (ownType && type && ownType !== type) return res.json({ people: [] });
  const people = await db.prepare(
    `SELECT id, person_type AS "personType", member_id AS "memberId", full_name AS "fullName",
            class_name AS "className", subject, medium, mobile
     FROM coaching_people WHERE (? = '' OR person_type = ?) AND (? = 0 OR id = ?)
     ORDER BY person_type, full_name`
  ).all(type || "", type || "", ownType ? user.personId : 0, ownType ? user.personId : 0);
  res.json({ people });
});

app.post("/api/coaching/people", requireCoachingAdmin, async (req, res) => {
  const type = typeof req.body?.type === "string" ? req.body.type.trim() : "";
  let memberId = typeof req.body?.memberId === "string" ? req.body.memberId.trim() : "";
  const fullName = typeof req.body?.fullName === "string" ? req.body.fullName.trim() : "";
  const className = typeof req.body?.className === "string" ? req.body.className.trim() : "";
  const subject = typeof req.body?.subject === "string" ? req.body.subject.trim() : "";
  const medium = typeof req.body?.medium === "string" ? req.body.medium.trim() : "";
  const mobile = typeof req.body?.mobile === "string" ? req.body.mobile.trim() : "";
  const requestedPassword = typeof req.body?.password === "string" ? req.body.password : "";
  if ((type === "teacher" || type === "student") && !memberId) {
    const prefix = type === "teacher" ? "GCT" : "GCS";
    const idPattern = new RegExp(`^${prefix}(\\d+)$`, "i");
    const ids = await db.prepare(
      "SELECT member_id AS \"memberId\" FROM coaching_people WHERE person_type = ?"
    ).all(type);
    const highestId = ids.reduce((highest, person) => {
      const match = idPattern.exec(String(person.memberId));
      return match ? Math.max(highest, Number(match[1])) : highest;
    }, 0);
    memberId = `${prefix}${String(highestId + 1).padStart(4, "0")}`;
  }
  if (!["teacher", "student"].includes(type) || !/^[A-Za-z0-9_-]{1,30}$/.test(memberId)) {
    return res.status(400).json({ error: "Choose a member type and enter a valid ID." });
  }
  if (!fullName || fullName.length > 100 || !className || className.length > 40) {
    return res.status(400).json({ error: "Enter the name and class/batch." });
  }
  if (!/^[6-9]\d{9}$/.test(mobile)) {
    return res.status(400).json({ error: "Enter a valid 10-digit mobile number." });
  }
  if (type === "teacher" && (!subject || subject.length > 100 || !["Class 7-10", "Class 11-12"].includes(className) || !["CBSE", "BSEB"].includes(medium))) {
    return res.status(400).json({ error: "Choose a class group and medium, and enter the subject." });
  }
  if (type === "student" && (!/^Class (7|8|9|10|11|12)$/.test(className) || !["CBSE", "BSEB"].includes(medium) || (requestedPassword && (requestedPassword.length < 6 || requestedPassword.length > 64)))) {
    return res.status(400).json({ error: "Choose a class and medium. If provided, password must be between 6 and 64 characters." });
  }
  const initialPassword = requestedPassword || (type === "teacher"
    ? crypto.randomBytes(9).toString("base64url")
    : generateTemporaryStudentPassword());
  try {
    await db.prepare(
      `INSERT INTO coaching_people (person_type, member_id, full_name, class_name, subject, medium, mobile, password_hash, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(type, memberId, fullName, className, subject, medium, mobile, bcrypt.hashSync(initialPassword, 10), req.session.user.id);
  } catch (error) {
    if (error.code === "23505" || error.code?.startsWith("SQLITE_CONSTRAINT")) {
      return res.status(409).json({ error: `This ${type} ID is already in use.` });
    }
    throw error;
  }
  res.status(201).json({
    message: `${type === "teacher" ? "Teacher" : "Student"} added.`,
    memberId,
    temporaryPassword: initialPassword,
    ...(type === "teacher" ? { teacher: { memberId, fullName, className, subject, medium, mobile, password: initialPassword } } : {})
  });
});

app.get("/api/coaching/attendance", requireCoachingRoles(["coaching_admin", "coaching_teacher", "coaching_student", "admin"]), async (req, res) => {
  const type = req.query.type;
  const month = typeof req.query.month === "string" ? req.query.month : "";
  const requestedFrom = typeof req.query.from === "string" ? req.query.from : "";
  const requestedTo = typeof req.query.to === "string" ? req.query.to : "";
  let from = requestedFrom;
  let to = requestedTo;
  if (!from && !to && /^\d{4}-\d{2}$/.test(month)) {
    from = `${month}-01`;
    const [year, monthNumber] = month.split("-").map(Number);
    to = `${year}-${String(monthNumber).padStart(2, "0")}-${String(new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()).padStart(2, "0")}`;
  }
  if (!["teacher", "student"].includes(type) || !isValidDate(from) || !isValidDate(to) || from > to) {
    return res.status(400).json({ error: "Choose a member type and a valid date range." });
  }
  const user = req.session.user;
  const ownType = user.role === "coaching_teacher" ? "teacher" : user.role === "coaching_student" ? "student" : "";
  if (ownType && ownType !== type) return res.json({ records: [] });
  const ownId = ownType ? user.personId : 0;
  const records = await db.prepare(
    `SELECT a.id, a.attendance_date AS date, a.check_in AS "checkIn", a.check_out AS "checkOut", a.status,
            p.member_id AS "memberId", p.full_name AS "fullName", p.class_name AS "className"
     FROM coaching_attendance a JOIN coaching_people p ON p.id = a.person_id
     WHERE p.person_type = ? AND a.attendance_date >= ? AND a.attendance_date <= ? AND (? = 0 OR p.id = ?)
     ORDER BY a.attendance_date DESC, p.full_name`
  ).all(type, from, to, ownId, ownId);
  res.json({ records });
});

app.post("/api/coaching/attendance", requireCoachingRoles(["coaching_admin", "coaching_teacher"]), async (req, res) => {
  const personId = Number(req.body?.personId);
  const date = typeof req.body?.date === "string" ? req.body.date : "";
  const type = typeof req.body?.type === "string" ? req.body.type : "";
  const checkIn = typeof req.body?.checkIn === "string" ? req.body.checkIn : "";
  const checkOut = typeof req.body?.checkOut === "string" ? req.body.checkOut : "";
  const status = req.body?.status === "Absent" ? "Absent" : "Present";
  if (!Number.isSafeInteger(personId) || personId < 1 || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !["teacher", "student"].includes(type)) {
    return res.status(400).json({ error: "Choose a person, date, and attendance type." });
  }
  const person = await db.prepare("SELECT id FROM coaching_people WHERE id = ? AND person_type = ?").get(personId, type);
  if (!person) return res.status(404).json({ error: "Coaching member not found." });
  if (req.session.user.role === "coaching_teacher" && (type !== "teacher" || personId !== req.session.user.personId)) {
    return res.status(403).json({ error: "Teachers can only update their own attendance." });
  }
  await db.prepare(
    `INSERT INTO coaching_attendance (person_id, attendance_date, check_in, check_out, status, created_by)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (person_id, attendance_date) DO UPDATE SET
       check_in = EXCLUDED.check_in, check_out = EXCLUDED.check_out, status = EXCLUDED.status`
  ).run(personId, date, checkIn, checkOut, status, req.session.user.id);
  res.status(201).json({ message: "Attendance saved." });
});

app.get("/api/coaching/fees", requireCoachingAdmin, async (req, res) => {
  const students = await db.prepare(
    `SELECT id, member_id AS "memberId", full_name AS "fullName", class_name AS "className"
     FROM coaching_people WHERE person_type = 'student' ORDER BY full_name`
  ).all();
  const payments = await db.prepare(
    `SELECT f.id, f.class_group AS "classGroup", f.fee_type AS "feeType", f.amount,
            f.paid_on AS "paidOn", f.payment_method AS "paymentMethod",
            p.member_id AS "studentId", p.full_name AS "studentName"
     FROM coaching_fee_payments f JOIN coaching_people p ON p.id = f.student_id
     ORDER BY f.paid_on DESC, f.id DESC LIMIT 200`
  ).all();
  res.json({ students, payments });
});

app.post("/api/coaching/fees", requireCoachingAdmin, async (req, res) => {
  const studentId = Number(req.body?.studentId);
  const classGroup = typeof req.body?.classGroup === "string" ? req.body.classGroup : "";
  const feeType = typeof req.body?.feeType === "string" ? req.body.feeType : "";
  const amount = Number(req.body?.amount);
  const paidOn = typeof req.body?.paidOn === "string" ? req.body.paidOn : "";
  const paymentMethod = typeof req.body?.paymentMethod === "string" ? req.body.paymentMethod : "";
  if (!Number.isSafeInteger(studentId) || studentId < 1 || !["Class 7", "Class 8", "Class 9", "Class 10", "Class 11", "Class 12", "Class 7-10", "Class 11-12"].includes(classGroup) ||
      !["Tuition", "Admission", "Examination", "Transport", "Other"].includes(feeType) ||
      !Number.isFinite(amount) || amount <= 0 || amount > 100000000 || !isValidDate(paidOn) ||
      !["Cash", "UPI", "Bank transfer", "Cheque", "Other"].includes(paymentMethod)) {
    return res.status(400).json({ error: "Enter valid class, student, fee, amount, date, and payment method." });
  }
  const student = await db.prepare(
    "SELECT id FROM coaching_people WHERE id = ? AND person_type = 'student' AND class_name = ?"
  ).get(studentId, classGroup);
  if (!student) return res.status(400).json({ error: "Select a student from the chosen class group." });
  await db.prepare(
    `INSERT INTO coaching_fee_payments (student_id, class_group, fee_type, amount, paid_on, payment_method, received_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(studentId, classGroup, feeType, amount, paidOn, paymentMethod, req.session.user.id);
  res.status(201).json({ message: "Fee payment recorded." });
});

app.get("/api/coaching/assignments", requireCoachingRoles(["coaching_admin", "coaching_teacher", "coaching_student", "admin"]), async (req, res) => {
  const user = req.session.user;
  const className = ["coaching_student", "coaching_teacher"].includes(user.role) ? user.className : "";
  const assignments = await db.prepare(
    `SELECT id, title, details, class_name AS "className", subject, due_date AS "dueDate", created_at AS "createdAt"
     FROM coaching_assignments WHERE (? = '' OR class_name = ?) ORDER BY created_at DESC`
  ).all(className, className);
  res.json({ assignments });
});

app.post("/api/coaching/assignments", requireCoachingAdmin, async (req, res) => {
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const details = typeof req.body?.details === "string" ? req.body.details.trim() : "";
  const className = typeof req.body?.className === "string" ? req.body.className.trim() : "";
  const subject = typeof req.body?.subject === "string" ? req.body.subject.trim() : "";
  const dueDate = typeof req.body?.dueDate === "string" ? req.body.dueDate : "";
  if (!title || !className || title.length > 120 || details.length > 3000 || className.length > 40) {
    return res.status(400).json({ error: "Enter an assignment title, class/batch, and valid details." });
  }
  await db.prepare(
    "INSERT INTO coaching_assignments (title, details, class_name, subject, due_date, created_by) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(title, details, className, subject, dueDate, req.session.user.id);
  res.status(201).json({ message: "Assignment added." });
});

app.get("/api/coaching/pyqs", requireCoachingRoles(["coaching_admin", "coaching_teacher", "coaching_student", "admin"]), async (req, res) => {
  const user = req.session.user;
  const className = ["coaching_student", "coaching_teacher"].includes(user.role) ? user.className : "";
  const pyqs = await db.prepare(
    `SELECT id, title, class_name AS "className", subject, exam_year AS "examYear", file_url AS "fileUrl", notes
     FROM coaching_pyqs WHERE (? = '' OR class_name = ?) ORDER BY exam_year DESC, title`
  ).all(className, className);
  res.json({ pyqs });
});

app.post("/api/coaching/pyqs", requireCoachingAdmin, async (req, res) => {
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const className = typeof req.body?.className === "string" ? req.body.className.trim() : "";
  const subject = typeof req.body?.subject === "string" ? req.body.subject.trim() : "";
  const examYear = Number(req.body?.examYear);
  const fileUrl = typeof req.body?.fileUrl === "string" ? req.body.fileUrl.trim() : "";
  const notes = typeof req.body?.notes === "string" ? req.body.notes.trim() : "";
  if (!title || !className || !Number.isSafeInteger(examYear) || examYear < 1990 || examYear > new Date().getFullYear() + 1) {
    return res.status(400).json({ error: "Enter the PYQ title, class/batch, and valid exam year." });
  }
  if (fileUrl && !/^https?:\/\//i.test(fileUrl)) return res.status(400).json({ error: "PYQ link must start with http:// or https://." });
  await db.prepare(
    "INSERT INTO coaching_pyqs (title, class_name, subject, exam_year, file_url, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).run(title, className, subject, examYear, fileUrl, notes, req.session.user.id);
  res.status(201).json({ message: "PYQ added." });
});

app.post("/api/coaching/logout", requireCoachingRoles(["coaching_admin", "coaching_teacher", "coaching_student", "admin"]), async (req, res, next) => {
  if (req.session.loginSessionId) {
    await db.prepare("UPDATE login_sessions SET logged_out_at = ? WHERE id = ? AND logged_out_at IS NULL")
      .run(new Date().toISOString(), req.session.loginSessionId);
  }
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie("coaching.sid");
    res.json({ message: "Logged out." });
  });
});

app.get("/api/me", requireAuthenticated, async (req, res) => {
  const active = await isSessionActiveForRole(req.session.user, req.session.user.role);
  if (!active) {
    if (req.mobileToken) {
      mobileTokenCache.delete(req.mobileToken);
      await db.prepare("DELETE FROM mobile_tokens WHERE token = ?").run(req.mobileToken);
    }
    return req.session.destroy(() => {
      res.clearCookie("connect.sid");
      res.status(401).json({ error: "Please sign in to continue." });
    });
  }
  res.json({ user: req.session.user });
});

app.put("/api/profile/mobile", requireAdmin, async (req, res) => {
  const { mobile, password } = req.body || {};
  const normalizedMobile = typeof mobile === "string" ? mobile.trim() : "";
  if (!/^[6-9]\d{9}$/.test(normalizedMobile)) {
    return res.status(400).json({ error: "Enter a valid 10-digit mobile number." });
  }
  if (typeof password !== "string" || !/^[6-9]\d{9}$/.test(password.trim())) {
    return res.status(400).json({ error: "Enter your current 10-digit mobile password." });
  }
  const owner = await db.prepare(
    "SELECT id, phone, password_hash FROM users WHERE id = ? AND role = 'admin' AND school_code = ?"
  ).get(req.session.user.id, schoolCode);
  if (
    !owner ||
    (owner.phone !== password.trim() && !bcrypt.compareSync(password.trim(), owner.password_hash))
  ) {
    return res.status(401).json({ error: "Current password is incorrect." });
  }
  await db.prepare("UPDATE users SET phone = ?, password_hash = ? WHERE id = ?")
    .run(normalizedMobile, bcrypt.hashSync(normalizedMobile, 10), owner.id);
  req.session.user.phone = normalizedMobile;
  res.json({ message: "Admin mobile number saved.", phone: normalizedMobile });
});

app.post("/api/logout", requireAdmin, async (req, res, next) => {
  await endPortalSession(req, res, next, "connect.sid");
});

app.post("/api/founder/logout", requireFounder, async (req, res, next) => {
  await endPortalSession(req, res, next, "connect.sid");
});

app.get("/api/founder/attendance", requireFounder, async (req, res) => {
  const hasRange = req.query.from !== undefined || req.query.to !== undefined;
  const from = typeof req.query.from === "string" ? req.query.from.trim() : "";
  const to = typeof req.query.to === "string" ? req.query.to.trim() : "";
  if (hasRange && (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to))) {
    return res.status(400).json({ error: "Select valid FROM and To dates." });
  }
  if (hasRange && from > to) return res.status(400).json({ error: "FROM date cannot be after To date." });
  const month = typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month)
    ? req.query.month
    : getSchoolDate().slice(0, 7);
  const sessions = await db.prepare(
    `SELECT id, logged_in_at AS "loginTime", logged_out_at AS "logoutTime"
     FROM login_sessions
     WHERE user_id = ? AND school_code = ? AND role = 'founder'
     ORDER BY logged_in_at DESC`
  ).all(req.session.user.id, schoolCode);
  const dateFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
  });
  const dayFormatter = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Kolkata", weekday: "long"
  });
  const records = sessions.map((session) => {
    const date = dateFormatter.format(new Date(session.loginTime));
    return {
      ...session,
      date,
      day: dayFormatter.format(new Date(session.loginTime)),
      totalMinutes: session.logoutTime
        ? Math.max(0, Math.floor((Date.parse(session.logoutTime) - Date.parse(session.loginTime)) / 60000))
        : null,
      status: session.logoutTime ? "Completed" : "Logged in"
    };
  }).filter((record) => hasRange ? record.date >= from && record.date <= to : record.date.startsWith(month));
  res.json({ current: records.find((record) => record.id === req.session.loginSessionId) || null, records });
});

app.get("/api/dashboard", requireAdmin, async (req, res) => {
  const teacherCount = (await db.prepare(
    "SELECT COUNT(*) AS count FROM users WHERE role = 'teacher' AND school_code = ? AND is_active = 1"
  ).get(schoolCode))?.count ?? 0;
  const today = getSchoolDate();
  const presentCount = (await db.prepare(
    `SELECT COUNT(DISTINCT attendance.user_id) AS count
     FROM attendance
     JOIN users ON users.id = attendance.user_id
     WHERE attendance.attendance_date = ? AND users.role = 'teacher'
       AND users.school_code = ? AND users.is_active = 1`
  ).get(today, schoolCode))?.count ?? 0;

  res.json({
    stats: {
      teacherCount,
      presentCount,
      absentCount: isSunday(today) ? 0 : Math.max(teacherCount - presentCount, 0)
    }
  });
});

app.get("/api/teachers", requireAdmin, async (req, res) => {
  const teachers = await db.prepare(
    `SELECT id, userid AS "username", name AS "fullName", subject,
            class_teacher AS "classTeacher", phone, salary
     FROM users
     WHERE role = 'teacher' AND school_code = ? AND is_active = 1
     ORDER BY userid`
  ).all(schoolCode);

  res.json({ teachers });
});

const feeTypes = new Set(["Tuition", "Admission", "Examination", "Transport", "Other"]);
const expenseCategories = new Set(["Salary", "Transport", "Supplies", "Utilities", "Maintenance", "Other"]);
const paymentMethods = new Set(["Cash", "UPI", "Bank transfer", "Cheque", "Other"]);

app.get("/api/finance/students", requireFinanceAccess, async (req, res) => {
  const students = await db.prepare(
    `SELECT students.id AS id, students.student_id AS "studentId",
            students.name AS "fullName", students.class_number AS "classNumber",
            students.mobile_no AS phone
     FROM students
     WHERE students.school_code = ? AND students.is_active = 1
     ORDER BY students.class_number, students.name`
  ).all(schoolCode);
  res.json({ students });
});

app.get("/api/fee-payments", requireFinanceAccess, async (req, res) => {
  const today = getSchoolDate();
  const month = today.slice(0, 7);
  const [payments, totals] = await Promise.all([
    db.prepare(
      `SELECT fee_payments.id, fee_payments.student_id AS "studentUserId",
              students.student_id AS "studentId", students.name AS "studentName",
              students.class_number AS "classNumber", students.mobile_no AS phone,
              fee_payments.amount, fee_payments.fee_type AS "feeTypes",
              fee_payments.fee_month AS "feeMonth", fee_payments.fee_month_end AS "feeMonthEnd",
              fee_payments.paid_on AS "paidOn",
              fee_payments.payment_method AS "paymentMethod",
              fee_payments.received_by AS "receivedBy",
              'GHSC-FEE-' || LPAD(fee_payments.id::text, 6, '0') AS "receiptNumber"
       FROM fee_payments
       JOIN students ON students.id = fee_payments.student_id

       WHERE fee_payments.school_code = ?
       ORDER BY fee_payments.paid_on DESC, fee_payments.id DESC
       LIMIT 500`
    ).all(schoolCode),
    db.prepare(
      `SELECT COALESCE(SUM(amount), 0) AS "totalCollected",
              COALESCE(SUM(CASE WHEN paid_on = ? THEN amount ELSE 0 END), 0) AS "todayCollected",
              COALESCE(SUM(CASE WHEN LEFT(paid_on, 7) = ? THEN amount ELSE 0 END), 0) AS "monthCollected"
       FROM fee_payments WHERE school_code = ?`
    ).get(today, month, schoolCode)
  ]);
  res.json({ payments, totals });
});

app.post("/api/fee-payments", requireFinanceAccess, async (req, res) => {
  const studentUserId = Number(req.body?.studentUserId);
  const amount = Number(req.body?.amount);
  const selectedFeeTypes = Array.isArray(req.body?.feeTypes)
    ? [...new Set(req.body.feeTypes.filter((value) => typeof value === "string"))]
    : [];
  const feeMonth = typeof req.body?.feeMonth === "string" ? req.body.feeMonth.trim() : "";
  let feeMonthEnd = typeof req.body?.feeMonthEnd === "string" ? req.body.feeMonthEnd.trim() : "";
  const paidOn = typeof req.body?.paidOn === "string" ? req.body.paidOn.trim() : "";
  const paymentMethod = typeof req.body?.paymentMethod === "string" ? req.body.paymentMethod : "";

  if (!Number.isSafeInteger(studentUserId) || studentUserId < 1) {
    return res.status(400).json({ error: "Select a student." });
  }
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
    return res.status(400).json({ error: "Enter a valid fee amount." });
  }
  if (!selectedFeeTypes.length || selectedFeeTypes.some((feeType) => !feeTypes.has(feeType)) || !paymentMethods.has(paymentMethod)) {
    return res.status(400).json({ error: "Choose one or more valid fee types and a payment method." });
  }
  const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
  if (Boolean(feeMonth) !== Boolean(feeMonthEnd) && feeMonth) feeMonthEnd = feeMonth;
  if ((feeMonth && !monthPattern.test(feeMonth)) || (feeMonthEnd && !monthPattern.test(feeMonthEnd)) ||
      (!feeMonth && feeMonthEnd) || (feeMonth && feeMonthEnd < feeMonth)) {
    return res.status(400).json({ error: "Choose a valid fee month range." });
  }
  if (!isValidDate(paidOn)) {
    return res.status(400).json({ error: "Choose a valid payment date." });
  }
  const student = await db.prepare(
    `SELECT students.student_id AS "studentId", students.name AS "studentName",
            students.class_number AS "classNumber", students.mobile_no AS phone
     FROM students
     WHERE students.id = ? AND students.school_code = ?
       AND students.is_active = 1`
  ).get(studentUserId, schoolCode);
  if (!student) return res.status(404).json({ error: "Student record was not found." });

  const result = await db.prepare(
    `INSERT INTO fee_payments
     (student_id, amount, fee_type, fee_month, fee_month_end, paid_on,
      payment_method, received_by, school_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    studentUserId, Number(amount.toFixed(2)), selectedFeeTypes.join(", "), feeMonth,
    feeMonthEnd, paidOn, paymentMethod, req.session.user.id, schoolCode
  );
  const id = Number(result.lastInsertRowid);
  syncRowInBackground(db, "FeePayments", [
    id,
    student.studentId || studentUserId,
    selectedFeeTypes.join(", "),
    feeMonthEnd ? `${feeMonth} to ${feeMonthEnd}` : feeMonth,
    Number(amount.toFixed(2)),
    paymentMethod,
    paidOn,
    ""
  ]);
  res.status(201).json({
    message: "Fee payment recorded.",
    payment: {
      id,
      studentUserId,
      ...student,
      amount: Number(amount.toFixed(2)),
      feeTypes: selectedFeeTypes.join(", "),
      feeMonth,
      feeMonthEnd,
      paidOn,
      paymentMethod,
      receiptNumber: `GHSC-FEE-${String(id).padStart(6, "0")}`
    }
  });
});

app.get("/api/daily-expenses", requireFinanceAccess, async (req, res) => {
  const today = getSchoolDate();
  const month = today.slice(0, 7);
  const monthStart = `${month}-01`;
  const nextMonth = new Date(`${monthStart}T00:00:00Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1, 0);
  const monthEnd = nextMonth.toISOString().slice(0, 10);
  const fromDate = typeof req.query.from === "string" ? req.query.from : "";
  const toDate = typeof req.query.to === "string" ? req.query.to : "";
  if ((fromDate && !isValidDate(fromDate)) || (toDate && !isValidDate(toDate)) ||
      (fromDate && toDate && fromDate > toDate)) {
    return res.status(400).json({ error: "Choose a valid expense date range." });
  }
  let historyQuery =
    `SELECT daily_expenses.id, daily_expenses.expense_date AS "expenseDate",
            daily_expenses.expense_date_end AS "expenseDateEnd",
            daily_expenses.category, daily_expenses.description, daily_expenses.amount,
            daily_expenses.payment_method AS "paymentMethod",
            users.name AS "recordedBy"
     FROM daily_expenses
     JOIN users ON users.id = daily_expenses.created_by
     WHERE daily_expenses.school_code = ?`;
  const historyParams = [schoolCode];
  if (fromDate) {
    historyQuery += " AND COALESCE(NULLIF(daily_expenses.expense_date_end, ''), daily_expenses.expense_date) >= ?";
    historyParams.push(fromDate);
  }
  if (toDate) {
    historyQuery += " AND daily_expenses.expense_date <= ?";
    historyParams.push(toDate);
  }
  historyQuery += " ORDER BY daily_expenses.expense_date DESC, daily_expenses.id DESC LIMIT 500";
  const effectiveEnd = "COALESCE(NULLIF(expense_date_end, ''), expense_date)::date";
  const [expenses, totals] = await Promise.all([
    db.prepare(historyQuery).all(...historyParams),
    db.prepare(
      `SELECT COALESCE(SUM(CASE
                WHEN expense_date::date <= ?::date AND ${effectiveEnd} >= ?::date
                THEN amount / (${effectiveEnd} - expense_date::date + 1) ELSE 0 END), 0) AS "todayTotal",
              COALESCE(SUM(CASE
                WHEN expense_date::date <= ?::date AND ${effectiveEnd} >= ?::date
                THEN amount * (LEAST(${effectiveEnd}, ?::date) - GREATEST(expense_date::date, ?::date) + 1)
                     / (${effectiveEnd} - expense_date::date + 1)
                ELSE 0 END), 0) AS "monthTotal"
       FROM daily_expenses WHERE school_code = ?`
    ).get(today, today, monthEnd, monthStart, monthEnd, monthStart, schoolCode)
  ]);
  res.json({ expenses, totals });
});

app.post("/api/daily-expenses", requireFinanceAccess, async (req, res) => {
  const expenseDate = typeof req.body?.expenseDate === "string" ? req.body.expenseDate.trim() : "";
  let expenseDateEnd = typeof req.body?.expenseDateEnd === "string" ? req.body.expenseDateEnd.trim() : "";
  const category = typeof req.body?.category === "string" ? req.body.category : "";
  const description = typeof req.body?.description === "string" ? req.body.description.trim() : "";
  const amount = Number(req.body?.amount);
  const paymentMethod = typeof req.body?.paymentMethod === "string" ? req.body.paymentMethod : "";
  if (!isValidDate(expenseDate)) return res.status(400).json({ error: "Choose a valid expense date." });
  if (!expenseDateEnd) expenseDateEnd = expenseDate;
  if (!isValidDate(expenseDateEnd) || expenseDateEnd < expenseDate) {
    return res.status(400).json({ error: "Choose a valid date range; through date must be on or after the start date." });
  }
  if (!expenseCategories.has(category) || !paymentMethods.has(paymentMethod)) {
    return res.status(400).json({ error: "Choose a valid expense category and payment method." });
  }
  if (!description || description.length > 160) {
    return res.status(400).json({ error: "Enter an expense description (160 characters or fewer)." });
  }
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
    return res.status(400).json({ error: "Enter a valid expense amount." });
  }
  const result = await db.prepare(
    `INSERT INTO daily_expenses
     (expense_date, expense_date_end, category, description, amount, payment_method, created_by, school_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    expenseDate, expenseDateEnd, category, description, Number(amount.toFixed(2)), paymentMethod,
    req.session.user.id, schoolCode
  );
  const expenseId = Number(result.lastInsertRowid);
  syncRowInBackground(db, "DailyExpenses", [
    expenseId,
    expenseDateEnd ? `${expenseDate} to ${expenseDateEnd}` : expenseDate,
    category,
    description,
    Number(amount.toFixed(2)),
    paymentMethod,
    ""
  ]);
  res.status(201).json({ message: "Daily expense recorded.", id: expenseId });
});

function validateTeacherPayload(body) {
  const { fullName, username, subject, classTeacher, phone, salary } = body || {};
  const normalizedName = typeof fullName === "string" ? fullName.trim() : "";
  const normalizedId = typeof username === "string" ? username.trim() : "";
  const normalizedSubject = typeof subject === "string" ? subject.trim() : "";
  const normalizedClass = typeof classTeacher === "string" ? classTeacher.trim() : "";
  const normalizedPhone = String(phone || "").trim();
  const normalizedSalary = Number(salary);

  if (!normalizedName || normalizedName.length > 100) {
    return { error: "Enter a teacher name (100 characters or fewer)." };
  }
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(normalizedId)) {
    return { error: "School ID can use letters, numbers, - or _." };
  }
  if (!normalizedSubject || normalizedSubject.length > 100 || !normalizedClass || normalizedClass.length > 20) {
    return { error: "Enter the subject and class teacher details." };
  }
  if (!/^[6-9]\d{9}$/.test(normalizedPhone)) {
    return { error: "Enter a valid 10-digit phone number." };
  }
  if (!Number.isSafeInteger(normalizedSalary) || normalizedSalary < 0) {
    return { error: "Enter a valid non-negative salary." };
  }
  return {
    data: {
      normalizedName,
      normalizedId,
      normalizedSubject,
      normalizedClass,
      normalizedPhone,
      normalizedSalary
    }
  };
}

app.post("/api/teachers", requireAdmin, async (req, res) => {
  const body = { ...(req.body || {}) };
  if (typeof body.username !== "string" || !body.username.trim()) {
    const existingIds = await db.prepare(
      "SELECT userid FROM users WHERE role = 'teacher' AND school_code = ?"
    ).all(schoolCode);
    const highestId = existingIds.reduce((highest, teacher) => {
      const match = /^T(\d+)$/i.exec(String(teacher.userid));
      return match ? Math.max(highest, Number(match[1])) : highest;
    }, 0);
    body.username = `T${String(highestId + 1).padStart(3, "0")}`;
  }
  const parsed = validateTeacherPayload(body);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }
  const {
    normalizedName,
    normalizedId,
    normalizedSubject,
    normalizedClass,
    normalizedPhone,
    normalizedSalary
  } = parsed.data;

  const phoneInUse = await db.prepare(
    `SELECT id FROM users
     WHERE phone = ? AND role = 'teacher' AND school_code = ? AND is_active = 1`
  ).get(normalizedPhone, schoolCode);
  if (phoneInUse) {
    return res.status(409).json({ error: "This phone number is already used by another teacher." });
  }

  const existingTeacher = await db.prepare(
    "SELECT id FROM users WHERE userid = ? AND school_code = ? AND is_active = 1"
  ).get(normalizedId, schoolCode);
  if (existingTeacher) {
    return res.status(409).json({ error: "This School ID is already in use." });
  }

  const requestedPassword = typeof req.body?.password === "string" ? req.body.password : "";
  if (requestedPassword && (requestedPassword.length < 6 || requestedPassword.length > 64)) {
    return res.status(400).json({ error: "Password must be between 6 and 64 characters." });
  }
  const initialPassword = requestedPassword || crypto.randomBytes(9).toString("base64url");
  const passwordHash = bcrypt.hashSync(initialPassword, 10);
  await db.prepare(
    `INSERT INTO users
     (userid, password_hash, name, role, school_code, subject, class_teacher, phone, salary)
     VALUES (?, ?, ?, 'teacher', ?, ?, ?, ?, ?)`
  ).run(
    normalizedId,
    passwordHash,
    normalizedName,
    schoolCode,
    normalizedSubject,
    normalizedClass,
    normalizedPhone,
    normalizedSalary
  );

  res.status(201).json({
    message: "Teacher added.",
    teacher: {
      username: normalizedId,
      fullName: normalizedName,
      subject: normalizedSubject,
      classTeacher: normalizedClass,
      phone: normalizedPhone,
      salary: normalizedSalary,
      password: initialPassword
    }
  });
});

app.put("/api/teachers/:id", requireAdmin, async (req, res) => {
  const teacherId = Number(req.params.id);
  if (!Number.isSafeInteger(teacherId) || teacherId < 1) {
    return res.status(400).json({ error: "Choose a valid teacher." });
  }

  const existing = await db.prepare(
    `SELECT id FROM users
     WHERE id = ? AND role = 'teacher' AND school_code = ? AND is_active = 1`
  ).get(teacherId, schoolCode);
  if (!existing) {
    return res.status(404).json({ error: "Teacher was not found." });
  }

  const parsed = validateTeacherPayload(req.body);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }
  const {
    normalizedName,
    normalizedId,
    normalizedSubject,
    normalizedClass,
    normalizedPhone,
    normalizedSalary
  } = parsed.data;

  const phoneInUse = await db.prepare(
    `SELECT id FROM users
     WHERE phone = ? AND role = 'teacher' AND school_code = ? AND is_active = 1 AND id <> ?`
  ).get(normalizedPhone, schoolCode, teacherId);
  if (phoneInUse) {
    return res.status(409).json({ error: "This phone number is already used by another teacher." });
  }

  const duplicateId = await db.prepare(
    "SELECT id FROM users WHERE userid = ? AND school_code = ? AND id <> ?"
  ).get(normalizedId, schoolCode, teacherId);
  if (duplicateId) {
    return res.status(409).json({ error: "This School ID is already in use." });
  }

  const passwordHash = bcrypt.hashSync(normalizedPhone, 10);
  await db.prepare(
    `UPDATE users
     SET userid = ?, password_hash = ?, name = ?,
         subject = ?, class_teacher = ?, phone = ?, salary = ?
     WHERE id = ? AND role = 'teacher' AND school_code = ?`
  ).run(
    normalizedId,
    passwordHash,
    normalizedName,
    normalizedSubject,
    normalizedClass,
    normalizedPhone,
    normalizedSalary,
    teacherId,
    schoolCode
  );

  res.json({ message: "Teacher updated." });
});

app.delete("/api/teachers/:id", requireAdmin, async (req, res) => {
  const teacherId = Number(req.params.id);
  if (!Number.isSafeInteger(teacherId) || teacherId < 1) {
    return res.status(400).json({ error: "Choose a valid teacher." });
  }

  const teacher = await db.prepare(
    `SELECT id FROM users
     WHERE id = ? AND role = 'teacher' AND school_code = ? AND is_active = 1`
  ).get(teacherId, schoolCode);
  if (!teacher) {
    return res.status(404).json({ error: "Teacher was not found." });
  }

  await db.prepare("UPDATE users SET is_active = 0 WHERE id = ?").run(teacherId);
  res.json({ message: "Teacher removed from the active list." });
});

app.get("/api/drivers", requireAdmin, async (req, res) => {
  const drivers = await db.prepare(
    `SELECT users.id, users.userid AS "driverId", users.name AS "fullName",
            users.phone, driver_locations.latitude, driver_locations.longitude,
            driver_locations.accuracy_meters AS "accuracyMeters",
            driver_locations.route_note AS "routeNote",
            driver_locations.route_status AS "routeStatus",
            driver_locations.deviation_meters AS "deviationMeters",
            driver_locations.is_sharing AS "isSharing",
            driver_locations.updated_at AS "locationUpdatedAt",
            driver_routes.route_name AS "assignedRouteName",
            driver_routes.waypoints_json AS "assignedWaypointsJson",
            driver_routes.tolerance_meters AS "toleranceMeters",
            COALESCE(warn.total_warnings, 0) AS "warningCount",
            COALESCE(warn.unacknowledged_warnings, 0) AS "unacknowledgedWarnings"
     FROM users
     LEFT JOIN driver_locations
       ON driver_locations.user_id = users.id
       AND driver_locations.school_code = users.school_code
     LEFT JOIN driver_routes
       ON driver_routes.user_id = users.id
       AND driver_routes.school_code = users.school_code
     LEFT JOIN (
       SELECT user_id,
              COUNT(*) AS total_warnings,
              SUM(CASE WHEN acknowledged = 0 THEN 1 ELSE 0 END) AS unacknowledged_warnings
       FROM driver_route_warnings
       WHERE school_code = ?
       GROUP BY user_id
     ) AS warn ON warn.user_id = users.id
     WHERE users.role = 'driver' AND users.school_code = ? AND users.is_active = 1
     ORDER BY users.name`
  ).all(schoolCode, schoolCode);
  res.json({
    drivers: drivers.map((driver) => {
      let assignedWaypoints = [];
      if (driver.assignedWaypointsJson) {
        try {
          assignedWaypoints = JSON.parse(driver.assignedWaypointsJson);
        } catch {
          assignedWaypoints = [];
        }
      }
      const { assignedWaypointsJson, ...rest } = driver;
      return { ...rest, assignedWaypoints };
    })
  });
});

app.get("/api/drivers/:id/warnings", requireAdmin, async (req, res) => {
  const driverId = Number(req.params.id);
  if (!Number.isSafeInteger(driverId) || driverId < 1) {
    return res.status(400).json({ error: "Choose a valid driver." });
  }
  const warnings = await db.prepare(
    `SELECT id, route_name AS "routeName", latitude, longitude,
            deviation_meters AS "deviationMeters", tolerance_meters AS "toleranceMeters",
            message, acknowledged, created_at AS "createdAt"
     FROM driver_route_warnings
     WHERE user_id = ? AND school_code = ?
     ORDER BY created_at DESC, id DESC
     LIMIT 100`
  ).all(driverId, schoolCode);
  res.json({ warnings });
});

app.post("/api/drivers/:id/warnings/acknowledge", requireAdmin, async (req, res) => {
  const driverId = Number(req.params.id);
  if (!Number.isSafeInteger(driverId) || driverId < 1) {
    return res.status(400).json({ error: "Choose a valid driver." });
  }
  await db.prepare(
    `UPDATE driver_route_warnings SET acknowledged = 1
     WHERE user_id = ? AND school_code = ? AND acknowledged = 0`
  ).run(driverId, schoolCode);
  res.json({ message: "Warnings marked as acknowledged." });
});

function validateDriverPayload(body) {
  const { driverId, fullName, mobile } = body || {};
  const normalizedDriverId = typeof driverId === "string" ? driverId.trim() : "";
  const normalizedName = typeof fullName === "string" ? fullName.trim() : "";
  const normalizedMobile = typeof mobile === "string" ? mobile.trim() : "";
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(normalizedDriverId)) {
    return { error: "Driver ID can use letters, numbers, - or _." };
  }
  if (!normalizedName || normalizedName.length > 100) {
    return { error: "Enter the driver's name (100 characters or fewer)." };
  }
  if (!/^[6-9]\d{9}$/.test(normalizedMobile)) {
    return { error: "Enter a valid 10-digit mobile number." };
  }
  return {
    data: { normalizedDriverId, normalizedName, normalizedMobile }
  };
}

app.post("/api/drivers", requireAdmin, async (req, res) => {
  const body = { ...(req.body || {}) };
  if (typeof body.driverId !== "string" || !body.driverId.trim()) {
    const existingIds = await db.prepare(
      "SELECT userid FROM users WHERE role = 'driver' AND school_code = ?"
    ).all(schoolCode);
    const highestId = existingIds.reduce((highest, driver) => {
      const match = /^GDI(\d+)$/i.exec(String(driver.userid));
      return match ? Math.max(highest, Number(match[1])) : highest;
    }, 0);
    body.driverId = `GDI${String(highestId + 1).padStart(4, "0")}`;
  }
  const parsed = validateDriverPayload(body);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }
  const { normalizedDriverId, normalizedName, normalizedMobile } = parsed.data;
  const existingDriver = await db.prepare(
    "SELECT id, is_active FROM users WHERE phone = ? AND role = 'driver' AND school_code = ?"
  ).get(normalizedMobile, schoolCode);
  if (existingDriver?.is_active) {
    return res.status(409).json({ error: "A driver account already uses this mobile number." });
  }

  const usernameOwner = await db.prepare(
    "SELECT id FROM users WHERE userid = ? AND school_code = ?"
  ).get(normalizedDriverId, schoolCode);
  if (usernameOwner && usernameOwner.id !== existingDriver?.id) {
    return res.status(409).json({ error: "Could not create a unique driver account for this mobile number." });
  }
  const requestedPassword = typeof req.body?.password === "string" ? req.body.password : "";
  if (requestedPassword && (requestedPassword.length < 6 || requestedPassword.length > 64)) {
    return res.status(400).json({ error: "Password must be between 6 and 64 characters." });
  }
  const initialPassword = requestedPassword || crypto.randomBytes(9).toString("base64url");
  const passwordHash = bcrypt.hashSync(initialPassword, 10);
  if (existingDriver) {
    await db.prepare(
      `UPDATE users
       SET userid = ?, name = ?, password_hash = ?, is_active = 1
       WHERE id = ?`
    ).run(normalizedDriverId, normalizedName, passwordHash, existingDriver.id);
  } else {
    await db.prepare(
      `INSERT INTO users (userid, password_hash, name, role, school_code, phone)
       VALUES (?, ?, ?, 'driver', ?, ?)`
    ).run(normalizedDriverId, passwordHash, normalizedName, schoolCode, normalizedMobile);
  }
  res.status(201).json({ message: "Driver account added.", driver: { driverId: normalizedDriverId, password: initialPassword } });
});

app.put("/api/drivers/:id", requireAdmin, async (req, res) => {
  const driverId = Number(req.params.id);
  if (!Number.isSafeInteger(driverId) || driverId < 1) {
    return res.status(400).json({ error: "Choose a valid driver." });
  }
  const existing = await db.prepare(
    `SELECT id FROM users
     WHERE id = ? AND role = 'driver' AND school_code = ? AND is_active = 1`
  ).get(driverId, schoolCode);
  if (!existing) {
    return res.status(404).json({ error: "Active driver was not found." });
  }

  const parsed = validateDriverPayload(req.body);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }
  const { normalizedDriverId, normalizedName, normalizedMobile } = parsed.data;

  const phoneInUse = await db.prepare(
    `SELECT id FROM users
     WHERE phone = ? AND role = 'driver' AND school_code = ? AND is_active = 1 AND id <> ?`
  ).get(normalizedMobile, schoolCode, driverId);
  if (phoneInUse) {
    return res.status(409).json({ error: "A driver account already uses this mobile number." });
  }

  const duplicateId = await db.prepare(
    "SELECT id FROM users WHERE userid = ? AND school_code = ? AND id <> ?"
  ).get(normalizedDriverId, schoolCode, driverId);
  if (duplicateId) {
    return res.status(409).json({ error: "This Driver ID is already in use." });
  }

  await db.prepare(
    `UPDATE users
     SET userid = ?, name = ?, phone = ?
     WHERE id = ? AND role = 'driver' AND school_code = ?`
  ).run(normalizedDriverId, normalizedName, normalizedMobile, driverId, schoolCode);

  res.json({ message: "Driver account updated." });
});

app.delete("/api/drivers/:id", requireAdmin, async (req, res) => {
  const driverId = Number(req.params.id);
  if (!Number.isSafeInteger(driverId) || driverId < 1) {
    return res.status(400).json({ error: "Choose a valid driver." });
  }
  const result = await db.prepare(
    `UPDATE users SET is_active = 0
     WHERE id = ? AND role = 'driver' AND school_code = ? AND is_active = 1`
  ).run(driverId, schoolCode);
  if (!result.changes) {
    return res.status(404).json({ error: "Active driver was not found." });
  }
  await db.prepare(
    `UPDATE driver_locations SET is_sharing = 0, updated_at = ?
     WHERE user_id = ? AND school_code = ?`
  ).run(new Date().toISOString(), driverId, schoolCode);
  await db.prepare(
    `UPDATE login_sessions SET logged_out_at = ?
     WHERE user_id = ? AND logged_out_at IS NULL`
  ).run(new Date().toISOString(), driverId);
  res.json({ message: "Driver account deactivated." });
});

async function getNextStudentRollNumber(classNumber) {
  const usedRollNumbers = new Set((await db.prepare(
    `SELECT roll_number FROM students
     WHERE class_number = ? AND school_code = ?`
  ).all(classNumber, schoolCode))
    .map((row) => Number(row.roll_number))
    .filter((rollNumber) => Number.isSafeInteger(rollNumber) && rollNumber > 0));
  let rollNumber = 1;
  while (usedRollNumbers.has(rollNumber)) rollNumber += 1;

  return String(rollNumber);
}

async function createStudentAccount({
  rollNumber,
  firstName,
  mobile,
  classNumber,
  area = "",
  admissionFee = 0,
  transportFee = 0,
  tuitionFee = 0,
  examFee = 0,
  password,
  schoolCode: studentSchoolCode = schoolCode
}) {
  const initialPassword = password || generateTemporaryStudentPassword();
  const passwordHash = bcrypt.hashSync(initialPassword, 10);
  const encryptedPassword = encryptStudentPassword(initialPassword);
  while (true) {
    let idNumber;
    try {
      ({ idNumber } = await db.prepare(
        "SELECT nextval('student_id_number_seq') AS \"idNumber\""
      ).get());
    } catch (error) {
      if (error.code === "2200H") {
        throw new Error("All five-digit GSI student IDs have been used.");
      }
      throw error;
    }

    const studentId = `GSI${String(idNumber).padStart(5, "0")}`;
    const student = await db.prepare(
      `INSERT INTO students
       (student_id, name, roll_number, class_number, mobile_no, area, admission_fee, transport_fee,
        tuition_fee, exam_fee, password_hash, password_encrypted, school_code)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (student_id) DO NOTHING
       RETURNING id`
    ).run(
      studentId,
      firstName,
      rollNumber,
      classNumber,
      mobile,
      area,
      admissionFee,
      transportFee,
      tuitionFee,
      examFee,
      passwordHash,
      encryptedPassword,
      studentSchoolCode
    );
    if (student.changes) {
      syncRowInBackground(db, "Students", [
        studentId,
        firstName,
        classLabel(classNumber),
        rollNumber,
        mobile,
        area,
        studentSchoolCode,
        admissionFee,
        transportFee,
        tuitionFee,
        examFee
      ]);
      return { id: student.lastInsertRowid, studentId, password: initialPassword };
    }
  }
}

app.get("/api/management/students", requireAdmin, async (req, res) => {
  const students = await db.prepare(
    `SELECT id, student_id AS "studentId", name, class_number AS "classNumber",
            roll_number AS "rollNumber", mobile_no AS mobile, area,
            admission_fee AS "admissionFee", transport_fee AS "transportFee",
            tuition_fee AS "tuitionFee", exam_fee AS "examFee", is_active AS "isActive",
            (password_encrypted <> '') AS "passwordAvailable"
     FROM students
     WHERE school_code = ?
     ORDER BY class_number, roll_number, name`
  ).all(schoolCode);
  res.json({ students });
});

app.post("/api/management/students", requireAdmin, async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const classNumber = Number(req.body?.classNumber);
  const mobile = typeof req.body?.mobile === "string" ? req.body.mobile.trim() : "";
  const area = typeof req.body?.area === "string" ? req.body.area.trim() : "";
  const requestedPassword = typeof req.body?.password === "string" ? req.body.password : "";
  const fees = ["admissionFee", "transportFee", "tuitionFee", "examFee"].map((key) => Number(req.body?.[key]));
  if (requestedPassword && (requestedPassword.length < 6 || requestedPassword.length > 64)) {
    return res.status(400).json({ error: "Password must be between 6 and 64 characters." });
  }
  if (!name || name.length > 100) {
    return res.status(400).json({ error: "Enter the student's name (100 characters or fewer)." });
  }
  if (!Number.isSafeInteger(classNumber) || classNumber < -2 || classNumber > 10) {
    return res.status(400).json({ error: "Choose a class from Nursery to Class 10." });
  }
  if (!/^[6-9]\d{9}$/.test(mobile)) {
    return res.status(400).json({ error: "Enter a valid 10-digit mobile number." });
  }
  if (!area || area.length > 120) {
    return res.status(400).json({ error: "Enter the student's area (120 characters or fewer)." });
  }
  if (fees.some((fee) => !Number.isFinite(fee) || fee < 0 || fee > 10000000)) {
    return res.status(400).json({ error: "Enter valid non-negative fee amounts." });
  }
  try {
    const rollNumber = await getNextStudentRollNumber(classNumber);
    const duplicate = await db.prepare(
      `SELECT id FROM students WHERE school_code = ? AND
       (mobile_no = ? OR (class_number = ? AND roll_number = ?)) LIMIT 1`
    ).get(schoolCode, mobile, classNumber, rollNumber);
    if (duplicate) {
      return res.status(409).json({ error: "That mobile number or class roll number is already in use." });
    }
    const [admissionFee, transportFee, tuitionFee, examFee] = fees;
    const student = await createStudentAccount({
      rollNumber, firstName: name, mobile, classNumber, area,
      admissionFee, transportFee, tuitionFee, examFee,
      password: requestedPassword || undefined
    });
    res.status(201).json({
      message: "Admission saved.",
      studentId: student.studentId,
      temporaryPassword: student.password,
      student: { ...student, name, classNumber, rollNumber, mobile, area }
    });
  } catch (error) {
    if (error.code === "23505" || error.code?.startsWith("SQLITE_CONSTRAINT")) {
      return res.status(409).json({ error: "That mobile number or class roll number is already in use." });
    }
    throw error;
  }
});

app.get("/api/management/students/:id/password", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ error: "Choose a valid student." });
  }
  const student = await db.prepare(
    `SELECT id, password_encrypted AS "passwordEncrypted"
     FROM students WHERE id = ? AND school_code = ?`
  ).get(id, schoolCode);
  await respondWithStudentPassword(res, student, "admin", req.session.user.id);
});

app.put("/api/management/students/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const classNumber = Number(req.body?.classNumber);
  const rollNumber = typeof req.body?.rollNumber === "string" ? req.body.rollNumber.trim() : "";
  const mobile = typeof req.body?.mobile === "string" ? req.body.mobile.trim() : "";
  const area = typeof req.body?.area === "string" ? req.body.area.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!Number.isSafeInteger(id) || id < 1 || !name || name.length > 100 ||
      !Number.isSafeInteger(classNumber) || classNumber < -2 || classNumber > 10 ||
      !rollNumber || rollNumber.length > 20 || !/^[6-9]\d{9}$/.test(mobile) ||
      area.length > 120 ||
      (password && (password.length < 6 || password.length > 128))) {
    return res.status(400).json({ error: "Enter valid student details. A new password must be at least 6 characters." });
  }
  try {
    const newPasswordHash = password ? bcrypt.hashSync(password, 10) : "";
    const newEncryptedPassword = password ? encryptStudentPassword(password) : "";
    const result = await db.prepare(
      `UPDATE students SET name = ?, class_number = ?, roll_number = ?, mobile_no = ?, area = ?,
         password_hash = CASE WHEN ? = '' THEN password_hash ELSE ? END,
         password_encrypted = CASE WHEN ? = '' THEN password_encrypted ELSE ? END
       WHERE id = ? AND school_code = ?`
    ).run(name, classNumber, rollNumber, mobile, area, password, newPasswordHash,
      password, newEncryptedPassword, id, schoolCode);
    if (!result.changes) return res.status(404).json({ error: "Student was not found." });
  } catch (error) {
    if (error.code === "23505" || error.code?.startsWith("SQLITE_CONSTRAINT")) {
      return res.status(409).json({ error: "That mobile number or class roll number is already in use." });
    }
    throw error;
  }
  res.json({ message: "Student details updated." });
});

app.get("/api/mentors", requireAdmin, async (req, res) => {
  const mentors = await db.prepare(
    `SELECT teacher_mentors.id, teacher_mentors.class_number AS "classNumber",
            users.userid AS "teacherId", users.name AS "teacherName",
            COUNT(students.id) AS "studentCount"
     FROM teacher_mentors
     JOIN users ON users.id = teacher_mentors.teacher_user_id
     LEFT JOIN students
       ON students.class_number = teacher_mentors.class_number
       AND students.school_code = teacher_mentors.school_code
     WHERE teacher_mentors.school_code = ? AND users.is_active = 1
     GROUP BY teacher_mentors.id, teacher_mentors.class_number,
              users.userid, users.name
     ORDER BY teacher_mentors.class_number`
  ).all(schoolCode);

  res.json({ mentors });
});

app.get("/api/mentors/:classNumber/students", requireAdmin, async (req, res) => {
  const classNumber = Number(req.params.classNumber);
  if (!Number.isSafeInteger(classNumber) || classNumber < -2 || classNumber > 10) {
    return res.status(400).json({ error: "Choose a class from Nursery to Class 10." });
  }
  const mentor = await db.prepare(
    `SELECT users.userid AS "teacherId", users.name AS "teacherName"
     FROM teacher_mentors
     JOIN users ON users.id = teacher_mentors.teacher_user_id
     WHERE teacher_mentors.class_number = ? AND teacher_mentors.school_code = ?
       AND users.is_active = 1`
  ).get(classNumber, schoolCode);
  if (!mentor) {
    return res.status(404).json({ error: "Assign an active teacher to this class first." });
  }
  const students = await db.prepare(
    `SELECT students.id, students.name AS "firstName", students.student_id AS "studentId",
            students.roll_number AS "rollNumber", students.mobile_no AS mobile,
            students.area,
            (students.password_encrypted <> '') AS "passwordAvailable"
     FROM students
     WHERE students.class_number = ? AND students.school_code = ?
       AND students.is_active = 1
     ORDER BY students.roll_number`
  ).all(classNumber, schoolCode);
  res.json({
    classNumber,
    mentor,
    students,
    rollNumber: await getNextStudentRollNumber(classNumber)
  });
});

app.get("/api/mentors/:classNumber/students/:studentId/password", requireAdmin, async (req, res) => {
  const classNumber = Number(req.params.classNumber);
  const studentId = Number(req.params.studentId);
  if (req.session.user.schoolCode !== schoolCode) {
    return res.status(403).json({ error: "You cannot view student passwords for this school." });
  }
  if (!Number.isSafeInteger(classNumber) || classNumber < -2 || classNumber > 10 ||
      !Number.isSafeInteger(studentId) || studentId < 1) {
    return res.status(400).json({ error: "Choose a valid class and student." });
  }
  const student = await db.prepare(
    `SELECT id, password_encrypted AS "passwordEncrypted"
     FROM students
     WHERE id = ? AND class_number = ? AND school_code = ? AND is_active = 1`
  ).get(studentId, classNumber, schoolCode);
  await respondWithStudentPassword(res, student, "admin", req.session.user.id);
});

app.post("/api/mentors", requireAdmin, async (req, res) => {
  const { teacherId, classNumber } = req.body || {};
  const normalizedTeacherId = typeof teacherId === "string" ? teacherId.trim() : "";
  const normalizedClassNumber = Number(classNumber);

  if (!/^[A-Za-z0-9_-]{1,30}$/.test(normalizedTeacherId)) {
    return res.status(400).json({ error: "Select a valid Teacher ID." });
  }
  if (!Number.isSafeInteger(normalizedClassNumber) || normalizedClassNumber < -2 || normalizedClassNumber > 10) {
    return res.status(400).json({ error: "Select a class from Nursery to Class 10." });
  }
  if (!(await isTeacherMentorOfClass(req.session.user.id, normalizedClassNumber))) {
    return res.status(403).json({ error: "You can only add students to classes where you are the assigned mentor." });
  }

  const teacher = await db.prepare(
    `SELECT id FROM users
     WHERE userid = ? AND role = 'teacher' AND school_code = ? AND is_active = 1`
  ).get(normalizedTeacherId, schoolCode);
  if (!teacher) {
    return res.status(404).json({ error: "Active teacher was not found." });
  }

  const existingAssignment = await db.prepare(
    "SELECT id FROM teacher_mentors WHERE school_code = ? AND class_number = ?"
  ).get(schoolCode, normalizedClassNumber);
  await db.prepare(
    `INSERT INTO teacher_mentors (teacher_user_id, class_number, school_code)
     VALUES (?, ?, ?)
     ON CONFLICT (school_code, class_number) DO UPDATE SET
       teacher_user_id = excluded.teacher_user_id,
       created_at = CURRENT_TIMESTAMP`
  ).run(teacher.id, normalizedClassNumber, schoolCode);

  res.status(existingAssignment ? 200 : 201).json({
    message: existingAssignment
      ? `${classLabel(normalizedClassNumber)} mentor assignment updated.`
      : `Teacher assigned as ${classLabel(normalizedClassNumber)} mentor.`
  });
});

app.post("/api/mentors/:classNumber/students", requireAdmin, async (req, res) => {
  const classNumber = Number(req.params.classNumber);
  const rawName = typeof req.body?.name === "string" ? req.body.name : req.body?.firstName;
  const firstName = typeof rawName === "string" ? rawName.trim() : "";
  const mobile = typeof req.body?.mobile === "string" ? req.body.mobile.trim() : "";
  const area = typeof req.body?.area === "string" ? req.body.area.trim() : "";
  const requestedRoll = typeof req.body?.rollNumber === "string" ? req.body.rollNumber.trim() : "";
  const requestedPassword = typeof req.body?.password === "string" ? req.body.password : "";
  if (requestedPassword && (requestedPassword.length < 6 || requestedPassword.length > 64)) {
    return res.status(400).json({ error: "Password must be between 6 and 64 characters." });
  }
  if (!Number.isSafeInteger(classNumber) || classNumber < -2 || classNumber > 10) {
    return res.status(400).json({ error: "Choose a class from Nursery to Class 10." });
  }
  if (!firstName || firstName.length > 100) {
    return res.status(400).json({ error: "Enter the student's name (100 characters or fewer)." });
  }
  if (!/^[6-9]\d{9}$/.test(mobile)) {
    return res.status(400).json({ error: "Enter the student's valid 10-digit mobile number." });
  }
  if (area.length > 120) {
    return res.status(400).json({ error: "Area must be 120 characters or fewer." });
  }
  if (requestedRoll && !/^[A-Za-z0-9_-]{1,20}$/.test(requestedRoll)) {
    return res.status(400).json({ error: "Roll number can use letters, numbers, - or _." });
  }
  const mentor = await db.prepare(
    `SELECT id FROM teacher_mentors
     WHERE class_number = ? AND school_code = ?`
  ).get(classNumber, schoolCode);
  if (!mentor) {
    return res.status(404).json({ error: "Assign a teacher to this class first." });
  }
  const duplicateMobile = await db.prepare(
    `SELECT id FROM students
     WHERE mobile_no = ? AND school_code = ? AND is_active = 1`
  ).get(mobile, schoolCode);
  if (duplicateMobile) {
    return res.status(409).json({ error: "This mobile number is already used by another student account." });
  }

  let student;
  try {
    student = await db.transaction(async () => {
      const rollNumber = requestedRoll || await getNextStudentRollNumber(classNumber);
      const created = await createStudentAccount({
        rollNumber,
        firstName,
        mobile,
        classNumber,
        area,
        password: requestedPassword || undefined
      });
      return { ...created, rollNumber, firstName, area };
    })();
  } catch (error) {
    if (error.code === "23505" || error.code?.startsWith("SQLITE_CONSTRAINT")) {
      return res.status(409).json({ error: "Roll number or mobile number is already in use. Try again." });
    }
    throw error;
  }
  res.status(201).json({
    message: `Student added to ${classLabel(classNumber)}.`,
    student,
    studentId: student.studentId,
    temporaryPassword: student.password,
    rollNumber: await getNextStudentRollNumber(classNumber)
  });
});

app.post("/api/mentor/login", async (req, res) => {
  res.status(410).json({ error: "Use the role login page to sign in." });
});

app.get("/api/mentor/me", requireMentor, async (req, res) => {
  const teacher = await db.prepare(
    `SELECT userid AS "teacherId", name AS "fullName", created_at AS "joinedAt", subject,
            class_teacher AS "classTeacher", phone, salary,
            school_code AS "schoolCode"
     FROM users WHERE id = ? AND school_code = ? AND role = 'teacher'`
  ).get(req.session.user.id, schoolCode);
  const mentorClasses = await db.prepare(
    `SELECT class_number AS "classNumber"
     FROM teacher_mentors
     WHERE teacher_user_id = ? AND school_code = ?
     ORDER BY class_number`
  ).all(req.session.user.id, schoolCode);
  res.json({
    teacher: {
      ...teacher,
      mentorClasses: mentorClasses.map((row) => row.classNumber)
    },
    today: getSchoolDate()
  });
});

app.get("/api/mentor/attendance/my", requireMentor, async (req, res) => {
  const result = await getStaffAttendanceHistory(req.session.user.id, req.query.month, req.query.from, req.query.to);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.json(result.data);
});

app.post("/api/mentor/attendance/check-in", requireMentor, async (req, res) => {
  const result = await performStaffCheckIn(req.session.user.id, req.body?.location, "Teacher");
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.status(result.status).json(result.data);
});

app.post("/api/mentor/attendance/check-out", requireMentor, async (req, res) => {
  const result = await performStaffCheckOut(req.session.user.id, req.body?.location, "Teacher");
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.status(result.status).json(result.data);
});

app.get("/api/mentor/leave-requests", requireMentor, async (req, res) => {
  const requests = await db.prepare(
    `SELECT id, from_date AS "fromDate", to_date AS "toDate", reason, status,
            md_status AS "mdStatus", principal_status AS "principalStatus",
            director_status AS "directorStatus",
            created_at AS "createdAt"
     FROM leave_requests
     WHERE user_id = ? AND school_code = ?
     ORDER BY created_at DESC, id DESC`
  ).all(req.session.user.id, schoolCode);
  const summary = {
    approved: requests.filter((request) => request.status === "approved").length,
    pending: requests.filter((request) => request.status.startsWith("pending_")).length,
    rejected: requests.filter((request) => request.status === "rejected").length
  };
  res.json({ requests, summary });
});

app.post("/api/mentor/leave-requests", requireMentor, async (req, res) => {
  const { fromDate, toDate, reason } = req.body || {};
  if (!isValidDate(fromDate) || !isValidDate(toDate) || fromDate > toDate) {
    return res.status(400).json({ error: "Choose valid from and to dates for leave." });
  }
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 1000) {
    return res.status(400).json({ error: "Enter a leave reason (1000 characters or fewer)." });
  }
  const result = await db.prepare(
    `INSERT INTO leave_requests (user_id, school_code, from_date, to_date, reason, status)
     VALUES (?, ?, ?, ?, ?, 'pending_md')`
  ).run(req.session.user.id, schoolCode, fromDate, toDate, reason.trim());
  syncRowInBackground(db, "LeaveRequests", [
    Number(result.lastInsertRowid),
    req.session.user.userid || req.session.user.id,
    fromDate,
    toDate,
    reason.trim(),
    "pending_md"
  ]);
  res.status(201).json({
    message: "Leave request sent to the Managing Director.",
    id: Number(result.lastInsertRowid),
    status: "pending_md"
  });
});

app.put("/api/mentor/leave-requests/:id", requireMentor, async (req, res) => {
  const leaveId = Number(req.params.id);
  if (!Number.isSafeInteger(leaveId) || leaveId < 1) {
    return res.status(400).json({ error: "Choose a valid leave request." });
  }
  const existing = await db.prepare(
    `SELECT id, status, md_status AS "mdStatus", principal_status AS "principalStatus",
            director_status AS "directorStatus"
     FROM leave_requests
     WHERE id = ? AND user_id = ? AND school_code = ?`
  ).get(leaveId, req.session.user.id, schoolCode);
  if (!existing) {
    return res.status(404).json({ error: "Leave request was not found." });
  }
  if (existing.status !== "pending_md" || existing.mdStatus || existing.principalStatus || existing.directorStatus) {
    return res.status(409).json({ error: "Reviewed leave requests cannot be edited." });
  }
  const { fromDate, toDate, reason } = req.body || {};
  if (!isValidDate(fromDate) || !isValidDate(toDate) || fromDate > toDate) {
    return res.status(400).json({ error: "Choose valid from and to dates for leave." });
  }
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 1000) {
    return res.status(400).json({ error: "Enter a leave reason (1000 characters or fewer)." });
  }
  await db.prepare(
    `UPDATE leave_requests
     SET from_date = ?, to_date = ?, reason = ?
     WHERE id = ? AND user_id = ? AND school_code = ?`
  ).run(fromDate, toDate, reason.trim(), leaveId, req.session.user.id, schoolCode);
  res.json({ message: "Leave request updated." });
});

app.delete("/api/mentor/leave-requests/:id", requireMentor, async (req, res) => {
  const leaveId = Number(req.params.id);
  if (!Number.isSafeInteger(leaveId) || leaveId < 1) {
    return res.status(400).json({ error: "Choose a valid leave request." });
  }
  const existing = await db.prepare(
    `SELECT id, status, md_status AS "mdStatus", principal_status AS "principalStatus",
            director_status AS "directorStatus"
     FROM leave_requests
     WHERE id = ? AND user_id = ? AND school_code = ?`
  ).get(leaveId, req.session.user.id, schoolCode);
  if (!existing) {
    return res.status(404).json({ error: "Leave request was not found." });
  }
  if (existing.status !== "pending_md" || existing.mdStatus || existing.principalStatus || existing.directorStatus) {
    return res.status(409).json({ error: "Reviewed leave requests cannot be cancelled." });
  }
  await db.prepare(
    "DELETE FROM leave_requests WHERE id = ? AND user_id = ? AND school_code = ?"
  ).run(leaveId, req.session.user.id, schoolCode);
  res.json({ message: "Leave request cancelled." });
});

app.get("/api/leave-requests", requireAdmin, async (req, res) => {
  const stageByRole = {
    managing_director: { status: "pending_md", label: "Managing Director" },
    principal: { status: "pending_principal", label: "Principal" },
    director: { status: "pending_director", label: "Director" }
  };
  const stage = stageByRole[req.session.user.role];
  if (!stage) {
    return res.json({
      requests: [],
      stage: null,
      canReview: false,
      message: "Leave applications are routed to the Managing Director, Principal, then Director."
    });
  }
  const requests = await db.prepare(
    `SELECT leave_requests.id, leave_requests.from_date AS "fromDate",
            leave_requests.to_date AS "toDate", leave_requests.reason,
            leave_requests.status, leave_requests.md_status AS "mdStatus",
            leave_requests.principal_status AS "principalStatus",
            leave_requests.director_status AS "directorStatus",
            leave_requests.created_at AS "createdAt",
            users.userid AS "teacherId", users.name AS "teacherName"
     FROM leave_requests
     JOIN users ON users.id = leave_requests.user_id
     WHERE leave_requests.school_code = ? AND leave_requests.status = ?
     ORDER BY leave_requests.created_at ASC, leave_requests.id ASC`
  ).all(schoolCode, stage.status);
  res.json({ requests, stage: stage.label, canReview: true });
});

app.put("/api/leave-requests/:id/review", requireAdmin, async (req, res) => {
  const requestId = Number(req.params.id);
  if (!Number.isSafeInteger(requestId) || requestId < 1) {
    return res.status(400).json({ error: "Choose a valid leave application." });
  }
  const stageByRole = {
    managing_director: { status: "pending_md", field: "md_status", label: "Managing Director" },
    principal: { status: "pending_principal", field: "principal_status", label: "Principal" },
    director: { status: "pending_director", field: "director_status", label: "Director" }
  };
  const stage = stageByRole[req.session.user.role];
  if (!stage) {
    return res.status(403).json({ error: "Your role cannot approve leave applications." });
  }
  const decision = req.body?.decision;
  if (!["approve", "reject"].includes(decision)) {
    return res.status(400).json({ error: "Choose approve or reject." });
  }
  const nextStatus = decision === "reject"
    ? "rejected"
    : req.session.user.role === "managing_director"
      ? "pending_principal"
      : req.session.user.role === "principal"
        ? "pending_director"
        : "approved";
  const reviewStatus = decision === "approve" ? "approved" : "rejected";
  const byColumn = req.session.user.role === "managing_director"
    ? "md_by"
    : req.session.user.role === "principal"
      ? "principal_by"
      : "director_by";
  const atColumn = req.session.user.role === "managing_director"
    ? "md_at"
    : req.session.user.role === "principal"
      ? "principal_at"
      : "director_at";
  const updated = await db.prepare(
    `UPDATE leave_requests
     SET status = ?, ${stage.field} = ?, ${byColumn} = ?, ${atColumn} = ?
     WHERE id = ? AND school_code = ? AND status = ?`
  ).run(nextStatus, reviewStatus, req.session.user.id, new Date().toISOString(),
    requestId, schoolCode, stage.status);
  if (!updated.changes) {
    return res.status(409).json({ error: "This application is no longer waiting for your review." });
  }
  res.json({
    message: decision === "reject"
      ? `Leave application rejected by the ${stage.label}.`
      : nextStatus === "approved"
        ? "Leave application fully approved by the Director."
        : `Leave application approved by the ${stage.label} and sent to the next approver.`
  });
});
app.get("/api/mentor/referrals", requireMentor, async (req, res) => {
  const referrals = await db.prepare(
    `SELECT id, referred_name AS name, student_name AS "studentName", mobile_number AS "mobileNumber",
            position AS "className",
            CASE WHEN area <> '' THEN area ELSE notes END AS area,
            CASE WHEN area <> '' THEN notes ELSE '' END AS notes,
            reward_amount AS "rewardAmount",
            reward_status AS "rewardStatus", reward_notes AS "rewardNotes",
            rewarded_at AS "rewardedAt", created_at AS "createdAt"
     FROM referrals
     WHERE created_by = ? AND school_code = ?
     ORDER BY created_at DESC, id DESC`
  ).all(req.session.user.id, schoolCode);
  const summary = {
    total: referrals.length,
    rewardedCount: referrals.filter((item) => ["approved", "paid"].includes(item.rewardStatus)).length,
    totalRewardAmount: referrals
      .filter((item) => ["approved", "paid"].includes(item.rewardStatus))
      .reduce((sum, item) => sum + Number(item.rewardAmount || 0), 0)
  };
  res.json({ referrals, summary });
});

app.post("/api/mentor/referrals", requireMentor, async (req, res) => {
  const parsed = validateReferralPayload(req.body);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }
  const { name, studentName, mobileNumber, className, area, notes } = parsed.data;
  const result = await db.prepare(
    `INSERT INTO referrals
       (created_by, school_code, referred_name, student_name, mobile_number, position, area, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(req.session.user.id, schoolCode, name, studentName, mobileNumber, className, area, notes);
  syncRowInBackground(db, "Referrals", [
    Number(result.lastInsertRowid),
    req.session.user.userid || req.session.user.id,
    name,
    studentName,
    className,
    mobileNumber,
    area,
    notes,
    "pending"
  ]);
  res.status(201).json({ message: "Referral submitted.", id: Number(result.lastInsertRowid) });
});

app.put("/api/mentor/referrals/:id", requireMentor, async (req, res) => {
  const referralId = Number(req.params.id);
  if (!Number.isSafeInteger(referralId) || referralId < 1) {
    return res.status(400).json({ error: "Choose a valid referral." });
  }
  const existing = await db.prepare(
    `SELECT id, reward_status AS "rewardStatus"
     FROM referrals
     WHERE id = ? AND created_by = ? AND school_code = ?`
  ).get(referralId, req.session.user.id, schoolCode);
  if (!existing) {
    return res.status(404).json({ error: "Referral was not found." });
  }
  if (existing.rewardStatus !== "pending") {
    return res.status(409).json({ error: "Reviewed referrals cannot be edited." });
  }
  const parsed = validateReferralPayload(req.body);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }
  const { name, studentName, mobileNumber, className, area, notes } = parsed.data;
  await db.prepare(
    `UPDATE referrals
     SET referred_name = ?, student_name = ?, mobile_number = ?, position = ?, area = ?, notes = ?
     WHERE id = ? AND created_by = ? AND school_code = ?`
  ).run(name, studentName, mobileNumber, className, area, notes, referralId, req.session.user.id, schoolCode);
  res.json({ message: "Referral updated." });
});

app.delete("/api/mentor/referrals/:id", requireMentor, async (req, res) => {
  const referralId = Number(req.params.id);
  if (!Number.isSafeInteger(referralId) || referralId < 1) {
    return res.status(400).json({ error: "Choose a valid referral." });
  }
  const existing = await db.prepare(
    `SELECT id, reward_status AS "rewardStatus"
     FROM referrals
     WHERE id = ? AND created_by = ? AND school_code = ?`
  ).get(referralId, req.session.user.id, schoolCode);
  if (!existing) {
    return res.status(404).json({ error: "Referral was not found." });
  }
  if (existing.rewardStatus !== "pending") {
    return res.status(409).json({ error: "Reviewed referrals cannot be deleted." });
  }
  await db.prepare(
    "DELETE FROM referrals WHERE id = ? AND created_by = ? AND school_code = ?"
  ).run(referralId, req.session.user.id, schoolCode);
  res.json({ message: "Referral deleted." });
});

app.get("/api/mentor/resignations", requireMentor, async (req, res) => {
  const resignations = await db.prepare(
    `SELECT id, notice_date AS "noticeDate", last_working_date AS "lastWorkingDate",
            reason, notice_period_days AS "noticePeriodDays", status,
            md_status AS "mdStatus", principal_status AS "principalStatus",
            director_status AS "directorStatus",
            created_at AS "createdAt"
     FROM resignation_requests
     WHERE user_id = ? AND school_code = ?
     ORDER BY created_at DESC, id DESC`
  ).all(req.session.user.id, schoolCode);
  res.json({ resignations, today: getSchoolDate() });
});

function validateResignationPayload(body) {
  const { lastWorkingDate, reason } = body || {};
  if (!isValidDate(lastWorkingDate)) {
    return { error: "Choose a valid last working date." };
  }
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 1000) {
    return { error: "Enter a resignation reason (1000 characters or fewer)." };
  }
  const noticeDate = getSchoolDate();
  const noticePeriodDays = Math.floor(
    (Date.parse(`${lastWorkingDate}T00:00:00Z`) - Date.parse(`${noticeDate}T00:00:00Z`)) /
      86400000
  );
  if (noticePeriodDays < 30) {
    return { error: "Resignation requires at least 30 days' notice." };
  }
  return {
    data: {
      noticeDate,
      lastWorkingDate,
      reason: reason.trim(),
      noticePeriodDays
    }
  };
}

app.post("/api/mentor/resignations", requireMentor, async (req, res) => {
  const parsed = validateResignationPayload(req.body);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }
  const { noticeDate, lastWorkingDate, reason, noticePeriodDays } = parsed.data;
  const result = await db.prepare(
    `INSERT INTO resignation_requests
       (user_id, school_code, notice_date, last_working_date, reason,
        notice_period_days, status)
     VALUES (?, ?, ?, ?, ?, ?, 'pending_md')`
  ).run(
    req.session.user.id,
    schoolCode,
    noticeDate,
    lastWorkingDate,
    reason,
    noticePeriodDays
  );
  res.status(201).json({
    message: "Resignation request sent to the Managing Director.",
    id: Number(result.lastInsertRowid),
    noticePeriodDays
  });
});

app.put("/api/mentor/resignations/:id", requireMentor, async (req, res) => {
  const resignationId = Number(req.params.id);
  if (!Number.isSafeInteger(resignationId) || resignationId < 1) {
    return res.status(400).json({ error: "Choose a valid resignation request." });
  }
  const existing = await db.prepare(
    `SELECT id, status, md_status AS "mdStatus", principal_status AS "principalStatus"
     FROM resignation_requests
     WHERE id = ? AND user_id = ? AND school_code = ?`
  ).get(resignationId, req.session.user.id, schoolCode);
  if (!existing) {
    return res.status(404).json({ error: "Resignation request was not found." });
  }
  if (existing.status !== "pending_md" || existing.mdStatus || existing.principalStatus) {
    return res.status(409).json({ error: "Reviewed resignation requests cannot be edited." });
  }
  const parsed = validateResignationPayload(req.body);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }
  const { lastWorkingDate, reason, noticePeriodDays } = parsed.data;
  await db.prepare(
    `UPDATE resignation_requests
     SET last_working_date = ?, reason = ?, notice_period_days = ?
     WHERE id = ? AND user_id = ? AND school_code = ?`
  ).run(lastWorkingDate, reason, noticePeriodDays, resignationId, req.session.user.id, schoolCode);
  res.json({ message: "Resignation request updated." });
});

app.delete("/api/mentor/resignations/:id", requireMentor, async (req, res) => {
  const resignationId = Number(req.params.id);
  if (!Number.isSafeInteger(resignationId) || resignationId < 1) {
    return res.status(400).json({ error: "Choose a valid resignation request." });
  }
  const existing = await db.prepare(
    `SELECT id, status, md_status AS "mdStatus", principal_status AS "principalStatus"
     FROM resignation_requests
     WHERE id = ? AND user_id = ? AND school_code = ?`
  ).get(resignationId, req.session.user.id, schoolCode);
  if (!existing) {
    return res.status(404).json({ error: "Resignation request was not found." });
  }
  if (existing.status !== "pending_md" || existing.mdStatus || existing.principalStatus) {
    return res.status(409).json({ error: "Reviewed resignation requests cannot be deleted." });
  }
  await db.prepare(
    "DELETE FROM resignation_requests WHERE id = ? AND user_id = ? AND school_code = ?"
  ).run(resignationId, req.session.user.id, schoolCode);
  res.json({ message: "Resignation request deleted." });
});

app.post("/api/mentor/logout", requireMentor, async (req, res, next) => {
  await endPortalSession(req, res, next, "connect.sid");
});

async function getSchoolNotices(audiences = ["all"]) {
  const placeholders = audiences.map(() => "?").join(",");
  return await db.prepare(
    `SELECT id, title, message, audience, created_at AS "createdAt"
     FROM notices
     WHERE school_code = ? AND audience IN (${placeholders})
     ORDER BY created_at DESC, id DESC`
  ).all(schoolCode, ...audiences);
}

app.get("/api/mentor/notices", requireMentor, async (req, res) => {
  res.json({ notices: await getSchoolNotices(["all", "teachers"]) });
});

async function isTeacherMentorOfClass(teacherUserId, classNumber) {
  const row = await db.prepare(
    `SELECT id FROM teacher_mentors
     WHERE teacher_user_id = ? AND class_number = ? AND school_code = ?`
  ).get(teacherUserId, classNumber, schoolCode);
  return Boolean(row);
}

app.get("/api/mentor/classes", requireMentor, async (req, res) => {
  const assigned = await db.prepare(
    `SELECT teacher_mentors.class_number AS "classNumber",
            COUNT(students.id) AS "studentCount"
     FROM teacher_mentors
     LEFT JOIN students
       ON students.class_number = teacher_mentors.class_number
       AND students.school_code = teacher_mentors.school_code
       AND students.is_active = 1
     WHERE teacher_mentors.teacher_user_id = ? AND teacher_mentors.school_code = ?
     GROUP BY teacher_mentors.class_number
     ORDER BY teacher_mentors.class_number`
  ).all(req.session.user.id, schoolCode);
  const classes = assigned.map((item) => ({
    classNumber: Number(item.classNumber),
    studentCount: Number(item.studentCount)
  }));
  res.json({ classes, today: getSchoolDate() });
});

app.post("/api/mentor/students", requireMentor, async (req, res) => {
  const { rollNumber, mobile, classNumber, area = "" } = req.body || {};
  const requestedPassword = typeof req.body?.password === "string" ? req.body.password : "";
  if (requestedPassword && (requestedPassword.length < 6 || requestedPassword.length > 64)) {
    return res.status(400).json({ error: "Password must be between 6 and 64 characters." });
  }
  const rawName = typeof req.body?.name === "string" ? req.body.name : req.body?.firstName;
  const normalizedName = typeof rawName === "string" ? rawName.trim() : "";
  const normalizedRollNumber = typeof rollNumber === "string" ? rollNumber.trim() : "";
  const normalizedMobile = typeof mobile === "string" ? mobile.trim() : "";
  const normalizedArea = typeof area === "string" ? area.trim() : "";
  const normalizedClassNumber = Number(classNumber);

  if (!normalizedName || normalizedName.length > 100) {
    return res.status(400).json({ error: "Enter the student's name (100 characters or fewer)." });
  }
  if (normalizedRollNumber && !/^[A-Za-z0-9_-]{1,20}$/.test(normalizedRollNumber)) {
    return res.status(400).json({ error: "Roll number can use letters, numbers, - or _." });
  }
  if (!/^[6-9]\d{9}$/.test(normalizedMobile)) {
    return res.status(400).json({ error: "Enter the student's valid 10-digit mobile number." });
  }
  if (normalizedArea.length > 120) {
    return res.status(400).json({ error: "Area must be 120 characters or fewer." });
  }
  if (!Number.isSafeInteger(normalizedClassNumber) || normalizedClassNumber < -2 || normalizedClassNumber > 10) {
    return res.status(400).json({ error: "Select a class from Nursery to Class 10." });
  }
  if (!(await isTeacherMentorOfClass(req.session.user.id, normalizedClassNumber))) {
    return res.status(403).json({ error: "You can only add students to classes where you are the assigned mentor." });
  }

  if (normalizedRollNumber) {
    const duplicateRollNumber = await db.prepare(
      `SELECT id FROM students
       WHERE roll_number = ? AND class_number = ? AND school_code = ?`
    ).get(normalizedRollNumber, normalizedClassNumber, schoolCode);
    if (duplicateRollNumber) {
      return res.status(409).json({ error: "This roll number is already in use in this class." });
    }
  }
  const duplicateMobile = await db.prepare(
    "SELECT id FROM students WHERE mobile_no = ? AND school_code = ? AND is_active = 1"
  ).get(normalizedMobile, schoolCode);
  if (duplicateMobile) {
    return res.status(409).json({ error: "This mobile number is already used by another student account." });
  }

  const addStudent = db.transaction(async () => {
    const finalRollNumber = normalizedRollNumber || await getNextStudentRollNumber(normalizedClassNumber);
    const created = await createStudentAccount({
      rollNumber: finalRollNumber,
      firstName: normalizedName,
      mobile: normalizedMobile,
      classNumber: normalizedClassNumber,
      area: normalizedArea,
      password: requestedPassword || undefined
    });
    return { ...created, rollNumber: finalRollNumber };
  });

  let student;
  try {
    student = await addStudent();
  } catch (error) {
    if (error.code === "23505" || error.code?.startsWith("SQLITE_CONSTRAINT")) {
      return res.status(409).json({ error: "Roll number or mobile number is already in use." });
    }
    throw error;
  }

  res.status(201).json({
    message: `Student added to ${classLabel(normalizedClassNumber)}.`,
    studentId: student.studentId,
    rollNumber: student.rollNumber,
    temporaryPassword: student.password
  });
});

app.get("/api/mentor/classes/:classNumber/students", requireMentor, async (req, res) => {
  const classNumber = Number(req.params.classNumber);
  if (!Number.isSafeInteger(classNumber) || classNumber < -2 || classNumber > 10) {
    return res.status(400).json({ error: "Choose a class from Nursery to Class 10." });
  }
  if (!(await isTeacherMentorOfClass(req.session.user.id, classNumber))) {
    return res.status(403).json({ error: "You can only view students for classes where you are the assigned mentor." });
  }

  const today = req.query.date === undefined ? getSchoolDate() : String(req.query.date);
  if (!isValidDate(today) || today > getSchoolDate()) {
    return res.status(400).json({ error: "Choose a valid attendance date up to today." });
  }
  const students = await db.prepare(
    `SELECT students.id AS "userId", students.name AS "firstName", students.class_number AS "classNumber",
            students.mobile_no AS mobile, students.area,
            students.student_id AS "studentId", students.roll_number AS "rollNumber",
            (students.password_encrypted <> '') AS "passwordAvailable",
            student_attendance.status AS "attendanceStatus"
     FROM students
     LEFT JOIN student_attendance
       ON student_attendance.student_id = students.id
       AND student_attendance.attendance_date = ?
     WHERE students.class_number = ? AND students.school_code = ? AND students.is_active = 1
     ORDER BY students.roll_number`
  ).all(today, classNumber, schoolCode);
  res.json({ classNumber, today, students });
});

app.get("/api/mentor/students/:studentId/password", requireMentor, async (req, res) => {
  const studentId = Number(req.params.studentId);
  if (!Number.isSafeInteger(studentId) || studentId < 1) {
    return res.status(400).json({ error: "Choose a valid student." });
  }
  const student = await db.prepare(
    `SELECT id, class_number AS "classNumber", password_encrypted AS "passwordEncrypted"
     FROM students WHERE id = ? AND school_code = ? AND is_active = 1`
  ).get(studentId, schoolCode);
  if (student && !(await isTeacherMentorOfClass(req.session.user.id, student.classNumber))) {
    return res.status(403).json({ error: "You can only view passwords for students in your mentor class." });
  }
  await respondWithStudentPassword(res, student, "teacher", req.session.user.id);
});

app.patch("/api/mentor/students/:studentId/mobile", requireMentor, async (req, res) => {
  const studentUserId = Number(req.params.studentId);
  const mobile = typeof req.body?.mobile === "string" ? req.body.mobile.trim() : "";
  if (!Number.isSafeInteger(studentUserId) || studentUserId < 1) {
    return res.status(400).json({ error: "Choose a valid student." });
  }
  if (!/^[6-9]\d{9}$/.test(mobile)) {
    return res.status(400).json({ error: "Enter a valid 10-digit student mobile number." });
  }
  const student = await db.prepare(
    `SELECT id FROM students WHERE id = ? AND school_code = ? AND is_active = 1`
  ).get(studentUserId, schoolCode);
  if (!student) {
    return res.status(404).json({ error: "Student was not found." });
  }
  const phoneInUse = await db.prepare(
    `SELECT id FROM students
     WHERE mobile_no = ? AND school_code = ?
       AND is_active = 1 AND id != ?`
  ).get(mobile, schoolCode, studentUserId);
  if (phoneInUse) {
    return res.status(409).json({ error: "This mobile number is already used by another student." });
  }
  await db.prepare(
    `UPDATE students
     SET mobile_no = ?, password_hash = ?, password_encrypted = ?
     WHERE id = ? AND school_code = ?`
  ).run(mobile, bcrypt.hashSync(mobile, 10), encryptStudentPassword(mobile), studentUserId, schoolCode);
  res.json({ message: "Student mobile number saved." });
});

app.put("/api/mentor/students/:studentId", requireMentor, async (req, res) => {
  const studentUserId = Number(req.params.studentId);
  if (!Number.isSafeInteger(studentUserId) || studentUserId < 1) {
    return res.status(400).json({ error: "Choose a valid student." });
  }
  const { rollNumber, mobile, classNumber, area = "" } = req.body || {};
  const requestedPassword = typeof req.body?.password === "string" ? req.body.password : "";
  if (requestedPassword && (requestedPassword.length < 6 || requestedPassword.length > 64)) {
    return res.status(400).json({ error: "Password must be between 6 and 64 characters." });
  }
  const rawName = typeof req.body?.name === "string" ? req.body.name : req.body?.firstName;
  const normalizedName = typeof rawName === "string" ? rawName.trim() : "";
  const normalizedRollNumber = typeof rollNumber === "string" ? rollNumber.trim() : "";
  const normalizedMobile = typeof mobile === "string" ? mobile.trim() : "";
  const normalizedArea = typeof area === "string" ? area.trim() : "";
  const normalizedClassNumber = Number(classNumber);

  if (!normalizedName || normalizedName.length > 100) {
    return res.status(400).json({ error: "Enter the student's name (100 characters or fewer)." });
  }
  if (!/^[A-Za-z0-9_-]{1,20}$/.test(normalizedRollNumber)) {
    return res.status(400).json({ error: "Roll number can use letters, numbers, - or _." });
  }
  if (!/^[6-9]\d{9}$/.test(normalizedMobile)) {
    return res.status(400).json({ error: "Enter the student's valid 10-digit mobile number." });
  }
  if (normalizedArea.length > 120) {
    return res.status(400).json({ error: "Area must be 120 characters or fewer." });
  }
  if (!Number.isSafeInteger(normalizedClassNumber) || normalizedClassNumber < -2 || normalizedClassNumber > 10) {
    return res.status(400).json({ error: "Select a class from Nursery to Class 10." });
  }
  if (!(await isTeacherMentorOfClass(req.session.user.id, normalizedClassNumber))) {
    return res.status(403).json({ error: "You can only add students to classes where you are the assigned mentor." });
  }

  const existing = await db.prepare(
    `SELECT students.id, students.class_number AS "classNumber"
     FROM students
     WHERE students.id = ? AND students.school_code = ?
       AND students.is_active = 1`
  ).get(studentUserId, schoolCode);
  if (!existing) {
    return res.status(404).json({ error: "Student was not found." });
  }
  if (!(await isTeacherMentorOfClass(req.session.user.id, existing.classNumber)) ||
      !(await isTeacherMentorOfClass(req.session.user.id, normalizedClassNumber))) {
    return res.status(403).json({ error: "You can only edit students in classes where you are the assigned mentor." });
  }

  const duplicateRoll = await db.prepare(
    `SELECT id FROM students
     WHERE roll_number = ? AND class_number = ? AND school_code = ? AND id != ?`
  ).get(normalizedRollNumber, normalizedClassNumber, schoolCode, studentUserId);
  if (duplicateRoll) {
    return res.status(409).json({ error: "This roll number is already in use in this class." });
  }

  const duplicateMobile = await db.prepare(
    `SELECT id FROM students
     WHERE mobile_no = ? AND school_code = ? AND is_active = 1 AND id != ?`
  ).get(normalizedMobile, schoolCode, studentUserId);
  if (duplicateMobile) {
    return res.status(409).json({ error: "This mobile number is already used by another student account." });
  }

  try {
    await db.prepare(
      `UPDATE students
       SET name = ?, class_number = ?, roll_number = ?, mobile_no = ?, area = ?
       WHERE id = ? AND school_code = ?`
    ).run(
      normalizedName,
      normalizedClassNumber,
      normalizedRollNumber,
      normalizedMobile,
      normalizedArea,
      studentUserId,
      schoolCode
    );
  } catch (error) {
    if (error.code === "23505" || error.code?.startsWith("SQLITE_CONSTRAINT")) {
      return res.status(409).json({ error: "Roll number or mobile number is already in use." });
    }
    throw error;
  }

  res.json({ message: "Student details updated." });
});

app.post("/api/mentor/attendance", requireMentor, async (req, res) => {
  const { classNumber, records } = req.body || {};
  const attendanceDate = req.body?.attendanceDate === undefined ? getSchoolDate() : String(req.body.attendanceDate);
  if (!isValidDate(attendanceDate) || attendanceDate > getSchoolDate()) {
    return res.status(400).json({ error: "Choose a valid date up to today." });
  }
  const normalizedClassNumber = Number(classNumber);
  if (!Number.isSafeInteger(normalizedClassNumber) || normalizedClassNumber < -2 || normalizedClassNumber > 10) {
    return res.status(400).json({ error: "Choose a class from Nursery to Class 10." });
  }
  if (!(await isTeacherMentorOfClass(req.session.user.id, normalizedClassNumber))) {
    return res.status(403).json({ error: "You can only mark attendance for classes where you are the assigned mentor." });
  }
  if (!Array.isArray(records) || records.length < 1 || records.length > 500) {
    return res.status(400).json({ error: "Choose attendance for at least one student." });
  }
  if (records.some((record) =>
    !record ||
    !Number.isSafeInteger(Number(record.studentUserId)) ||
    Number(record.studentUserId) < 1 ||
    !["Present", "Absent"].includes(record.status)
  )) {
    return res.status(400).json({ error: "Every student needs a valid Present or Absent status." });
  }

  const normalizedRecords = records.map((record) => ({
    studentUserId: Number(record.studentUserId),
    status: record.status
  }));
  const uniqueStudentIds = new Set(normalizedRecords.map((record) => record.studentUserId));
  if (uniqueStudentIds.size !== normalizedRecords.length) {
    return res.status(400).json({ error: "A student was included more than once." });
  }

  const placeholders = normalizedRecords.map(() => "?").join(",");
  const assignedStudents = await db.prepare(
    `SELECT id FROM students
     WHERE class_number = ? AND school_code = ? AND id IN (${placeholders})`
  ).all(normalizedClassNumber, schoolCode, ...normalizedRecords.map((record) => record.studentUserId));
  if (assignedStudents.length !== normalizedRecords.length) {
    return res.status(400).json({ error: "One or more students are not in the selected class." });
  }

  const saveAttendance = db.transaction(async () => {
    const saveRecord = await db.prepare(
      `INSERT INTO student_attendance
         (student_id, attendance_date, status, marked_by)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (student_id, attendance_date) DO UPDATE SET
         status = excluded.status,
         marked_by = excluded.marked_by`
    );
    for (const record of normalizedRecords) {
      await saveRecord.run(record.studentUserId, attendanceDate, record.status, req.session.user.id);
    }
  });
  await saveAttendance();

  res.json({ message: `${classLabel(normalizedClassNumber)} attendance saved for ${attendanceDate}.`, today: attendanceDate });
});

app.get("/api/mentor/classes/:classNumber/attendance-history", requireMentor, async (req, res) => {
  const classNumber = Number(req.params.classNumber);
  if (!Number.isSafeInteger(classNumber) || classNumber < -2 || classNumber > 10) {
    return res.status(400).json({ error: "Choose a class from Nursery to Class 10." });
  }
  if (!(await isTeacherMentorOfClass(req.session.user.id, classNumber))) {
    return res.status(403).json({ error: "You can only view attendance history for classes where you are the assigned mentor." });
  }

  const today = getSchoolDate();
  const month = req.query.month === undefined ? today.slice(0, 7) : String(req.query.month);
  let firstDate;
  let lastDate;
  if (req.query.fromDate !== undefined || req.query.toDate !== undefined) {
    firstDate = String(req.query.fromDate || "");
    lastDate = String(req.query.toDate || "");
    if (!isValidDate(firstDate) || !isValidDate(lastDate) || firstDate > lastDate || lastDate > today) {
      return res.status(400).json({ error: "Choose a valid date range up to today." });
    }
  } else {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return res.status(400).json({ error: "Choose a valid attendance month." });
    }
    firstDate = `${month}-01`;
    lastDate = `${month}-31`;
  }

  const studentUserIdParam = req.query.studentUserId === undefined
    ? "all"
    : String(req.query.studentUserId);
  if (studentUserIdParam !== "all" && !/^\d+$/.test(studentUserIdParam)) {
    return res.status(400).json({ error: "Choose a valid student." });
  }
  const filterStudentId = studentUserIdParam === "all" ? null : Number(studentUserIdParam);

  const students = await db.prepare(
    `SELECT students.id AS "userId", students.name AS "firstName",
            students.student_id AS "studentId", students.roll_number AS "rollNumber"
     FROM students
     WHERE students.class_number = ? AND students.school_code = ? AND students.is_active = 1
     ORDER BY students.roll_number`
  ).all(classNumber, schoolCode);

  if (filterStudentId !== null && !students.some((s) => s.userId === filterStudentId)) {
    return res.status(404).json({ error: "Student was not found in this class." });
  }

  const allMonthRecords = firstDate > today
    ? []
    : await db.prepare(
        `SELECT student_attendance.attendance_date AS date,
                student_attendance.status,
                students.id AS "userId",
                students.name AS "firstName",
                students.student_id AS "studentId",
                students.roll_number AS "rollNumber"
         FROM student_attendance
         JOIN students ON students.id = student_attendance.student_id

         WHERE students.class_number = ? AND students.school_code = ? AND students.is_active = 1
           AND student_attendance.attendance_date BETWEEN ? AND ?
         ORDER BY student_attendance.attendance_date DESC, students.roll_number`
      ).all(classNumber, schoolCode, firstDate, lastDate);

  const countsByStudent = new Map();
  for (const r of allMonthRecords) {
    const entry = countsByStudent.get(r.userId) || { present: 0, absent: 0 };
    if (r.status === "Present") entry.present += 1;
    else if (r.status === "Absent") entry.absent += 1;
    countsByStudent.set(r.userId, entry);
  }

  const targetStudents = filterStudentId === null
    ? students
    : students.filter((s) => s.userId === filterStudentId);

  const summary = targetStudents.map((s) => {
    const c = countsByStudent.get(s.userId) || { present: 0, absent: 0 };
    const marked = c.present + c.absent;
    return {
      userId: s.userId,
      firstName: s.firstName,
      studentId: s.studentId,
      rollNumber: s.rollNumber,
      present: c.present,
      absent: c.absent,
      marked,
      percentage: marked ? Math.round((c.present / marked) * 100) : 0
    };
  });

  const records = filterStudentId === null
    ? allMonthRecords
    : allMonthRecords.filter((r) => r.userId === filterStudentId);

  const present = records.filter((r) => r.status === "Present").length;
  const absent = records.filter((r) => r.status === "Absent").length;

  res.json({
    classNumber,
    month,
    fromDate: firstDate,
    toDate: lastDate,
    students,
    summary,
    records,
    totals: {
      present,
      absent,
      marked: records.length
    }
  });
});

app.post("/api/student/login", async (req, res) => {
  res.status(410).json({ error: "Use the role login page to sign in." });
});

app.post("/api/glori/chat", async (req, res) => {
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  const language = req.body?.language === "hi" ? "hi" : "en";
  const history = Array.isArray(req.body?.history) ? req.body.history : [];
  if (!message || message.length > 500) {
    return res.status(400).json({ error: "Enter a message (500 characters or fewer)." });
  }

  let mentorContext = null;
  const candidateId = extractCandidateStudentId(message);
  if (candidateId) {
    const row = await db.prepare(
      `SELECT mentor_user.name AS "mentorName"
       FROM students
       LEFT JOIN teacher_mentors
         ON teacher_mentors.class_number = students.class_number
         AND teacher_mentors.school_code = students.school_code
       LEFT JOIN users AS mentor_user
         ON mentor_user.id = teacher_mentors.teacher_user_id
         AND mentor_user.is_active = 1
       WHERE UPPER(students.student_id) = ?
         AND students.school_code = ?
         AND students.is_active = 1`
    ).get(candidateId, schoolCode);
    mentorContext = row
      ? { found: true, mentorName: row.mentorName || null }
      : { found: false, attemptedId: candidateId };
  }

  try {
    const settings = await getAllSettings(db);
    const result = await generateGloriReply({
      provider: settings.GLORI_PROVIDER,
      model: settings.GLORI_MODEL,
      apiKey: settings.GLORI_API_KEY,
      language,
      history,
      message,
      mentorContext
    });
    res.json({ reply: result.reply, configured: result.configured });
  } catch (error) {
    console.error("Glori AI error:", error.message);
    res.status(502).json({
      error: language === "hi"
        ? "Glori AI से अभी संपर्क नहीं हो पाया। कृपया थोड़ी देर बाद दोबारा कोशिश करें।"
        : "Could not reach Glori AI right now. Please try again in a moment."
    });
  }
});

app.post("/api/glori/mentor", async (req, res) => {
  const rawStudentId = typeof req.body?.studentId === "string" ? req.body.studentId.trim().toUpperCase() : "";
  if (!/^[A-Za-z0-9_-]{3,30}$/.test(rawStudentId)) {
    return res.status(400).json({ error: "Enter a valid Student ID (for example, STU001 or GSI00001)." });
  }
  const row = await db.prepare(
    `SELECT mentor_user.name AS "mentorName"
     FROM students
     LEFT JOIN teacher_mentors
       ON teacher_mentors.class_number = students.class_number
       AND teacher_mentors.school_code = students.school_code
     LEFT JOIN users AS mentor_user
       ON mentor_user.id = teacher_mentors.teacher_user_id
       AND mentor_user.is_active = 1
     WHERE UPPER(students.student_id) = ?
       AND students.school_code = ?
       AND students.is_active = 1`
  ).get(rawStudentId, schoolCode);
  if (!row) {
    return res.status(404).json({ error: "Student ID not found." });
  }
  res.json({ mentorName: row.mentorName || null });
});

app.get("/api/student/me", requireStudent, async (req, res) => {
  const student = await db.prepare(
    `SELECT students.name AS "firstName", students.mobile_no AS "phone",
            students.student_id AS "studentId", students.roll_number AS "rollNumber",
            students.class_number AS "classNumber", students.school_code AS "schoolCode",
            students.created_at AS "createdAt",
            mentor_user.name AS "mentorName"
     FROM students

     LEFT JOIN teacher_mentors
       ON teacher_mentors.class_number = students.class_number
       AND teacher_mentors.school_code = students.school_code
     LEFT JOIN users AS mentor_user
       ON mentor_user.id = teacher_mentors.teacher_user_id
       AND mentor_user.is_active = 1
     WHERE students.id = ? AND students.school_code = ?`
  ).get(req.session.user.id, schoolCode);
  if (!student) {
    return res.status(404).json({ error: "Student record was not found." });
  }

  res.json({ student, today: getSchoolDate() });
});

app.post("/api/student/logout", requireStudent, async (req, res, next) => {
  await endPortalSession(req, res, next, "connect.sid");
});

app.get("/api/student/attendance", requireStudent, async (req, res) => {
  const hasRange = req.query.from !== undefined || req.query.to !== undefined;
  let firstDate;
  let lastDate;

  if (hasRange) {
    const from = typeof req.query.from === "string" ? req.query.from.trim() : "";
    const to = typeof req.query.to === "string" ? req.query.to.trim() : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      return res.status(400).json({ error: "Select valid FROM and To dates." });
    }
    if (from > to) {
      return res.status(400).json({ error: "FROM date cannot be after To date." });
    }
    firstDate = from;
    lastDate = to;
  } else {
    const month = req.query.month === undefined
      ? getSchoolDate().slice(0, 7)
      : req.query.month;
    if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return res.status(400).json({ error: "Choose a valid attendance month." });
    }
    if (month > getSchoolDate().slice(0, 7)) {
      return res.json({
        records: [],
        summary: { present: 0, absent: 0, marked: 0 }
      });
    }
    firstDate = `${month}-01`;
    lastDate = `${month}-31`;
  }

  const records = await db.prepare(
    `SELECT attendance_date AS date, status
     FROM student_attendance
     WHERE student_id = ? AND attendance_date BETWEEN ? AND ?
     ORDER BY attendance_date DESC`
  ).all(req.session.user.id, firstDate, lastDate);

  res.json({
    records,
    summary: {
      present: records.filter((record) => record.status === "Present").length,
      absent: records.filter((record) => record.status === "Absent").length,
      marked: records.length
    }
  });
});

app.get("/api/student/notices", requireStudent, async (req, res) => {
  res.json({ notices: await getSchoolNotices(["all"]) });
});

app.get("/api/driver/me", requireDriver, async (req, res) => {
  res.json({ driver: req.session.user });
});

app.get("/api/driver/notices", requireDriver, async (req, res) => {
  res.json({ notices: await getSchoolNotices(["all", "drivers"]) });
});

app.get("/api/driver/attendance/my", requireDriver, async (req, res) => {
  const result = await getStaffAttendanceHistory(req.session.user.id, req.query.month, req.query.from, req.query.to);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.json(result.data);
});

app.post("/api/driver/attendance/check-in", requireDriver, async (req, res) => {
  const result = await performStaffCheckIn(req.session.user.id, req.body?.location, "Driver");
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.status(result.status).json(result.data);
});

app.post("/api/driver/attendance/check-out", requireDriver, async (req, res) => {
  const result = await performStaffCheckOut(req.session.user.id, req.body?.location, "Driver");
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.status(result.status).json(result.data);
});

app.get("/api/driver/location", requireDriver, async (req, res) => {
  const [location, assignedRoute, warnings] = await Promise.all([
    db.prepare(
      `SELECT latitude, longitude, accuracy_meters AS "accuracyMeters",
              route_note AS "routeNote", route_status AS "routeStatus",
              deviation_meters AS "deviationMeters", is_sharing AS "isSharing",
              updated_at AS "updatedAt"
       FROM driver_locations
       WHERE user_id = ? AND school_code = ?`
    ).get(req.session.user.id, schoolCode),
    getDriverAssignedRoute(req.session.user.id),
    db.prepare(
      `SELECT id, route_name AS "routeName", latitude, longitude,
              deviation_meters AS "deviationMeters", tolerance_meters AS "toleranceMeters",
              message, acknowledged, created_at AS "createdAt"
       FROM driver_route_warnings
       WHERE user_id = ? AND school_code = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 20`
    ).all(req.session.user.id, schoolCode)
  ]);
  res.json({ location: location || null, assignedRoute, warnings });
});

app.post("/api/driver/location", requireDriver, async (req, res) => {
  const { latitude, longitude, accuracy, routeNote = "" } = req.body || {};
  const lat = Number(latitude);
  const lng = Number(longitude);
  const acc = accuracy === null || accuracy === undefined || accuracy === "" ? null : Number(accuracy);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return res.status(400).json({ error: "Enter valid GPS latitude and longitude coordinates." });
  }
  if (acc !== null && (!Number.isFinite(acc) || acc < 0)) {
    return res.status(400).json({ error: "GPS accuracy must be non-negative." });
  }
  if (typeof routeNote !== "string" || routeNote.trim().length > 100) {
    return res.status(400).json({ error: "Route note must be 100 characters or fewer." });
  }
  const updatedAt = new Date().toISOString();
  const normalizedRouteNote = routeNote.trim();
  const [previousLocation, assignedRoute] = await Promise.all([
    db.prepare(
      `SELECT route_status AS "routeStatus" FROM driver_locations
       WHERE user_id = ? AND school_code = ?`
    ).get(req.session.user.id, schoolCode),
    getDriverAssignedRoute(req.session.user.id)
  ]);

  let routeStatus = "unassigned";
  let deviationMeters = null;
  let warningAdded = false;
  let warningMessage = "";

  if (assignedRoute && assignedRoute.waypoints.length) {
    const rawDistance = distanceToRouteMeters(lat, lng, assignedRoute.waypoints);
    deviationMeters = rawDistance === null ? null : Math.round(rawDistance);
    if (deviationMeters !== null && deviationMeters > assignedRoute.toleranceMeters) {
      routeStatus = "off_route";
      warningMessage = `Off route! You are ${formatDistanceLabel(deviationMeters)} away from ${assignedRoute.routeName} (allowed: ${assignedRoute.toleranceMeters} m).`;
      const lastWarning = await db.prepare(
        `SELECT created_at AS "createdAt" FROM driver_route_warnings
         WHERE user_id = ? AND school_code = ?
         ORDER BY created_at DESC, id DESC LIMIT 1`
      ).get(req.session.user.id, schoolCode);
      const lastWarningTime = lastWarning ? Date.parse(lastWarning.createdAt) : 0;
      const cooldownElapsed = !Number.isFinite(lastWarningTime) || Date.now() - lastWarningTime >= 120000;
      if (previousLocation?.routeStatus !== "off_route" || cooldownElapsed) {
        await db.prepare(
          `INSERT INTO driver_route_warnings
             (user_id, school_code, route_name, latitude, longitude,
              deviation_meters, tolerance_meters, message, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          req.session.user.id,
          schoolCode,
          assignedRoute.routeName,
          lat,
          lng,
          deviationMeters,
          assignedRoute.toleranceMeters,
          warningMessage,
          updatedAt
        );
        warningAdded = true;
      }
    } else {
      routeStatus = "on_route";
    }
  }

  await db.prepare(
    `INSERT INTO driver_locations
       (user_id, school_code, latitude, longitude, accuracy_meters, route_note,
        route_status, deviation_meters, is_sharing, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT (user_id) DO UPDATE SET
       school_code = EXCLUDED.school_code,
       latitude = EXCLUDED.latitude,
       longitude = EXCLUDED.longitude,
       accuracy_meters = EXCLUDED.accuracy_meters,
       route_note = EXCLUDED.route_note,
       route_status = EXCLUDED.route_status,
       deviation_meters = EXCLUDED.deviation_meters,
       is_sharing = 1,
       updated_at = EXCLUDED.updated_at`
  ).run(
    req.session.user.id,
    schoolCode,
    lat,
    lng,
    acc,
    normalizedRouteNote,
    routeStatus,
    deviationMeters,
    updatedAt
  );

  const warnings = await db.prepare(
    `SELECT id, route_name AS "routeName", latitude, longitude,
            deviation_meters AS "deviationMeters", tolerance_meters AS "toleranceMeters",
            message, acknowledged, created_at AS "createdAt"
     FROM driver_route_warnings
     WHERE user_id = ? AND school_code = ?
     ORDER BY created_at DESC, id DESC
     LIMIT 20`
  ).all(req.session.user.id, schoolCode);

  res.json({
    message: routeStatus === "off_route" ? warningMessage : "Live location updated.",
    location: {
      latitude: lat,
      longitude: lng,
      accuracyMeters: acc,
      routeNote: normalizedRouteNote,
      routeStatus,
      deviationMeters,
      isSharing: 1,
      updatedAt
    },
    assignedRoute,
    routeEvaluation: {
      routeStatus,
      deviationMeters,
      toleranceMeters: assignedRoute?.toleranceMeters ?? null,
      routeName: assignedRoute?.routeName ?? null,
      warningAdded,
      warningMessage
    },
    warnings
  });
});

app.post("/api/driver/location/stop", requireDriver, async (req, res) => {
  const updatedAt = new Date().toISOString();
  await db.prepare(
    `UPDATE driver_locations SET is_sharing = 0, updated_at = ?
     WHERE user_id = ? AND school_code = ?`
  ).run(updatedAt, req.session.user.id, schoolCode);
  res.json({ message: "Live location sharing stopped." });
});

app.post("/api/driver/logout", requireDriver, async (req, res, next) => {
  await db.prepare(
    `UPDATE driver_locations SET is_sharing = 0, updated_at = ?
     WHERE user_id = ? AND school_code = ?`
  ).run(new Date().toISOString(), req.session.user.id, schoolCode);
  await endPortalSession(req, res, next, "connect.sid");
});

app.get("/api/teacher-attendance/active", requireAdmin, async (req, res) => {
  const sessions = await db.prepare(
    `SELECT attendance.id, users.userid AS "teacherId",
            users.name AS "teacherName", attendance.check_in AS "checkIn"
     FROM attendance
     JOIN users ON users.id = attendance.user_id
     WHERE attendance.attendance_date = ? AND attendance.check_out IS NULL
       AND users.role = 'teacher' AND users.school_code = ? AND users.is_active = 1
     ORDER BY attendance.check_in`
  ).all(getSchoolDate(), schoolCode);

  res.json({ sessions });
});

app.post("/api/teacher-attendance/login", requireAdmin, async (req, res) => {
  const { teacherId, password } = req.body || {};
  if (typeof teacherId !== "string" || typeof password !== "string" || !teacherId || !password) {
    return res.status(400).json({ error: "Enter your School ID and password." });
  }

  const teacher = await db.prepare(
    `SELECT * FROM users
     WHERE userid = ? AND role = 'teacher' AND school_code = ? AND is_active = 1`
  ).get(teacherId.trim(), schoolCode);
  if (!teacher || !bcrypt.compareSync(password, teacher.password_hash)) {
    return res.status(401).json({ error: "School ID or password is incorrect." });
  }

  const today = getSchoolDate();
  const existingAttendance = await db.prepare(
    'SELECT id, check_out AS "checkOut" FROM attendance WHERE user_id = ? AND attendance_date = ?'
  ).get(teacher.id, today);
  if (existingAttendance) {
    return res.status(409).json({
      error: existingAttendance.checkOut
        ? "Today's login and logout record is already complete."
        : "Teacher is already logged in."
    });
  }

  const checkIn = new Date().toISOString();
  const result = await db.prepare(
    `INSERT INTO attendance (user_id, attendance_date, check_in, status)
     VALUES (?, ?, ?, 'Present')`
  ).run(teacher.id, today, checkIn);
  req.session.attendanceTeacherId = teacher.id;
  if (req.mobileToken) {
    mobileTokenCache.delete(req.mobileToken);
    await db.prepare(
      "UPDATE mobile_tokens SET attendance_teacher_id = ? WHERE token = ?"
    ).run(teacher.id, req.mobileToken);
  }

  res.status(201).json({
    message: "Teacher login recorded.",
    checkIn,
    attendanceId: Number(result.lastInsertRowid),
    teacher: {
      id: teacher.id,
      username: teacher.userid,
      fullName: teacher.name
    }
  });
});

app.get("/api/teacher-attendance/my", requireAdmin, async (req, res) => {
  const month = req.query.month === undefined
    ? getSchoolDate().slice(0, 7)
    : req.query.month;
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return res.status(400).json({ error: "Choose a valid attendance month." });
  }

  const teacherId = req.session.attendanceTeacherId;
  if (!teacherId) {
    return res.json({ teacher: null, records: [] });
  }

  const teacher = await db.prepare(
    `SELECT id, userid AS "username", name AS "fullName"
     FROM users WHERE id = ? AND role = 'teacher' AND school_code = ?`
  ).get(teacherId, schoolCode);
  if (!teacher) {
    return res.json({ teacher: null, records: [] });
  }

  const dates = getMonthDates(month);
  const firstDate = `${month}-01`;
  const lastDate = dates.at(-1) || `${month}-00`;
  const attendance = dates.length
    ? await db.prepare(
        `SELECT attendance_date AS date, check_in AS "loginTime",
                check_out AS "logoutTime"
         FROM attendance
         WHERE user_id = ? AND attendance_date BETWEEN ? AND ?`
      ).all(teacher.id, firstDate, lastDate)
    : [];
  const byDate = new Map(attendance.map((record) => [record.date, record]));
  const records = [];

  for (const date of [...dates].reverse()) {
    const record = byDate.get(date);
    if (isSunday(date) && !record) continue;

    records.push({
      date,
      day: new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", {
        weekday: "short",
        timeZone: "UTC"
      }),
      loginTime: record?.loginTime || null,
      logoutTime: record?.logoutTime || null,
      status: record ? "Present" : "Absent"
    });
  }

  res.json({
    teacher: {
      username: teacher.userid,
      fullName: teacher.fullName
    },
    records
  });
});

app.get("/api/teacher-portal/profile", requireAdmin, async (req, res) => {
  res.json({
    teacher: await getAttendanceTeacher(req),
    today: getSchoolDate()
  });
});

app.get("/api/teacher-portal/leave-requests", requireAdmin, async (req, res) => {
  const teacher = await getAttendanceTeacher(req);
  if (!teacher) {
    return res.json({
      teacher: null,
      requests: [],
      summary: { approved: 0, pending: 0, rejected: 0 }
    });
  }

  const requests = await db.prepare(
    `SELECT id, from_date AS "fromDate", to_date AS "toDate", reason, status,
            md_status AS "mdStatus", principal_status AS "principalStatus",
            director_status AS "directorStatus",
            created_at AS "createdAt"
     FROM leave_requests
     WHERE user_id = ? AND school_code = ?
     ORDER BY created_at DESC, id DESC`
  ).all(teacher.id, schoolCode);
  const summary = {
    approved: requests.filter((request) => request.status === "approved").length,
    pending: requests.filter((request) => request.status.startsWith("pending_")).length,
    rejected: requests.filter((request) => request.status === "rejected").length
  };

  res.json({ teacher, requests, summary });
});

app.post("/api/teacher-portal/leave-requests", requireAdmin, async (req, res) => {
  const teacher = await getAttendanceTeacher(req);
  if (!teacher) {
    return res.status(409).json({ error: "Please sign in from Teacher Login first." });
  }

  const { fromDate, toDate, reason } = req.body || {};
  if (!isValidDate(fromDate) || !isValidDate(toDate) || fromDate > toDate) {
    return res.status(400).json({ error: "Choose valid from and to dates for leave." });
  }
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 1000) {
    return res.status(400).json({ error: "Enter a leave reason (1000 characters or fewer)." });
  }

  const result = await db.prepare(
    `INSERT INTO leave_requests (user_id, school_code, from_date, to_date, reason, status)
     VALUES (?, ?, ?, ?, ?, 'pending_md')`
  ).run(teacher.id, schoolCode, fromDate, toDate, reason.trim());
  syncRowInBackground(db, "LeaveRequests", [
    Number(result.lastInsertRowid),
    teacher.teacherId || teacher.id,
    fromDate,
    toDate,
    reason.trim(),
    "pending_md"
  ]);

  res.status(201).json({
    message: "Leave request sent to the Managing Director.",
    id: Number(result.lastInsertRowid),
    status: "pending_md"
  });
});

app.put("/api/teacher-portal/leave-requests/:id", requireAdmin, async (req, res) => {
  const teacher = await getAttendanceTeacher(req);
  if (!teacher) {
    return res.status(409).json({ error: "Please sign in from Teacher Login first." });
  }
  const leaveId = Number(req.params.id);
  if (!Number.isSafeInteger(leaveId) || leaveId < 1) {
    return res.status(400).json({ error: "Choose a valid leave request." });
  }
  const existing = await db.prepare(
    `SELECT id, status, md_status AS "mdStatus", principal_status AS "principalStatus",
            director_status AS "directorStatus"
     FROM leave_requests
     WHERE id = ? AND user_id = ? AND school_code = ?`
  ).get(leaveId, teacher.id, schoolCode);
  if (!existing) {
    return res.status(404).json({ error: "Leave request was not found." });
  }
  if (existing.status !== "pending_md" || existing.mdStatus || existing.principalStatus || existing.directorStatus) {
    return res.status(409).json({ error: "Reviewed leave requests cannot be edited." });
  }
  const { fromDate, toDate, reason } = req.body || {};
  if (!isValidDate(fromDate) || !isValidDate(toDate) || fromDate > toDate) {
    return res.status(400).json({ error: "Choose valid from and to dates for leave." });
  }
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 1000) {
    return res.status(400).json({ error: "Enter a leave reason (1000 characters or fewer)." });
  }
  await db.prepare(
    `UPDATE leave_requests SET from_date = ?, to_date = ?, reason = ?
     WHERE id = ? AND user_id = ? AND school_code = ?`
  ).run(fromDate, toDate, reason.trim(), leaveId, teacher.id, schoolCode);
  res.json({ message: "Leave request updated." });
});

app.delete("/api/teacher-portal/leave-requests/:id", requireAdmin, async (req, res) => {
  const teacher = await getAttendanceTeacher(req);
  if (!teacher) {
    return res.status(409).json({ error: "Please sign in from Teacher Login first." });
  }
  const leaveId = Number(req.params.id);
  if (!Number.isSafeInteger(leaveId) || leaveId < 1) {
    return res.status(400).json({ error: "Choose a valid leave request." });
  }
  const existing = await db.prepare(
    `SELECT id, status, md_status AS "mdStatus", principal_status AS "principalStatus",
            director_status AS "directorStatus"
     FROM leave_requests
     WHERE id = ? AND user_id = ? AND school_code = ?`
  ).get(leaveId, teacher.id, schoolCode);
  if (!existing) {
    return res.status(404).json({ error: "Leave request was not found." });
  }
  if (existing.status !== "pending_md" || existing.mdStatus || existing.principalStatus || existing.directorStatus) {
    return res.status(409).json({ error: "Reviewed leave requests cannot be cancelled." });
  }
  await db.prepare(
    "DELETE FROM leave_requests WHERE id = ? AND user_id = ? AND school_code = ?"
  ).run(leaveId, teacher.id, schoolCode);
  res.json({ message: "Leave request cancelled." });
});

app.get("/api/teacher-portal/referrals", requireAdmin, async (req, res) => {
  const teacher = await getAttendanceTeacher(req);
  if (!teacher) return res.json({ teacher: null, referrals: [] });

  const referrals = await db.prepare(
    `SELECT id, referred_name AS name, student_name AS "studentName",
            mobile_number AS "mobileNumber",
            position AS "className", position,
            CASE WHEN area <> '' THEN area ELSE notes END AS area,
            CASE WHEN area <> '' THEN notes ELSE '' END AS notes,
            reward_amount AS "rewardAmount",
            reward_status AS "rewardStatus", reward_notes AS "rewardNotes",
            rewarded_at AS "rewardedAt", created_at AS "createdAt"
     FROM referrals
     WHERE created_by = ? AND school_code = ?
     ORDER BY created_at DESC, id DESC`
  ).all(teacher.id, schoolCode);

  res.json({ teacher, referrals });
});

app.post("/api/teacher-portal/referrals", requireAdmin, async (req, res) => {
  const teacher = await getAttendanceTeacher(req);
  if (!teacher) {
    return res.status(409).json({ error: "Please sign in from Teacher Login first." });
  }

  const parsed = validateReferralPayload(req.body);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }
  const { name, studentName, mobileNumber, className, area, notes } = parsed.data;

  const result = await db.prepare(
    `INSERT INTO referrals
       (created_by, school_code, referred_name, student_name, mobile_number, position, area, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(teacher.id, schoolCode, name, studentName, mobileNumber, className, area, notes);
  syncRowInBackground(db, "Referrals", [
    Number(result.lastInsertRowid),
    teacher.teacherId || teacher.id,
    name,
    studentName,
    className,
    mobileNumber,
    area,
    notes,
    "pending"
  ]);

  res.status(201).json({
    message: "Referral submitted.",
    id: Number(result.lastInsertRowid)
  });
});

app.put("/api/teacher-portal/referrals/:id", requireAdmin, async (req, res) => {
  const teacher = await getAttendanceTeacher(req);
  if (!teacher) {
    return res.status(409).json({ error: "Please sign in from Teacher Login first." });
  }
  const referralId = Number(req.params.id);
  if (!Number.isSafeInteger(referralId) || referralId < 1) {
    return res.status(400).json({ error: "Choose a valid referral." });
  }
  const existing = await db.prepare(
    `SELECT id, reward_status AS "rewardStatus" FROM referrals
     WHERE id = ? AND created_by = ? AND school_code = ?`
  ).get(referralId, teacher.id, schoolCode);
  if (!existing) {
    return res.status(404).json({ error: "Referral was not found." });
  }
  if (existing.rewardStatus !== "pending") {
    return res.status(409).json({ error: "Reviewed referrals cannot be edited." });
  }
  const parsed = validateReferralPayload(req.body);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }
  const { name, studentName, mobileNumber, className, area, notes } = parsed.data;
  await db.prepare(
    `UPDATE referrals
     SET referred_name = ?, student_name = ?, mobile_number = ?, position = ?, area = ?, notes = ?
     WHERE id = ? AND created_by = ? AND school_code = ?`
  ).run(name, studentName, mobileNumber, className, area, notes, referralId, teacher.id, schoolCode);
  res.json({ message: "Referral updated." });
});

app.delete("/api/teacher-portal/referrals/:id", requireAdmin, async (req, res) => {
  const teacher = await getAttendanceTeacher(req);
  if (!teacher) {
    return res.status(409).json({ error: "Please sign in from Teacher Login first." });
  }
  const referralId = Number(req.params.id);
  if (!Number.isSafeInteger(referralId) || referralId < 1) {
    return res.status(400).json({ error: "Choose a valid referral." });
  }
  const existing = await db.prepare(
    `SELECT id, reward_status AS "rewardStatus" FROM referrals
     WHERE id = ? AND created_by = ? AND school_code = ?`
  ).get(referralId, teacher.id, schoolCode);
  if (!existing) {
    return res.status(404).json({ error: "Referral was not found." });
  }
  if (existing.rewardStatus !== "pending") {
    return res.status(409).json({ error: "Reviewed referrals cannot be deleted." });
  }
  await db.prepare(
    "DELETE FROM referrals WHERE id = ? AND created_by = ? AND school_code = ?"
  ).run(referralId, teacher.id, schoolCode);
  res.json({ message: "Referral deleted." });
});

app.get("/api/teacher-portal/resignations", requireAdmin, async (req, res) => {
  const teacher = await getAttendanceTeacher(req);
  if (!teacher) {
    return res.json({ teacher: null, resignations: [], today: getSchoolDate() });
  }

  const resignations = await db.prepare(
    `SELECT id, notice_date AS "noticeDate", last_working_date AS "lastWorkingDate",
            reason, notice_period_days AS "noticePeriodDays", status,
            md_status AS "mdStatus", principal_status AS "principalStatus",
            created_at AS "createdAt"
     FROM resignation_requests
     WHERE user_id = ? AND school_code = ?
     ORDER BY created_at DESC, id DESC`
  ).all(teacher.id, schoolCode);

  res.json({ teacher, resignations, today: getSchoolDate() });
});

app.post("/api/teacher-portal/resignations", requireAdmin, async (req, res) => {
  const teacher = await getAttendanceTeacher(req);
  if (!teacher) {
    return res.status(409).json({ error: "Please sign in from Teacher Login first." });
  }

  const { lastWorkingDate, reason } = req.body || {};
  if (!isValidDate(lastWorkingDate)) {
    return res.status(400).json({ error: "Choose a valid last working date." });
  }
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 1000) {
    return res.status(400).json({ error: "Enter a resignation reason (1000 characters or fewer)." });
  }

  const noticeDate = getSchoolDate();
  const noticePeriodDays = Math.floor(
    (Date.parse(`${lastWorkingDate}T00:00:00Z`) - Date.parse(`${noticeDate}T00:00:00Z`)) /
      86400000
  );
  if (noticePeriodDays < 30) {
    return res.status(400).json({ error: "Resignation requires at least 30 days' notice." });
  }

  const result = await db.prepare(
    `INSERT INTO resignation_requests
       (user_id, school_code, notice_date, last_working_date, reason,
        notice_period_days, status)
     VALUES (?, ?, ?, ?, ?, ?, 'pending_md')`
  ).run(
    teacher.id,
    schoolCode,
    noticeDate,
    lastWorkingDate,
    reason.trim(),
    noticePeriodDays
  );

  res.status(201).json({
    message: "Resignation request sent to the Managing Director.",
    id: Number(result.lastInsertRowid),
    noticePeriodDays
  });
});

app.post("/api/teacher-attendance/:id/logout", requireAdmin, async (req, res) => {
  const attendanceId = Number(req.params.id);
  if (!Number.isSafeInteger(attendanceId) || attendanceId < 1) {
    return res.status(400).json({ error: "Choose a valid attendance record." });
  }

  const record = await db.prepare(
    `SELECT attendance.id, attendance.check_out AS "checkOut"
     FROM attendance
     JOIN users ON users.id = attendance.user_id
     WHERE attendance.id = ? AND attendance.attendance_date = ?
       AND users.role = 'teacher' AND users.school_code = ? AND users.is_active = 1`
  ).get(attendanceId, getSchoolDate(), schoolCode);
  if (!record) {
    return res.status(404).json({ error: "Active teacher login was not found." });
  }
  if (record.checkOut) {
    return res.status(409).json({ error: "Teacher has already logged out." });
  }

  await db.prepare("UPDATE attendance SET check_out = ? WHERE id = ?").run(
    new Date().toISOString(),
    attendanceId
  );
  res.json({ message: "Teacher logout recorded." });
});

app.get("/api/attendance/report", requireAdmin, async (req, res) => {
  const { month, teacherId = "all" } = req.query;
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return res.status(400).json({ error: "Choose a valid report month." });
  }
  if (teacherId !== "all" && !/^\d+$/.test(String(teacherId))) {
    return res.status(400).json({ error: "Choose a valid teacher." });
  }

  const teachers = await db.prepare(
    `SELECT id, userid AS "username", name AS "fullName"
     FROM users
     WHERE role = 'teacher' AND school_code = ? AND is_active = 1
       ${teacherId === "all" ? "" : "AND id = ?"}
     ORDER BY name`
  ).all(...(teacherId === "all" ? [schoolCode] : [schoolCode, Number(teacherId)]));
  if (teacherId !== "all" && teachers.length === 0) {
    return res.status(404).json({ error: "Teacher was not found." });
  }

  const dates = getMonthDates(month);
  const workdays = dates.filter((date) => !isSunday(date));
  const firstDate = `${month}-01`;
  const lastDate = dates.at(-1) || `${month}-00`;
  const attendance = dates.length && teachers.length
    ? await db.prepare(
        `SELECT user_id AS "userId", attendance_date AS date,
                check_in AS "loginTime", check_out AS "logoutTime"
         FROM attendance
         WHERE attendance_date BETWEEN ? AND ?
           AND user_id IN (${teachers.map(() => "?").join(",")})`
      ).all(firstDate, lastDate, ...teachers.map((teacher) => teacher.id))
    : [];
  const byTeacher = new Map(teachers.map((teacher) => [teacher.id, new Map()]));
  for (const record of attendance) {
    byTeacher.get(record.userId)?.set(record.date, record);
  }

  const teacherSummary = teachers.map((teacher) => {
    const records = byTeacher.get(teacher.id);
    const presentOnWorkdays = workdays.filter((date) => records.has(date)).length;
    const presentOnSundays = dates.filter((date) => isSunday(date) && records.has(date)).length;
    const present = presentOnWorkdays + presentOnSundays;
    const absent = workdays.length - presentOnWorkdays;
    const expectedDays = workdays.length + presentOnSundays;

    return {
      name: teacher.fullName,
      teacherId: teacher.username,
      present,
      absent,
      average: expectedDays ? Math.round((present / expectedDays) * 100) : 0,
      expectedDays
    };
  });

  const dailyReport = [];
  for (const date of [...dates].reverse()) {
    const sunday = isSunday(date);
    for (const teacher of teachers) {
      const record = byTeacher.get(teacher.id).get(date);
      if (sunday && !record) continue;

      dailyReport.push({
        date,
        day: new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", {
          weekday: "short",
          timeZone: "UTC"
        }),
        teacherName: teacher.fullName,
        teacherId: teacher.username,
        loginTime: record?.loginTime || null,
        logoutTime: record?.logoutTime || null,
        status: record ? "Present" : "Absent"
      });
    }
  }

  const totalPresent = teacherSummary.reduce((total, teacher) => total + teacher.present, 0);
  const totalAbsent = teacherSummary.reduce((total, teacher) => total + teacher.absent, 0);
  const expectedDays = teacherSummary.reduce((total, teacher) => total + teacher.expectedDays, 0);

  res.json({
    month,
    totals: {
      present: totalPresent,
      absent: totalAbsent,
      average: expectedDays ? Math.round((totalPresent / expectedDays) * 100) : 0
    },
    teacherSummary: teacherSummary.map((teacher) => ({
      name: teacher.name,
      teacherId: teacher.teacherId,
      present: teacher.present,
      absent: teacher.absent,
      average: teacher.average
    })),
    dailyReport
  });
});

app.get("/api/referrals", requireAdmin, async (req, res) => {
  const referrals = await db.prepare(
    `SELECT referrals.id, referrals.referred_name AS name,
            referrals.student_name AS "studentName",
            referrals.mobile_number AS "mobileNumber",
            referrals.position AS "className", referrals.position,
            CASE WHEN referrals.area <> '' THEN referrals.area ELSE referrals.notes END AS area,
            CASE WHEN referrals.area <> '' THEN referrals.notes ELSE '' END AS notes,
            referrals.reward_amount AS "rewardAmount",
            referrals.reward_status AS "rewardStatus",
            referrals.reward_notes AS "rewardNotes",
            referrals.rewarded_at AS "rewardedAt",
            referrals.created_at AS "createdAt",
            users.userid AS "teacherId", users.name AS "teacherName"
     FROM referrals
     JOIN users ON users.id = referrals.created_by
     WHERE referrals.school_code = ?
     ORDER BY referrals.created_at DESC, referrals.id DESC`
  ).all(schoolCode);
  const summary = {
    total: referrals.length,
    pending: referrals.filter((item) => item.rewardStatus === "pending").length,
    totalRewardAmount: referrals
      .filter((item) => ["approved", "paid"].includes(item.rewardStatus))
      .reduce((sum, item) => sum + Number(item.rewardAmount || 0), 0)
  };
  res.json({ referrals, summary });
});

app.put("/api/referrals/:id/reward", requireAdmin, async (req, res) => {
  const referralId = Number(req.params.id);
  if (!Number.isSafeInteger(referralId) || referralId < 1) {
    return res.status(400).json({ error: "Choose a valid referral." });
  }
  const existing = await db.prepare(
    "SELECT id FROM referrals WHERE id = ? AND school_code = ?"
  ).get(referralId, schoolCode);
  if (!existing) {
    return res.status(404).json({ error: "Referral was not found." });
  }

  const { rewardStatus, rewardAmount, rewardNotes = "" } = req.body || {};
  if (!["pending", "approved", "paid", "rejected"].includes(rewardStatus)) {
    return res.status(400).json({ error: "Choose a valid referral status." });
  }
  const parsedAmount = Number(rewardAmount ?? 0);
  if (!Number.isSafeInteger(parsedAmount) || parsedAmount < 0) {
    return res.status(400).json({ error: "Enter a valid non-negative reward amount." });
  }
  if (typeof rewardNotes !== "string" || rewardNotes.length > 500) {
    return res.status(400).json({ error: "Reward notes must be 500 characters or fewer." });
  }
  const finalAmount = rewardStatus === "rejected" ? 0 : parsedAmount;
  await db.prepare(
    `UPDATE referrals
     SET reward_status = ?, reward_amount = ?, reward_notes = ?,
         rewarded_by = ?, rewarded_at = ?
     WHERE id = ? AND school_code = ?`
  ).run(
    rewardStatus,
    finalAmount,
    rewardNotes.trim(),
    req.session.user.id,
    new Date().toISOString(),
    referralId,
    schoolCode
  );
  res.json({ message: "Referral reward updated." });
});

app.get("/api/resignations", requireAdmin, async (req, res) => {
  const resignations = await db.prepare(
    `SELECT resignation_requests.id,
            resignation_requests.notice_date AS "noticeDate",
            resignation_requests.last_working_date AS "lastWorkingDate",
            resignation_requests.reason,
            resignation_requests.notice_period_days AS "noticePeriodDays",
            resignation_requests.status,
            resignation_requests.md_status AS "mdStatus",
            resignation_requests.principal_status AS "principalStatus",
            resignation_requests.director_status AS "directorStatus",
            resignation_requests.created_at AS "createdAt",
            users.userid AS "teacherId",
            users.name AS "teacherName"
     FROM resignation_requests
     JOIN users ON users.id = resignation_requests.user_id
     WHERE resignation_requests.school_code = ?
     ORDER BY resignation_requests.created_at DESC, resignation_requests.id DESC`
  ).all(schoolCode);
  const summary = {
    total: resignations.length,
    pending: resignations.filter((item) => item.status.startsWith("pending_")).length,
    approved: resignations.filter((item) => item.status === "approved").length
  };
  res.json({ resignations, summary });
});

app.put("/api/resignations/:id/review", requireAdmin, async (req, res) => {
  const resignationId = Number(req.params.id);
  if (!Number.isSafeInteger(resignationId) || resignationId < 1) {
    return res.status(400).json({ error: "Choose a valid resignation request." });
  }
  const existing = await db.prepare(
    "SELECT id FROM resignation_requests WHERE id = ? AND school_code = ?"
  ).get(resignationId, schoolCode);
  if (!existing) {
    return res.status(404).json({ error: "Resignation request was not found." });
  }

  const { status } = req.body || {};
  if (!["pending_md", "pending_principal", "pending_director", "approved", "rejected"].includes(status)) {
    return res.status(400).json({ error: "Choose a valid resignation status." });
  }

  const now = new Date().toISOString();
  const adminId = req.session.user.id;
  let mdStatus = null;
  let mdBy = null;
  let mdAt = null;
  let principalStatus = null;
  let principalBy = null;
  let principalAt = null;
  let directorStatus = null;
  let directorBy = null;
  let directorAt = null;

  if (status === "pending_principal") {
    mdStatus = "approved"; mdBy = adminId; mdAt = now;
  } else if (status === "pending_director") {
    mdStatus = "approved"; mdBy = adminId; mdAt = now;
    principalStatus = "approved"; principalBy = adminId; principalAt = now;
  } else if (status === "approved") {
    mdStatus = "approved"; mdBy = adminId; mdAt = now;
    principalStatus = "approved"; principalBy = adminId; principalAt = now;
    directorStatus = "approved"; directorBy = adminId; directorAt = now;
  } else if (status === "rejected") {
    mdStatus = "rejected"; mdBy = adminId; mdAt = now;
    principalStatus = "rejected"; principalBy = adminId; principalAt = now;
    directorStatus = "rejected"; directorBy = adminId; directorAt = now;
  }

  await db.prepare(
    `UPDATE resignation_requests
     SET status = ?, md_status = ?, md_by = ?, md_at = ?,
         principal_status = ?, principal_by = ?, principal_at = ?,
         director_status = ?, director_by = ?, director_at = ?
     WHERE id = ? AND school_code = ?`
  ).run(
    status,
    mdStatus, mdBy, mdAt,
    principalStatus, principalBy, principalAt,
    directorStatus, directorBy, directorAt,
    resignationId,
    schoolCode
  );
  res.json({ message: "Resignation status updated." });
});

app.get("/api/notices", requireAdmin, async (req, res) => {
  const notices = await db.prepare(
    `SELECT notices.id, notices.title, notices.message, notices.audience,
            notices.created_at AS "createdAt"
     FROM notices
     WHERE notices.school_code = ?
     ORDER BY notices.created_at DESC, notices.id DESC`
  ).all(schoolCode);

  res.json({ notices });
});

app.post("/api/notices", requireAdmin, async (req, res) => {
  const { title, message, audience } = req.body || {};
  if (!["teachers", "drivers"].includes(audience)) {
    return res.status(400).json({ error: "Choose whether this notice is for teachers or drivers." });
  }
  if (typeof title !== "string" || !title.trim() || title.trim().length > 100) {
    return res.status(400).json({ error: "Enter a title (100 characters or fewer)." });
  }
  if (typeof message !== "string" || !message.trim() || message.trim().length > 1000) {
    return res.status(400).json({ error: "Enter a message (1000 characters or fewer)." });
  }

  await db.prepare(
    `INSERT INTO notices (title, message, audience, created_by, school_code)
     VALUES (?, ?, ?, ?, ?)`
  ).run(title.trim(), message.trim(), audience, req.session.user.id, schoolCode);

  res.status(201).json({ message: "Notice published." });
});

app.delete("/api/notices/:id", requireAdmin, async (req, res) => {
  const noticeId = Number(req.params.id);
  if (!Number.isSafeInteger(noticeId) || noticeId < 1) {
    return res.status(400).json({ error: "Choose a valid notice." });
  }

  const result = await db.prepare(
    "DELETE FROM notices WHERE id = ? AND school_code = ?"
  ).run(noticeId, schoolCode);
  if (result.changes === 0) {
    return res.status(404).json({ error: "Notice was not found." });
  }

  res.json({ message: "Notice deleted." });
});

function getDashboardPathForRole(role) {
  return {
    admin: "/admin/dashboard",
    managing_director: "/admin/dashboard",
    principal: "/admin/dashboard",
    director: "/admin/dashboard",
    founder: "/founder/dashboard",
    teacher: "/teacher/dashboard",
    student: "/student/dashboard",
    driver: "/driver/dashboard"
  }[role] || "/";
}

function getLoginPathForRole(role) {
  return {
    admin: "/admin",
    managing_director: "/admin",
    principal: "/admin",
    director: "/admin",
    founder: "/founder",
    teacher: "/teacher",
    student: "/student",
    driver: "/driver"
  }[role] || "/";
}

async function isSessionActiveForRole(user, expectedRole) {
  const roleMatches = expectedRole === "admin"
    ? schoolManagementRoles.has(user?.role)
    : user?.role === expectedRole;
  if (!user || !roleMatches || user.schoolCode !== schoolCode) {
    return false;
  }
  if (expectedRole === "student") {
    const activeStudent = await db.prepare(
      `SELECT id FROM students
       WHERE id = ? AND school_code = ? AND is_active = 1`
    ).get(user.id, schoolCode);
    return Boolean(activeStudent);
  }
  if (expectedRole === "founder") {
    const allowedUser = await db.prepare(
      `SELECT id FROM users
       WHERE id = ? AND school_code = ? AND is_active = 1
         AND (role = 'founder' OR founder_access = 1)`
    ).get(user.id, schoolCode);
    return Boolean(allowedUser);
  }
  const activeUser = await db.prepare(
    `SELECT id FROM users
     WHERE id = ? AND role = ? AND school_code = ? AND is_active = 1`
  ).get(user.id, expectedRole === "admin" ? user.role : expectedRole, schoolCode);
  return Boolean(activeUser);
}

function renderForbiddenPage(currentRole) {
  const safeDashboard = getDashboardPathForRole(currentRole);
  const roleLabel = currentRole === "admin" ? "Admin" : currentRole;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Access Denied | Glorious High-Tech School</title>
    <link rel="stylesheet" href="/styles.css">
  </head>
  <body>
    <main class="login-view">
      <section class="login-card" style="text-align:center;">
        <h1>Access Denied</h1>
        <p class="muted">You are signed in as <strong>${roleLabel}</strong> and do not have permission to open this dashboard.</p>
        <a class="button button-primary" style="display:inline-flex;align-items:center;justify-content:center;text-decoration:none;" href="${safeDashboard}">Go to my dashboard</a>
      </section>
    </main>
  </body>
</html>`;
}

function requireRolePage(expectedRole) {
  return async (req, res, next) => {
    const user = req.session?.user;
    if (!user) {
      return res.redirect(getLoginPathForRole(expectedRole));
    }
    const roleMatches = expectedRole === "admin"
      ? schoolManagementRoles.has(user.role)
      : user.role === expectedRole;
    if (!roleMatches) {
      return res.status(403).send(renderForbiddenPage(user.role));
    }
    const active = await isSessionActiveForRole(user, expectedRole);
    if (!active) {
      return req.session.destroy(() => {
        res.clearCookie("connect.sid");
        res.redirect(getLoginPathForRole(expectedRole));
      });
    }
    next();
  };
}

app.get("/", async (req, res) => {
  const roleParam = typeof req.query.role === "string" ? req.query.role.toLowerCase() : "";
  if (["student", "teacher", "driver", "admin", "founder", "owner", "coaching"].includes(roleParam)) {
    return res.redirect(`/${roleParam}`);
  }
  res.sendFile(path.join(__dirname, "..", "frontend", "index.html"));
});

app.get(["/admin", "/owner"], async (req, res) => {
  if (await isSessionActiveForRole(req.session?.user, "admin")) {
    return res.redirect("/admin/dashboard");
  }
  res.sendFile(path.join(__dirname, "..", "frontend", "owner-login.html"));
});

app.get("/founder", async (req, res) => {
  if (await isSessionActiveForRole(req.session?.user, "founder")) {
    return res.redirect("/founder/dashboard");
  }
  res.sendFile(path.join(__dirname, "..", "frontend", "founder-login.html"));
});

app.get("/coaching", async (req, res) => {
  const user = req.session?.user;
  if (user?.role === "admin" && user.schoolCode === "GCC") {
    const active = await db.prepare(
      "SELECT id FROM users WHERE id = ? AND role = 'admin' AND school_code = 'GCC' AND is_active = 1"
    ).get(user.id);
    if (active) return res.redirect("/coaching/dashboard");
  }
  if (["coaching_teacher", "coaching_student"].includes(user?.role) && user.schoolCode === "GCC") {
    const active = await db.prepare("SELECT id FROM coaching_people WHERE id = ?").get(user.personId);
    if (active) return res.redirect("/coaching/dashboard");
  }
  res.sendFile(path.join(__dirname, "..", "frontend", "coaching-login.html"));
});

app.get("/teacher", async (req, res) => {
  if (await isSessionActiveForRole(req.session?.user, "teacher")) {
    return res.redirect("/teacher/dashboard");
  }
  res.sendFile(path.join(__dirname, "..", "frontend", "teacher-login.html"));
});

app.get("/student", async (req, res) => {
  if (req.query.embed === "1") {
    return requireRolePage("student")(req, res, () => {
      res.sendFile(path.join(__dirname, "..", "frontend", "student.html"));
    });
  }
  if (await isSessionActiveForRole(req.session?.user, "student")) {
    return res.redirect("/student/dashboard");
  }
  res.sendFile(path.join(__dirname, "..", "frontend", "student-login.html"));
});

app.get("/driver", async (req, res) => {
  if (req.query.embed === "1") {
    return requireRolePage("driver")(req, res, () => {
      res.sendFile(path.join(__dirname, "..", "frontend", "driver.html"));
    });
  }
  if (await isSessionActiveForRole(req.session?.user, "driver")) {
    return res.redirect("/driver/dashboard");
  }
  res.sendFile(path.join(__dirname, "..", "frontend", "driver-login.html"));
});

app.get(["/admin/dashboard", "/owner/dashboard"], requireRolePage("admin"), async (req, res) => {
  res.sendFile(path.join(__dirname, "..", "frontend", "owner-dashboard.html"));
});

app.get("/founder/dashboard", requireRolePage("founder"), async (req, res) => {
  res.sendFile(path.join(__dirname, "..", "frontend", "owner-dashboard.html"));
});

app.get("/coaching/dashboard", async (req, res) => {
  const user = req.session?.user;
  if (!user) return res.redirect("/coaching");
  if (!["admin", "coaching_teacher", "coaching_student"].includes(user.role) || user.schoolCode !== "GCC") {
    return res.status(403).send(renderForbiddenPage(user.role));
  }
  const active = user.role === "admin"
    ? await db.prepare("SELECT id FROM users WHERE id = ? AND role = 'admin' AND school_code = 'GCC' AND is_active = 1").get(user.id)
    : await db.prepare("SELECT id FROM coaching_people WHERE id = ?").get(user.personId);
  if (!active) return res.redirect("/coaching");
  res.sendFile(path.join(__dirname, "..", "frontend", "coaching.html"));
});

app.get(["/teacher/dashboard", "/mentor", "/portal/mentor", "/mentor.html"], requireRolePage("teacher"), async (req, res) => {
  res.sendFile(path.join(__dirname, "..", "frontend", "mentor.html"));
});

app.get(["/student/dashboard", "/portal/student", "/student.html"], requireRolePage("student"), async (req, res) => {
  res.sendFile(path.join(__dirname, "..", "frontend", "student.html"));
});

app.get(["/driver/dashboard", "/portal/driver", "/driver.html"], requireRolePage("driver"), async (req, res) => {
  res.sendFile(path.join(__dirname, "..", "frontend", "driver.html"));
});

app.get("/index.html", async (req, res) => {
  res.redirect("/");
});

app.get("/developer", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "frontend", "developer.html"));
});

app.use(express.static(path.join(__dirname, "..", "frontend"), {
  maxAge: "1m",
  setHeaders(res, filePath) {
    if (filePath.endsWith(".html")) {
      res.setHeader("Cache-Control", "no-store");
    }
  }
}));

app.use((error, req, res, next) => {
  console.error(error);
  const msg = String(error?.message || "");
  if (msg.includes("Connection terminated") || msg.includes("timeout")) {
    return res.status(503).json({ error: "Database connection timed out. Please refresh and try again." });
  }
  res.status(500).json({ error: "Something went wrong on the server." });
});

async function startServer() {
  await db.initialize();
  await db.prepare(
    "UPDATE login_sessions SET logged_out_at = ? WHERE logged_out_at IS NULL"
  ).run(new Date().toISOString());

  app.listen(port, () => {
    console.log(`School Management System is running at http://localhost:${port}`);
  });
}

startServer().catch((error) => {
  console.error("Could not start the school app:", error.message);
  process.exitCode = 1;
});
