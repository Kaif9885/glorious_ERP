CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'founder', 'principal', 'student', 'driver')),
  school_code TEXT NOT NULL DEFAULT 'GHSC' CHECK (school_code IN ('GCC', 'GHSC')),
  subject TEXT NOT NULL DEFAULT '',
  class_teacher TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  salary INTEGER NOT NULL DEFAULT 0 CHECK (salary >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  UNIQUE (username, school_code)
);

CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  attendance_date TEXT NOT NULL,
  check_in TEXT NOT NULL,
  check_out TEXT,
  status TEXT NOT NULL DEFAULT 'Present',
  UNIQUE (user_id, attendance_date)
);

CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  audience TEXT NOT NULL CHECK (audience IN ('all', 'teachers')),
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  school_code TEXT NOT NULL DEFAULT 'GHSC' CHECK (school_code IN ('GCC', 'GHSC'))
);

CREATE TABLE IF NOT EXISTS login_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  school_code TEXT NOT NULL CHECK (school_code IN ('GCC', 'GHSC')),
  role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'founder', 'principal', 'student', 'driver')),
  logged_in_at TEXT NOT NULL,
  logged_out_at TEXT
);

CREATE TABLE IF NOT EXISTS leave_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  school_code TEXT NOT NULL CHECK (school_code IN ('GCC', 'GHSC')),
  from_date TEXT NOT NULL,
  to_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_md'
    CHECK (status IN ('pending_md', 'pending_principal', 'approved', 'rejected')),
  md_status TEXT,
  md_by INTEGER REFERENCES users(id),
  md_at TEXT,
  principal_status TEXT,
  principal_by INTEGER REFERENCES users(id),
  principal_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS resignation_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  school_code TEXT NOT NULL CHECK (school_code IN ('GCC', 'GHSC')),
  notice_date TEXT NOT NULL,
  last_working_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  notice_period_days INTEGER NOT NULL DEFAULT 30,
  status TEXT NOT NULL DEFAULT 'pending_md'
    CHECK (status IN ('pending_md', 'pending_principal', 'approved', 'rejected')),
  md_status TEXT,
  md_by INTEGER REFERENCES users(id),
  md_at TEXT,
  principal_status TEXT,
  principal_by INTEGER REFERENCES users(id),
  principal_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS referrals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_by INTEGER NOT NULL REFERENCES users(id),
  school_code TEXT NOT NULL CHECK (school_code IN ('GCC', 'GHSC')),
  referred_name TEXT NOT NULL,
  mobile_number TEXT NOT NULL,
  position TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS teacher_mentors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_user_id INTEGER NOT NULL REFERENCES users(id),
  class_number INTEGER NOT NULL CHECK (class_number BETWEEN 1 AND 10),
  school_code TEXT NOT NULL DEFAULT 'GHSC' CHECK (school_code IN ('GCC', 'GHSC')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (school_code, class_number)
);

CREATE TABLE IF NOT EXISTS students (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  student_id TEXT NOT NULL,
  roll_number TEXT NOT NULL,
  class_number INTEGER NOT NULL CHECK (class_number BETWEEN 1 AND 10),
  school_code TEXT NOT NULL DEFAULT 'GHSC' CHECK (school_code IN ('GCC', 'GHSC')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (school_code, student_id),
  UNIQUE (school_code, class_number, roll_number)
);

CREATE TABLE IF NOT EXISTS student_attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_user_id INTEGER NOT NULL REFERENCES students(user_id),
  attendance_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Present', 'Absent')),
  marked_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (student_user_id, attendance_date)
);
