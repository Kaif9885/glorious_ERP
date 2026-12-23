import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { apiRequest } from "../api/client";
import { colors, ui } from "../theme";
import { MonthSelector, PortalShell, StatusPill } from "../components/PortalShell";
import { currentMonthString, formatClassLabel, formatDate } from "../utils/format";

const NAV_ITEMS = [
  { key: "attendance", label: "My Attendance", icon: "calendar-outline" },
  { key: "notices", label: "Notices", icon: "megaphone-outline" },
  { key: "profile", label: "View Profile", icon: "person-outline" }
];

export default function StudentDashboard({ onLogout }) {
  const [activePage, setActivePage] = useState("attendance");
  const [student, setStudent] = useState(null);
  const [month, setMonth] = useState(currentMonthString());
  const [attendance, setAttendance] = useState({ records: [], summary: { present: 0, absent: 0, marked: 0 } });
  const [notices, setNotices] = useState([]);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const loadAll = useCallback(async (selectedMonth = month) => {
    setError("");
    try {
      const [meData, attData, noticeData] = await Promise.all([
        apiRequest("/api/student/me"),
        apiRequest(`/api/student/attendance?month=${encodeURIComponent(selectedMonth)}`),
        apiRequest("/api/student/notices")
      ]);
      setStudent(meData.student);
      setAttendance(attData);
      setNotices(noticeData.notices || []);
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        onLogout();
        return;
      }
      setError(err.message);
    }
  }, [month, onLogout]);

  useEffect(() => {
    loadAll(month);
  }, [month, loadAll]);

  async function onRefresh() {
    setRefreshing(true);
    await loadAll(month);
    setRefreshing(false);
  }

  async function handleLogout() {
    try {
      await apiRequest("/api/student/logout", { method: "POST" });
    } catch {
      // Clear local session regardless
    }
    onLogout();
  }

  return (
    <PortalShell
      title={activePage === "attendance" ? "My Attendance" : activePage === "notices" ? "Notices" : "My Profile"}
      subtitle={student ? `${student.firstName} (${student.studentId})` : "Student"}
      navItems={NAV_ITEMS}
      activeKey={activePage}
      onSelect={setActivePage}
      onLogout={handleLogout}
    >
      <ScrollView
        contentContainerStyle={ui.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
      >
        {error ? <Text style={ui.errorBanner}>{error}</Text> : null}

        {activePage === "attendance" ? (
          <>
            <View style={ui.statGrid}>
              <View style={ui.statCard}>
                <Text style={ui.statValue}>{attendance.summary.present}</Text>
                <Text style={ui.statLabel}>Present</Text>
              </View>
              <View style={ui.statCard}>
                <Text style={ui.statValue}>{attendance.summary.absent}</Text>
                <Text style={ui.statLabel}>Absent</Text>
              </View>
              <View style={ui.statCard}>
                <Text style={ui.statValue}>{attendance.summary.marked}</Text>
                <Text style={ui.statLabel}>Days marked</Text>
              </View>
            </View>

            <MonthSelector month={month} onChange={setMonth} />

            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Attendance History</Text>
              {attendance.records.length ? (
                attendance.records.map((rec) => (
                  <View key={rec.date} style={[ui.subCard, ui.rowBetween]}>
                    <Text style={styles.rowDate}>{formatDate(rec.date)}</Text>
                    <StatusPill
                      label={rec.status}
                      tone={rec.status === "Present" ? "success" : "danger"}
                    />
                  </View>
                ))
              ) : (
                <Text style={ui.muted}>No attendance marked for this month yet.</Text>
              )}
            </View>
          </>
        ) : null}

        {activePage === "notices" ? (
          <View style={{ gap: 10 }}>
            <Text style={ui.pageTitle}>School Notices</Text>
            {notices.length ? (
              notices.map((n) => (
                <View key={n.id} style={ui.card}>
                  <View style={ui.rowBetween}>
                    <Text style={[ui.sectionTitle, { flex: 1 }]}>{n.title}</Text>
                    <Text style={ui.muted}>{formatDate(n.createdAt)}</Text>
                  </View>
                  <Text style={styles.noticeBody}>{n.message}</Text>
                </View>
              ))
            ) : (
              <View style={ui.card}>
                <Text style={ui.muted}>No notices have been published yet.</Text>
              </View>
            )}
          </View>
        ) : null}

        {activePage === "profile" && student ? (
          <View style={{ gap: 12 }}>
            <Text style={ui.pageTitle}>My Profile</Text>
            <View style={ui.card}>
              {[
                ["Full Name", student.firstName],
                ["Student ID", student.studentId],
                ["Roll Number", student.rollNumber],
                ["Class", student.classNumber === null || student.classNumber === undefined ? "—" : formatClassLabel(student.classNumber)],
                ["Mobile Number", student.phone || "Not set"],
                ["Class Mentor", student.mentorName || "Not assigned"],
                ["School Code", student.schoolCode || "—"],
                ["Joined On", formatDate(student.createdAt)]
              ].map(([label, value]) => (
                <View key={label} style={ui.subCard}>
                  <Text style={styles.detailLabel}>{label}</Text>
                  <Text style={styles.detailValue}>{value}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </PortalShell>
  );
}

const styles = StyleSheet.create({
  rowDate: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: "600"
  },
  noticeBody: {
    color: "#d0dad4",
    fontSize: 13,
    lineHeight: 19
  },
  detailLabel: {
    color: colors.muted,
    fontSize: 11
  },
  detailValue: {
    color: colors.heading,
    fontSize: 14,
    fontWeight: "700"
  }
});
