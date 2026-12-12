const path = require("node:path");
const crypto = require("node:crypto");
require("dotenv").config();
const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const db = require("../database/db");

const app = express();
const port = process.env.PORT || 3000;
const schoolCode = "GHSC";

app.use(express.json());
function sessionMiddleware(name) {
  return session({
    name,
    secret: process.env.SESSION_SECRET || "change-this-demo-secret",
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
  driver: "connect.sid"
};
const sessionMiddlewares = {
  "connect.sid": sessionMiddleware("connect.sid"),
  "mentor.sid": sessionMiddleware("mentor.sid"),
  "student.sid": sessionMiddleware("student.sid"),
  "driver.sid": sessionMiddleware("driver.sid")
};
app.use((req, res, next) => {
  let sessionName = "connect.sid";
  if (req.path === "/api/login") {
    sessionName = roleLoginSessions[req.body?.role] || "connect.sid";
  } else if (req.path.startsWith("/api/mentor/")) {
    sessionName = "connect.sid";
  } else if (req.path.startsWith("/api/student/")) {
    sessionName = "connect.sid";
  } else if (req.path.startsWith("/api/driver/")) {
    sessionName = "connect.sid";
  }
  sessionMiddlewares[sessionName](req, res, next);
});

const securityChallenges = new Map();
const securityChallengeLifetime = 5 * 60 * 1000;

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

function isSunday(date) {
  return new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
}

function requireAdmin(req, res, next) {
  if (req.session.user?.role !== "admin") {
    return res.status(401).json({ error: "Please sign in as the school administrator." });
  }

  next();
}

function requireAuthenticated(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: "Please sign in to continue." });
  }
  next();
}

async function requireMentor(req, res, next) {
  if (req.session.user?.role !== "teacher" || req.session.user.schoolCode !== schoolCode) {
    return res.status(401).json({ error: "Please sign in as a teacher." });
  }
  const activeTeacher = await db.prepare(
    `SELECT id FROM users
     WHERE id = ? AND role = 'teacher' AND school_code = ? AND is_active = 1`
  ).get(req.session.user.id, schoolCode);
  if (!activeTeacher) {
    return res.status(401).json({ error: "This teacher account is no longer active." });
  }

  next();
}

async function requireStudent(req, res, next) {
  if (req.session.user?.role !== "student" || req.session.user.schoolCode !== schoolCode) {
    return res.status(401).json({ error: "Please sign in with your mobile number and password." });
  }
  const activeStudent = await db.prepare(
    `SELECT users.id FROM users
     JOIN students ON students.user_id = users.id
     WHERE users.id = ? AND users.role = 'student'
       AND users.school_code = ? AND users.is_active = 1`
  ).get(req.session.user.id, schoolCode);
  if (!activeStudent) {
    return res.status(401).json({ error: "This student account is no longer active." });
  }

  next();
}

async function requireDriver(req, res, next) {
  if (req.session.user?.role !== "driver" || req.session.user.schoolCode !== schoolCode) {
    return res.status(401).json({ error: "Please sign in as a driver." });
  }
  const activeDriver = await db.prepare(
    `SELECT id FROM users
     WHERE id = ? AND role = 'driver' AND school_code = ? AND is_active = 1`
  ).get(req.session.user.id, schoolCode);
  if (!activeDriver) {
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
    `SELECT id, username, full_name AS fullName
     FROM users WHERE id = ? AND role = 'teacher' AND school_code = ?`
  ).get(teacherId, schoolCode) || null;
}

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function endPortalSession(req, res, next, cookieName) {
  if (req.session.loginSessionId) {
    await db.prepare(
      "UPDATE login_sessions SET logged_out_at = ? WHERE id = ? AND logged_out_at IS NULL"
    ).run(new Date().toISOString(), req.session.loginSessionId);
  }

  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie(cookieName);
    res.json({ message: "Logged out." });
  });
}

function beginPortalSession(req, res, next, user, responseKey) {
  req.session.regenerate(async (sessionError) => {
    if (sessionError) return next(sessionError);

    try {
      const loggedInAt = new Date().toISOString();
      const result = await db.prepare(
        `INSERT INTO login_sessions (user_id, school_code, role, logged_in_at)
         VALUES (?, ?, ?, ?)`
      ).run(user.id, user.school_code, user.role, loggedInAt);
      const sessionUser = {
        id: user.id,
        username: user.username,
        fullName: user.full_name,
        role: user.role,
        schoolCode: user.school_code,
        phone: user.phone
      };
      req.session.user = sessionUser;
      req.session.loginSessionId = Number(result.lastInsertRowid);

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

app.post("/api/login", async (req, res, next) => {
  const { role, username, password, challengeId, securityCode } = req.body || {};
  const normalizedUsername = typeof username === "string" ? username.trim() : "";
  const normalizedMobile = typeof password === "string" ? password.trim() : "";
  if (!["owner", "teacher", "student", "driver"].includes(role)) {
    return res.status(400).json({ error: "Choose Owner, Teacher, Student, or Driver." });
  }
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(normalizedUsername)) {
    return res.status(400).json({ error: "Enter a valid ID for the selected role." });
  }
  if (!/^[6-9]\d{9}$/.test(normalizedMobile)) {
    return res.status(400).json({ error: "Enter your registered 10-digit mobile number in the password field." });
  }
  if (!verifySecurityChallenge(challengeId, securityCode)) {
    return res.status(400).json({ error: "Security code is incorrect or expired. Please try a new code." });
  }

  let user;
  if (role === "owner") {
    user = await db.prepare(
      `SELECT * FROM users
       WHERE username = ? AND role = 'admin' AND school_code = ? AND is_active = 1`
    ).get(normalizedUsername, schoolCode);
    if (!user || (user.phone && user.phone !== normalizedMobile)) {
      return res.status(401).json({ error: "Mobile number or password is incorrect." });
    }
    if (!user.phone) {
      if (!bcrypt.compareSync(normalizedMobile, user.password_hash)) {
        return res.status(401).json({ error: "Owner account is not set up for mobile-number login." });
      }
      await db.prepare("UPDATE users SET phone = ?, password_hash = ? WHERE id = ? AND phone = ''")
        .run(normalizedMobile, bcrypt.hashSync(normalizedMobile, 10), user.id);
      user.phone = normalizedMobile;
    }
  } else {
    const userQuery = role === "student"
      ? `SELECT users.*, students.student_id, students.roll_number, students.class_number
         FROM users
         JOIN students ON students.user_id = users.id
         WHERE users.phone = ? AND users.role = 'student'
           AND students.student_id = ? AND users.school_code = ? AND users.is_active = 1`
      : `SELECT * FROM users
         WHERE phone = ? AND role = ? AND username = ? AND school_code = ? AND is_active = 1`;
    const matches = role === "student"
      ? await db.prepare(userQuery).all(normalizedMobile, normalizedUsername, schoolCode)
      : await db.prepare(userQuery).all(normalizedMobile, role, normalizedUsername, schoolCode);
    if (matches.length !== 1) {
      return res.status(401).json({ error: "Mobile number or password is incorrect." });
    }
    user = matches[0];
  }

  if (role === "teacher") {
    await db.prepare(
      `INSERT INTO attendance (user_id, attendance_date, check_in, status)
       VALUES (?, ?, ?, 'Present')
       ON CONFLICT (user_id, attendance_date) DO NOTHING`
    ).run(user.id, getSchoolDate(), new Date().toISOString());
  }

  beginPortalSession(req, res, next, user, "user");
});

app.get("/api/me", requireAuthenticated, async (req, res) => {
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
  res.json({ message: "Owner mobile number saved.", phone: normalizedMobile });
});

app.post("/api/logout", requireAdmin, async (req, res, next) => {
  if (req.session.loginSessionId) {
    await db.prepare(
      "UPDATE login_sessions SET logged_out_at = ? WHERE id = ? AND logged_out_at IS NULL"
    ).run(new Date().toISOString(), req.session.loginSessionId);
  }

  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie("connect.sid");
    res.json({ message: "Logged out." });
  });
});

app.get("/api/dashboard", requireAdmin, async (req, res) => {
  const teacherCount = await db.prepare(
    "SELECT COUNT(*) AS count FROM users WHERE role = 'teacher' AND school_code = ? AND is_active = 1"
  ).get(schoolCode).count;
  const today = getSchoolDate();
  const presentCount = await db.prepare(
    `SELECT COUNT(DISTINCT attendance.user_id) AS count
     FROM attendance
     JOIN users ON users.id = attendance.user_id
     WHERE attendance.attendance_date = ? AND users.role = 'teacher'
       AND users.school_code = ? AND users.is_active = 1`
  ).get(today, schoolCode).count;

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
    `SELECT id, username, full_name AS fullName, subject,
            class_teacher AS classTeacher, phone, salary
     FROM users
     WHERE role = 'teacher' AND school_code = ? AND is_active = 1
     ORDER BY username`
  ).all(schoolCode);

  res.json({ teachers });
});

app.post("/api/teachers", requireAdmin, async (req, res) => {
  const {
    fullName,
    username,
    subject,
    classTeacher,
    phone,
    salary
  } = req.body || {};
  const normalizedName = typeof fullName === "string" ? fullName.trim() : "";
  const normalizedId = typeof username === "string" ? username.trim() : "";
  const normalizedSubject = typeof subject === "string" ? subject.trim() : "";
  const normalizedClass = typeof classTeacher === "string" ? classTeacher.trim() : "";
  const normalizedPhone = String(phone || "").trim();
  const normalizedSalary = Number(salary);

  if (!normalizedName || normalizedName.length > 100) {
    return res.status(400).json({ error: "Enter a teacher name (100 characters or fewer)." });
  }
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(normalizedId)) {
    return res.status(400).json({ error: "School ID can use letters, numbers, - or _." });
  }
  if (!normalizedSubject || normalizedSubject.length > 100 || !normalizedClass || normalizedClass.length > 20) {
    return res.status(400).json({ error: "Enter the subject and class teacher details." });
  }
  if (!/^[6-9]\d{9}$/.test(normalizedPhone)) {
    return res.status(400).json({ error: "Enter a valid 10-digit phone number." });
  }
  const phoneInUse = await db.prepare(
    `SELECT id FROM users
     WHERE phone = ? AND role = 'teacher' AND school_code = ? AND is_active = 1`
  ).get(normalizedPhone, schoolCode);
  if (phoneInUse) {
    return res.status(409).json({ error: "This phone number is already used by another teacher." });
  }
  if (!Number.isSafeInteger(normalizedSalary) || normalizedSalary < 0) {
    return res.status(400).json({ error: "Enter a valid non-negative salary." });
  }

  const existingTeacher = await db.prepare(
    "SELECT id FROM users WHERE username = ? AND school_code = ? AND is_active = 1"
  ).get(normalizedId, schoolCode);
  if (existingTeacher) {
    return res.status(409).json({ error: "This School ID is already in use." });
  }

  const passwordHash = bcrypt.hashSync(normalizedPhone, 10);
  await db.prepare(
    `INSERT INTO users
     (username, password_hash, full_name, role, school_code, subject, class_teacher, phone, salary)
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

  res.status(201).json({ message: "Teacher added." });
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
    `SELECT id, username AS driverId, full_name AS fullName, phone
     FROM users
     WHERE role = 'driver' AND school_code = ? AND is_active = 1
     ORDER BY full_name`
  ).all(schoolCode);
  res.json({ drivers });
});

app.post("/api/drivers", requireAdmin, async (req, res) => {
  const { driverId, fullName, mobile } = req.body || {};
  const normalizedDriverId = typeof driverId === "string" ? driverId.trim() : "";
  const normalizedName = typeof fullName === "string" ? fullName.trim() : "";
  const normalizedMobile = typeof mobile === "string" ? mobile.trim() : "";
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(normalizedDriverId)) {
    return res.status(400).json({ error: "Driver ID can use letters, numbers, - or _." });
  }
  if (!normalizedName || normalizedName.length > 100) {
    return res.status(400).json({ error: "Enter the driver's name (100 characters or fewer)." });
  }
  if (!/^[6-9]\d{9}$/.test(normalizedMobile)) {
    return res.status(400).json({ error: "Enter a valid 10-digit mobile number." });
  }
  const existingDriver = await db.prepare(
    "SELECT id, is_active FROM users WHERE phone = ? AND role = 'driver' AND school_code = ?"
  ).get(normalizedMobile, schoolCode);
  if (existingDriver?.is_active) {
    return res.status(409).json({ error: "A driver account already uses this mobile number." });
  }

  const usernameOwner = await db.prepare(
    "SELECT id FROM users WHERE username = ? AND school_code = ?"
  ).get(normalizedDriverId, schoolCode);
  if (usernameOwner && usernameOwner.id !== existingDriver?.id) {
    return res.status(409).json({ error: "Could not create a unique driver account for this mobile number." });
  }
  const passwordHash = bcrypt.hashSync(normalizedMobile, 10);
  if (existingDriver) {
    await db.prepare(
      `UPDATE users
       SET username = ?, full_name = ?, password_hash = ?, is_active = 1
       WHERE id = ?`
    ).run(normalizedDriverId, normalizedName, passwordHash, existingDriver.id);
  } else {
    await db.prepare(
      `INSERT INTO users (username, password_hash, full_name, role, school_code, phone)
       VALUES (?, ?, ?, 'driver', ?, ?)`
    ).run(normalizedDriverId, passwordHash, normalizedName, schoolCode, normalizedMobile);
  }
  res.status(201).json({ message: "Driver account added." });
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
    `UPDATE login_sessions SET logged_out_at = ?
     WHERE user_id = ? AND logged_out_at IS NULL`
  ).run(new Date().toISOString(), driverId);
  res.json({ message: "Driver account deactivated." });
});

async function getNextStudentIdentifiers(classNumber) {
  const usedStudentIds = new Set((await db.prepare(
    `SELECT student_id AS identifier FROM students WHERE school_code = ?
     UNION
     SELECT username AS identifier FROM users WHERE school_code = ?`
  ).all(schoolCode, schoolCode)).map((row) => row.identifier));
  let studentSequence = 1;
  let studentId;
  do {
    studentId = `STU${String(studentSequence).padStart(3, "0")}`;
    studentSequence += 1;
  } while (usedStudentIds.has(studentId));

  const usedRollNumbers = new Set((await db.prepare(
    `SELECT roll_number FROM students
     WHERE class_number = ? AND school_code = ?`
  ).all(classNumber, schoolCode))
    .map((row) => Number(row.roll_number))
    .filter((rollNumber) => Number.isSafeInteger(rollNumber) && rollNumber > 0));
  let rollNumber = 1;
  while (usedRollNumbers.has(rollNumber)) rollNumber += 1;

  return { studentId, rollNumber: String(rollNumber) };
}

async function createStudentAccount({ studentId, rollNumber, firstName, mobile, classNumber }) {
  const passwordHash = bcrypt.hashSync(mobile, 10);
  const user = await db.prepare(
    `INSERT INTO users (username, password_hash, full_name, role, school_code, phone)
     VALUES (?, ?, ?, 'student', ?, ?)`
  ).run(studentId, passwordHash, firstName, schoolCode, mobile);
  await db.prepare(
    `INSERT INTO students (user_id, student_id, roll_number, class_number, school_code)
     VALUES (?, ?, ?, ?, ?)`
  ).run(Number(user.lastInsertRowid), studentId, rollNumber, classNumber, schoolCode);
  return Number(user.lastInsertRowid);
}

app.get("/api/mentors", requireAdmin, async (req, res) => {
  const mentors = await db.prepare(
    `SELECT teacher_mentors.id, teacher_mentors.class_number AS classNumber,
            users.username AS teacherId, users.full_name AS teacherName,
            COUNT(students.user_id) AS studentCount
     FROM teacher_mentors
     JOIN users ON users.id = teacher_mentors.teacher_user_id
     LEFT JOIN students
       ON students.class_number = teacher_mentors.class_number
       AND students.school_code = teacher_mentors.school_code
     WHERE teacher_mentors.school_code = ? AND users.is_active = 1
     GROUP BY teacher_mentors.id, teacher_mentors.class_number,
              users.username, users.full_name
     ORDER BY teacher_mentors.class_number`
  ).all(schoolCode);

  res.json({ mentors });
});

app.get("/api/mentors/:classNumber/students", requireAdmin, async (req, res) => {
  const classNumber = Number(req.params.classNumber);
  if (!Number.isSafeInteger(classNumber) || classNumber < 1 || classNumber > 10) {
    return res.status(400).json({ error: "Choose a class from Class 1 to Class 10." });
  }
  const mentor = await db.prepare(
    `SELECT users.username AS teacherId, users.full_name AS teacherName
     FROM teacher_mentors
     JOIN users ON users.id = teacher_mentors.teacher_user_id
     WHERE teacher_mentors.class_number = ? AND teacher_mentors.school_code = ?
       AND users.is_active = 1`
  ).get(classNumber, schoolCode);
  if (!mentor) {
    return res.status(404).json({ error: "Assign an active teacher to this class first." });
  }
  const students = await db.prepare(
    `SELECT users.full_name AS firstName, students.student_id AS studentId,
            students.roll_number AS rollNumber
     FROM students
     JOIN users ON users.id = students.user_id
     WHERE students.class_number = ? AND students.school_code = ?
       AND users.role = 'student' AND users.is_active = 1
     ORDER BY students.roll_number`
  ).all(classNumber, schoolCode);
  res.json({
    classNumber,
    mentor,
    students,
    ...await getNextStudentIdentifiers(classNumber)
  });
});

app.post("/api/mentors", requireAdmin, async (req, res) => {
  const { teacherId, classNumber } = req.body || {};
  const normalizedTeacherId = typeof teacherId === "string" ? teacherId.trim() : "";
  const normalizedClassNumber = Number(classNumber);

  if (!/^[A-Za-z0-9_-]{1,30}$/.test(normalizedTeacherId)) {
    return res.status(400).json({ error: "Select a valid Teacher ID." });
  }
  if (!Number.isSafeInteger(normalizedClassNumber) || normalizedClassNumber < 1 || normalizedClassNumber > 10) {
    return res.status(400).json({ error: "Select a class from Class 1 to Class 10." });
  }

  const teacher = await db.prepare(
    `SELECT id FROM users
     WHERE username = ? AND role = 'teacher' AND school_code = ? AND is_active = 1`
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
      ? `Class ${normalizedClassNumber} mentor assignment updated.`
      : `Teacher assigned as Class ${normalizedClassNumber} mentor.`
  });
});

app.post("/api/mentors/:classNumber/students", requireAdmin, async (req, res) => {
  const classNumber = Number(req.params.classNumber);
  const firstName = typeof req.body?.firstName === "string" ? req.body.firstName.trim() : "";
  const mobile = typeof req.body?.mobile === "string" ? req.body.mobile.trim() : "";
  if (!Number.isSafeInteger(classNumber) || classNumber < 1 || classNumber > 10) {
    return res.status(400).json({ error: "Choose a class from Class 1 to Class 10." });
  }
  if (!firstName || firstName.length > 100) {
    return res.status(400).json({ error: "Enter the student's name (100 characters or fewer)." });
  }
  if (!/^[6-9]\d{9}$/.test(mobile)) {
    return res.status(400).json({ error: "Enter the student's valid 10-digit mobile number." });
  }
  const mentor = await db.prepare(
    `SELECT id FROM teacher_mentors
     WHERE class_number = ? AND school_code = ?`
  ).get(classNumber, schoolCode);
  if (!mentor) {
    return res.status(404).json({ error: "Assign a teacher to this class first." });
  }
  const duplicateMobile = await db.prepare(
    `SELECT id FROM users
     WHERE phone = ? AND role = 'student' AND school_code = ? AND is_active = 1`
  ).get(mobile, schoolCode);
  if (duplicateMobile) {
    return res.status(409).json({ error: "This mobile number is already used by another student account." });
  }

  let student;
  try {
    student = await db.transaction(async () => {
      const identifiers = await getNextStudentIdentifiers(classNumber);
      const userId = await createStudentAccount({
        ...identifiers,
        firstName,
        mobile,
        classNumber
      });
      return { ...identifiers, firstName, userId };
    })();
  } catch (error) {
    if (error.code === "23505" || error.code?.startsWith("SQLITE_CONSTRAINT")) {
      return res.status(409).json({ error: "The generated Student ID or roll number is already in use. Try again." });
    }
    throw error;
  }
  res.status(201).json({
    message: `Student added to Class ${classNumber}.`,
    student,
    ...await getNextStudentIdentifiers(classNumber)
  });
});

app.post("/api/mentor/login", async (req, res) => {
  res.status(410).json({ error: "Use the role login page to sign in." });
});

app.get("/api/mentor/me", requireMentor, async (req, res) => {
  const teacher = await db.prepare(
    `SELECT username AS teacherId, full_name AS fullName
     FROM users WHERE id = ? AND school_code = ? AND role = 'teacher'`
  ).get(req.session.user.id, schoolCode);
  res.json({ teacher, today: getSchoolDate() });
});

app.get("/api/mentor/attendance/my", requireMentor, async (req, res) => {
  const month = req.query.month === undefined
    ? getSchoolDate().slice(0, 7)
    : req.query.month;
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return res.status(400).json({ error: "Choose a valid attendance month." });
  }

  const today = getSchoolDate();
  const dates = getMonthDates(month);
  const lastDate = dates.at(-1) || `${month}-00`;
  const records = dates.length
    ? await db.prepare(
        `SELECT attendance_date AS date, check_in AS checkIn,
                check_out AS checkOut, status
         FROM attendance
         WHERE user_id = ? AND attendance_date BETWEEN ? AND ?
         ORDER BY attendance_date DESC`
      ).all(req.session.user.id, `${month}-01`, lastDate)
    : [];
  const todayRecord = await db.prepare(
    `SELECT attendance_date AS date, check_in AS checkIn,
            check_out AS checkOut, status
     FROM attendance
     WHERE user_id = ? AND attendance_date = ?`
  ).get(req.session.user.id, today) || null;

  res.json({ today, todayRecord, records });
});

app.post("/api/mentor/attendance/check-in", requireMentor, async (req, res) => {
  const today = getSchoolDate();
  const existing = await db.prepare(
    `SELECT check_out AS checkOut FROM attendance
     WHERE user_id = ? AND attendance_date = ?`
  ).get(req.session.user.id, today);
  if (existing) {
    return res.status(409).json({
      error: existing.checkOut
        ? "Today's attendance has already been completed."
        : "You have already checked in today."
    });
  }

  const checkIn = new Date().toISOString();
  await db.prepare(
    `INSERT INTO attendance (user_id, attendance_date, check_in, status)
     VALUES (?, ?, ?, 'Present')`
  ).run(req.session.user.id, today, checkIn);
  res.status(201).json({ message: "Check-in recorded.", checkIn });
});

app.post("/api/mentor/attendance/check-out", requireMentor, async (req, res) => {
  const today = getSchoolDate();
  const existing = await db.prepare(
    `SELECT check_out AS checkOut FROM attendance
     WHERE user_id = ? AND attendance_date = ?`
  ).get(req.session.user.id, today);
  if (!existing) {
    return res.status(409).json({ error: "Check in before checking out." });
  }
  if (existing.checkOut) {
    return res.status(409).json({ error: "You have already checked out today." });
  }

  const checkOut = new Date().toISOString();
  await db.prepare(
    `UPDATE attendance SET check_out = ?
     WHERE user_id = ? AND attendance_date = ? AND check_out IS NULL`
  ).run(checkOut, req.session.user.id, today);
  res.json({ message: "Check-out recorded.", checkOut });
});

app.get("/api/mentor/leave-requests", requireMentor, async (req, res) => {
  const requests = await db.prepare(
    `SELECT id, from_date AS fromDate, to_date AS toDate, reason, status,
            md_status AS mdStatus, principal_status AS principalStatus,
            created_at AS createdAt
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
    return res.status(400).json({ error: "Leave ki valid from aur to date choose karein." });
  }
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 1000) {
    return res.status(400).json({ error: "Leave ka reason likhein (1000 characters tak)." });
  }
  const result = await db.prepare(
    `INSERT INTO leave_requests (user_id, school_code, from_date, to_date, reason, status)
     VALUES (?, ?, ?, ?, ?, 'pending_md')`
  ).run(req.session.user.id, schoolCode, fromDate, toDate, reason.trim());
  res.status(201).json({
    message: "Leave request Managing Director ko bhej di gayi hai.",
    id: Number(result.lastInsertRowid),
    status: "pending_md"
  });
});

app.get("/api/mentor/referrals", requireMentor, async (req, res) => {
  const referrals = await db.prepare(
    `SELECT id, referred_name AS name, mobile_number AS mobileNumber,
            position, notes, created_at AS createdAt
     FROM referrals
     WHERE created_by = ? AND school_code = ?
     ORDER BY created_at DESC, id DESC`
  ).all(req.session.user.id, schoolCode);
  res.json({ referrals });
});

app.post("/api/mentor/referrals", requireMentor, async (req, res) => {
  const { name, mobileNumber, position, notes = "" } = req.body || {};
  if (typeof name !== "string" || !name.trim() || name.trim().length > 100) {
    return res.status(400).json({ error: "Referred person's name is required." });
  }
  if (typeof mobileNumber !== "string" || !/^[6-9]\d{9}$/.test(mobileNumber)) {
    return res.status(400).json({ error: "Enter a valid 10-digit mobile number." });
  }
  if (typeof position !== "string" || !position.trim() || position.trim().length > 100) {
    return res.status(400).json({ error: "Enter the referred person's position." });
  }
  if (typeof notes !== "string" || notes.length > 1000) {
    return res.status(400).json({ error: "Referral details must be 1000 characters or fewer." });
  }
  const result = await db.prepare(
    `INSERT INTO referrals
       (created_by, school_code, referred_name, mobile_number, position, notes)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(req.session.user.id, schoolCode, name.trim(), mobileNumber, position.trim(), notes.trim());
  res.status(201).json({ message: "Referral submitted.", id: Number(result.lastInsertRowid) });
});

app.get("/api/mentor/resignations", requireMentor, async (req, res) => {
  const resignations = await db.prepare(
    `SELECT id, notice_date AS noticeDate, last_working_date AS lastWorkingDate,
            reason, notice_period_days AS noticePeriodDays, status,
            md_status AS mdStatus, principal_status AS principalStatus,
            created_at AS createdAt
     FROM resignation_requests
     WHERE user_id = ? AND school_code = ?
     ORDER BY created_at DESC, id DESC`
  ).all(req.session.user.id, schoolCode);
  res.json({ resignations, today: getSchoolDate() });
});

app.post("/api/mentor/resignations", requireMentor, async (req, res) => {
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
    req.session.user.id,
    schoolCode,
    noticeDate,
    lastWorkingDate,
    reason.trim(),
    noticePeriodDays
  );
  res.status(201).json({
    message: "Resignation request Managing Director ko bhej di gayi hai.",
    id: Number(result.lastInsertRowid),
    noticePeriodDays
  });
});

app.post("/api/mentor/logout", requireMentor, async (req, res, next) => {
  await endPortalSession(req, res, next, "connect.sid");
});

app.get("/api/mentor/classes", requireMentor, async (req, res) => {
  const classes = await db.prepare(
    `SELECT teacher_mentors.class_number AS classNumber,
            COUNT(students.user_id) AS studentCount
     FROM teacher_mentors
     LEFT JOIN students
       ON students.class_number = teacher_mentors.class_number
       AND students.school_code = teacher_mentors.school_code
     WHERE teacher_mentors.teacher_user_id = ? AND teacher_mentors.school_code = ?
     GROUP BY teacher_mentors.class_number
     ORDER BY teacher_mentors.class_number`
  ).all(req.session.user.id, schoolCode);

  res.json({ classes, today: getSchoolDate() });
});

app.post("/api/mentor/students", requireMentor, async (req, res) => {
  const { firstName, studentId, rollNumber, mobile, classNumber } = req.body || {};
  const normalizedName = typeof firstName === "string" ? firstName.trim() : "";
  const normalizedStudentId = typeof studentId === "string" ? studentId.trim() : "";
  const normalizedRollNumber = typeof rollNumber === "string" ? rollNumber.trim() : "";
  const normalizedMobile = typeof mobile === "string" ? mobile.trim() : "";
  const normalizedClassNumber = Number(classNumber);

  if (!normalizedName || normalizedName.length > 100) {
    return res.status(400).json({ error: "Enter the student's first name (100 characters or fewer)." });
  }
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(normalizedStudentId)) {
    return res.status(400).json({ error: "Student ID can use letters, numbers, - or _." });
  }
  if (!/^[A-Za-z0-9_-]{1,20}$/.test(normalizedRollNumber)) {
    return res.status(400).json({ error: "Roll number can use letters, numbers, - or _." });
  }
  if (!/^[6-9]\d{9}$/.test(normalizedMobile)) {
    return res.status(400).json({ error: "Enter the student's valid 10-digit mobile number." });
  }
  if (!Number.isSafeInteger(normalizedClassNumber) || normalizedClassNumber < 1 || normalizedClassNumber > 10) {
    return res.status(400).json({ error: "Select a class from Class 1 to Class 10." });
  }

  const assignment = await db.prepare(
    `SELECT id FROM teacher_mentors
     WHERE teacher_user_id = ? AND class_number = ? AND school_code = ?`
  ).get(req.session.user.id, normalizedClassNumber, schoolCode);
  if (!assignment) {
    return res.status(403).json({ error: "You can only add students to your assigned class." });
  }

  const duplicateStudentId = await db.prepare(
    "SELECT user_id FROM students WHERE student_id = ? AND school_code = ?"
  ).get(normalizedStudentId, schoolCode);
  const duplicateUserId = await db.prepare(
    "SELECT id FROM users WHERE username = ? AND school_code = ?"
  ).get(normalizedStudentId, schoolCode);
  if (duplicateStudentId || duplicateUserId) {
    return res.status(409).json({ error: "This Student ID is already in use." });
  }
  const duplicateRollNumber = await db.prepare(
    `SELECT user_id FROM students
     WHERE roll_number = ? AND class_number = ? AND school_code = ?`
  ).get(normalizedRollNumber, normalizedClassNumber, schoolCode);
  if (duplicateRollNumber) {
    return res.status(409).json({ error: "This roll number is already in use in this class." });
  }
  const duplicateMobile = await db.prepare(
    "SELECT id FROM users WHERE phone = ? AND role = 'student' AND school_code = ? AND is_active = 1"
  ).get(normalizedMobile, schoolCode);
  if (duplicateMobile) {
    return res.status(409).json({ error: "This mobile number is already used by another student account." });
  }

  const addStudent = db.transaction(async () => {
    await createStudentAccount({
      studentId: normalizedStudentId,
      rollNumber: normalizedRollNumber,
      firstName: normalizedName,
      mobile: normalizedMobile,
      classNumber: normalizedClassNumber
    });
  });

  try {
    await addStudent();
  } catch (error) {
    if (error.code === "23505" || error.code?.startsWith("SQLITE_CONSTRAINT")) {
      return res.status(409).json({ error: "Student ID or roll number is already in use." });
    }
    throw error;
  }

  res.status(201).json({ message: `Student added to Class ${normalizedClassNumber}.` });
});

app.get("/api/mentor/classes/:classNumber/students", requireMentor, async (req, res) => {
  const classNumber = Number(req.params.classNumber);
  if (!Number.isSafeInteger(classNumber) || classNumber < 1 || classNumber > 10) {
    return res.status(400).json({ error: "Choose a class from Class 1 to Class 10." });
  }

  const assignment = await db.prepare(
    `SELECT id FROM teacher_mentors
     WHERE teacher_user_id = ? AND class_number = ? AND school_code = ?`
  ).get(req.session.user.id, classNumber, schoolCode);
  if (!assignment) {
    return res.status(403).json({ error: "You can only view your assigned class." });
  }

  const today = getSchoolDate();
  const students = await db.prepare(
    `SELECT users.id AS userId, users.full_name AS firstName, users.phone AS mobile,
            students.student_id AS studentId, students.roll_number AS rollNumber,
            student_attendance.status AS attendanceStatus
     FROM students
     JOIN users ON users.id = students.user_id
     LEFT JOIN student_attendance
       ON student_attendance.student_user_id = students.user_id
       AND student_attendance.attendance_date = ?
     WHERE students.class_number = ? AND students.school_code = ?
       AND users.is_active = 1
     ORDER BY students.roll_number`
  ).all(today, classNumber, schoolCode);

  res.json({ classNumber, today, students });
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
    `SELECT students.user_id
     FROM students
     JOIN teacher_mentors
       ON teacher_mentors.class_number = students.class_number
       AND teacher_mentors.school_code = students.school_code
     WHERE students.user_id = ? AND students.school_code = ?
       AND teacher_mentors.teacher_user_id = ?`
  ).get(studentUserId, schoolCode, req.session.user.id);
  if (!student) {
    return res.status(404).json({ error: "Student was not found in your assigned classes." });
  }
  const phoneInUse = await db.prepare(
    `SELECT id FROM users
     WHERE phone = ? AND role = 'student' AND school_code = ?
       AND is_active = 1 AND id != ?`
  ).get(mobile, schoolCode, studentUserId);
  if (phoneInUse) {
    return res.status(409).json({ error: "This mobile number is already used by another student." });
  }
  await db.prepare("UPDATE users SET phone = ?, password_hash = ? WHERE id = ?")
    .run(mobile, bcrypt.hashSync(mobile, 10), studentUserId);
  res.json({ message: "Student mobile number saved." });
});

app.post("/api/mentor/attendance", requireMentor, async (req, res) => {
  const { classNumber, records } = req.body || {};
  const normalizedClassNumber = Number(classNumber);
  if (!Number.isSafeInteger(normalizedClassNumber) || normalizedClassNumber < 1 || normalizedClassNumber > 10) {
    return res.status(400).json({ error: "Choose a class from Class 1 to Class 10." });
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

  const assignment = await db.prepare(
    `SELECT id FROM teacher_mentors
     WHERE teacher_user_id = ? AND class_number = ? AND school_code = ?`
  ).get(req.session.user.id, normalizedClassNumber, schoolCode);
  if (!assignment) {
    return res.status(403).json({ error: "You can only mark attendance for your assigned class." });
  }

  const placeholders = normalizedRecords.map(() => "?").join(",");
  const assignedStudents = await db.prepare(
    `SELECT user_id FROM students
     WHERE class_number = ? AND school_code = ? AND user_id IN (${placeholders})`
  ).all(normalizedClassNumber, schoolCode, ...normalizedRecords.map((record) => record.studentUserId));
  if (assignedStudents.length !== normalizedRecords.length) {
    return res.status(400).json({ error: "One or more students are not in your assigned class." });
  }

  const today = getSchoolDate();
  const saveAttendance = db.transaction(async () => {
    const saveRecord = await db.prepare(
      `INSERT INTO student_attendance
         (student_user_id, attendance_date, status, marked_by)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (student_user_id, attendance_date) DO UPDATE SET
         status = excluded.status,
         marked_by = excluded.marked_by`
    );
    for (const record of normalizedRecords) {
      await saveRecord.run(record.studentUserId, today, record.status, req.session.user.id);
    }
  });
  await saveAttendance();

  res.json({ message: `Class ${normalizedClassNumber} attendance saved for ${today}.`, today });
});

app.post("/api/student/login", async (req, res) => {
  res.status(410).json({ error: "Use the role login page to sign in." });
});

app.get("/api/student/me", requireStudent, async (req, res) => {
  const student = await db.prepare(
    `SELECT users.full_name AS firstName, students.student_id AS studentId,
            students.roll_number AS rollNumber, students.class_number AS classNumber
     FROM students
     JOIN users ON users.id = students.user_id
     WHERE students.user_id = ? AND students.school_code = ?`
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
  const month = req.query.month === undefined
    ? getSchoolDate().slice(0, 7)
    : req.query.month;
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return res.status(400).json({ error: "Choose a valid attendance month." });
  }

  const firstDate = `${month}-01`;
  const lastDate = `${month}-31`;
  const records = month > getSchoolDate().slice(0, 7)
    ? []
    : await db.prepare(
        `SELECT attendance_date AS date, status
         FROM student_attendance
         WHERE student_user_id = ? AND attendance_date BETWEEN ? AND ?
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

app.get("/api/driver/me", requireDriver, async (req, res) => {
  res.json({ driver: req.session.user });
});

app.get("/api/driver/notices", requireDriver, async (req, res) => {
  const notices = await db.prepare(
    `SELECT id, title, message, created_at AS createdAt
     FROM notices
     WHERE school_code = ? AND audience = 'all'
     ORDER BY created_at DESC, id DESC`
  ).all(schoolCode);
  res.json({ notices });
});

app.post("/api/driver/logout", requireDriver, async (req, res, next) => {
  await endPortalSession(req, res, next, "connect.sid");
});

app.get("/api/teacher-attendance/active", requireAdmin, async (req, res) => {
  const sessions = await db.prepare(
    `SELECT attendance.id, users.username AS teacherId,
            users.full_name AS teacherName, attendance.check_in AS checkIn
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
    return res.status(400).json({ error: "School ID aur password enter karein." });
  }

  const teacher = await db.prepare(
    `SELECT * FROM users
     WHERE username = ? AND role = 'teacher' AND school_code = ? AND is_active = 1`
  ).get(teacherId.trim(), schoolCode);
  if (!teacher || !bcrypt.compareSync(password, teacher.password_hash)) {
    return res.status(401).json({ error: "School ID ya password galat hai." });
  }

  const today = getSchoolDate();
  const existingAttendance = await db.prepare(
    "SELECT id, check_out AS checkOut FROM attendance WHERE user_id = ? AND attendance_date = ?"
  ).get(teacher.id, today);
  if (existingAttendance) {
    return res.status(409).json({
      error: existingAttendance.checkOut
        ? "Aaj ka login aur logout record pehle se complete hai."
        : "Teacher pehle se login hai."
    });
  }

  const checkIn = new Date().toISOString();
  const result = await db.prepare(
    `INSERT INTO attendance (user_id, attendance_date, check_in, status)
     VALUES (?, ?, ?, 'Present')`
  ).run(teacher.id, today, checkIn);
  req.session.attendanceTeacherId = teacher.id;

  res.status(201).json({
    message: "Teacher login recorded.",
    checkIn,
    attendanceId: Number(result.lastInsertRowid),
    teacher: {
      id: teacher.id,
      username: teacher.username,
      fullName: teacher.full_name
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
    `SELECT id, username, full_name AS fullName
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
        `SELECT attendance_date AS date, check_in AS loginTime,
                check_out AS logoutTime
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
      username: teacher.username,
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
    `SELECT id, from_date AS fromDate, to_date AS toDate, reason, status,
            md_status AS mdStatus, principal_status AS principalStatus,
            created_at AS createdAt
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
    return res.status(409).json({ error: "Pehle Teacher Login mein sign in karein." });
  }

  const { fromDate, toDate, reason } = req.body || {};
  if (!isValidDate(fromDate) || !isValidDate(toDate) || fromDate > toDate) {
    return res.status(400).json({ error: "Leave ki valid from aur to date choose karein." });
  }
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 1000) {
    return res.status(400).json({ error: "Leave ka reason likhein (1000 characters tak)." });
  }

  const result = await db.prepare(
    `INSERT INTO leave_requests (user_id, school_code, from_date, to_date, reason, status)
     VALUES (?, ?, ?, ?, ?, 'pending_md')`
  ).run(teacher.id, schoolCode, fromDate, toDate, reason.trim());

  res.status(201).json({
    message: "Leave request Managing Director ko bhej di gayi hai.",
    id: Number(result.lastInsertRowid),
    status: "pending_md"
  });
});

app.get("/api/teacher-portal/referrals", requireAdmin, async (req, res) => {
  const teacher = await getAttendanceTeacher(req);
  if (!teacher) return res.json({ teacher: null, referrals: [] });

  const referrals = await db.prepare(
    `SELECT id, referred_name AS name, mobile_number AS mobileNumber,
            position, notes, created_at AS createdAt
     FROM referrals
     WHERE created_by = ? AND school_code = ?
     ORDER BY created_at DESC, id DESC`
  ).all(teacher.id, schoolCode);

  res.json({ teacher, referrals });
});

app.post("/api/teacher-portal/referrals", requireAdmin, async (req, res) => {
  const teacher = await getAttendanceTeacher(req);
  if (!teacher) {
    return res.status(409).json({ error: "Pehle Teacher Login mein sign in karein." });
  }

  const { name, mobileNumber, position, notes = "" } = req.body || {};
  if (typeof name !== "string" || !name.trim() || name.trim().length > 100) {
    return res.status(400).json({ error: "Referred person ka naam likhein." });
  }
  if (typeof mobileNumber !== "string" || !/^[6-9]\d{9}$/.test(mobileNumber)) {
    return res.status(400).json({ error: "Valid 10-digit mobile number enter karein." });
  }
  if (typeof position !== "string" || !position.trim() || position.trim().length > 100) {
    return res.status(400).json({ error: "Referred person ki position likhein." });
  }
  if (typeof notes !== "string" || notes.length > 1000) {
    return res.status(400).json({ error: "Referral details 1000 characters se kam honi chahiye." });
  }

  const result = await db.prepare(
    `INSERT INTO referrals
       (created_by, school_code, referred_name, mobile_number, position, notes)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(teacher.id, schoolCode, name.trim(), mobileNumber, position.trim(), notes.trim());

  res.status(201).json({
    message: "Referral submit ho gaya.",
    id: Number(result.lastInsertRowid)
  });
});

app.get("/api/teacher-portal/resignations", requireAdmin, async (req, res) => {
  const teacher = await getAttendanceTeacher(req);
  if (!teacher) {
    return res.json({ teacher: null, resignations: [], today: getSchoolDate() });
  }

  const resignations = await db.prepare(
    `SELECT id, notice_date AS noticeDate, last_working_date AS lastWorkingDate,
            reason, notice_period_days AS noticePeriodDays, status,
            md_status AS mdStatus, principal_status AS principalStatus,
            created_at AS createdAt
     FROM resignation_requests
     WHERE user_id = ? AND school_code = ?
     ORDER BY created_at DESC, id DESC`
  ).all(teacher.id, schoolCode);

  res.json({ teacher, resignations, today: getSchoolDate() });
});

app.post("/api/teacher-portal/resignations", requireAdmin, async (req, res) => {
  const teacher = await getAttendanceTeacher(req);
  if (!teacher) {
    return res.status(409).json({ error: "Pehle Teacher Login mein sign in karein." });
  }

  const { lastWorkingDate, reason } = req.body || {};
  if (!isValidDate(lastWorkingDate)) {
    return res.status(400).json({ error: "Valid last working date choose karein." });
  }
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 1000) {
    return res.status(400).json({ error: "Resignation ka reason likhein (1000 characters tak)." });
  }

  const noticeDate = getSchoolDate();
  const noticePeriodDays = Math.floor(
    (Date.parse(`${lastWorkingDate}T00:00:00Z`) - Date.parse(`${noticeDate}T00:00:00Z`)) /
      86400000
  );
  if (noticePeriodDays < 30) {
    return res.status(400).json({ error: "Resignation ke liye kam se kam 30 din ka notice period zaroori hai." });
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
    message: "Resignation request Managing Director ko bhej di gayi hai.",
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
    `SELECT attendance.id, attendance.check_out AS checkOut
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
    `SELECT id, username, full_name AS fullName
     FROM users
     WHERE role = 'teacher' AND school_code = ? AND is_active = 1
       ${teacherId === "all" ? "" : "AND id = ?"}
     ORDER BY full_name`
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
        `SELECT user_id AS userId, attendance_date AS date,
                check_in AS loginTime, check_out AS logoutTime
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

app.get("/api/notices", requireAdmin, async (req, res) => {
  const notices = await db.prepare(
    `SELECT notices.id, notices.title, notices.message,
            notices.created_at AS createdAt
     FROM notices
     WHERE notices.school_code = ?
     ORDER BY notices.created_at DESC, notices.id DESC`
  ).all(schoolCode);

  res.json({ notices });
});

app.post("/api/notices", requireAdmin, async (req, res) => {
  const { title, message } = req.body || {};
  if (typeof title !== "string" || !title.trim() || title.trim().length > 100) {
    return res.status(400).json({ error: "Enter a title (100 characters or fewer)." });
  }
  if (typeof message !== "string" || !message.trim() || message.trim().length > 1000) {
    return res.status(400).json({ error: "Enter a message (1000 characters or fewer)." });
  }

  await db.prepare(
    `INSERT INTO notices (title, message, audience, created_by, school_code)
     VALUES (?, ?, 'all', ?, ?)`
  ).run(title.trim(), message.trim(), req.session.user.id, schoolCode);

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

app.get("/student", async (req, res) => {
  res.sendFile(path.join(__dirname, "..", "frontend", "student.html"));
});

app.get("/mentor", async (req, res) => {
  res.sendFile(path.join(__dirname, "..", "frontend", "mentor.html"));
});

app.get("/driver", async (req, res) => {
  res.sendFile(path.join(__dirname, "..", "frontend", "driver.html"));
});

app.use(express.static(path.join(__dirname, "..", "frontend")));

app.use((error, req, res, next) => {
  console.error(error);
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
