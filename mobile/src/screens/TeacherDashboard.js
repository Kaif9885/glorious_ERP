import React, { useCallback, useEffect, useState } from "react";
import * as Location from "expo-location";
import {
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { apiRequest } from "../api/client";
import {
  AppModal,
  MonthSelector,
  PortalShell,
  StatusPill
} from "../components/PortalShell";
import { colors, ui } from "../theme";
import {
  addDaysToDate,
  currentMonthString,
  formatApprovalStep,
  formatClassLabel,
  formatDate,
  formatDateTime,
  formatDuration,
  formatRequestStatus,
  formatSalary,
  formatTime
} from "../utils/format";

const NAV_ITEMS = [
  { key: "hdr-att", label: "Teacher", groupHeader: true },
  { key: "checkin", label: "Teacher Check-in", icon: "location-outline", indent: true },
  { key: "my-attendance", label: "My Attendance", icon: "calendar-outline", indent: true },
  { key: "leave", label: "Leave", icon: "document-text-outline", indent: true },
  { key: "referral", label: "Referral", icon: "heart-outline", indent: true },
  { key: "resignation", label: "Resign App", icon: "create-outline", indent: true },
  { key: "hdr-student", label: "Student", groupHeader: true },
  { key: "mentor-student-list", label: "Student List", icon: "people-outline", indent: true },
  { key: "mentor-add-attendance", label: "Add Attendance", icon: "checkmark-done-outline", indent: true },
  { key: "mentor-student-attendance", label: "Student Attendance", icon: "calendar-outline", indent: true },
  { key: "hdr-school", label: "School", groupHeader: true },
  { key: "notices", label: "Notices", icon: "megaphone-outline" },
  { key: "profile", label: "View Profile", icon: "person-circle-outline" }
];

async function getCurrentGpsLocation() {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== "granted") {
    throw new Error("Location permission is required. Please allow GPS access and try again.");
  }
  const pos = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High
  });
  return {
    latitude: pos.coords.latitude,
    longitude: pos.coords.longitude,
    accuracy: pos.coords.accuracy
  };
}

function toneForRequest(status) {
  if (status === "approved" || status === "paid") return "success";
  if (status === "rejected") return "danger";
  return "warning";
}

export default function TeacherDashboard({ user, onLogout }) {
  const [activeKey, setActiveKey] = useState("checkin");
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [teacher, setTeacher] = useState(null);
  const [today, setToday] = useState("");
  const [month, setMonth] = useState(currentMonthString());
  const [attendanceData, setAttendanceData] = useState({ todayRecord: null, records: [] });

  const [leaveData, setLeaveData] = useState({
    requests: [],
    summary: { approved: 0, pending: 0, rejected: 0 }
  });
  const [leaveModalVisible, setLeaveModalVisible] = useState(false);
  const [leaveForm, setLeaveForm] = useState({ fromDate: "", toDate: "", reason: "" });

  const [referralData, setReferralData] = useState({
    referrals: [],
    summary: { total: 0, rewardedCount: 0, totalRewardAmount: 0 }
  });
  const [referralModalVisible, setReferralModalVisible] = useState(false);
  const [editingReferralId, setEditingReferralId] = useState(null);
  const [referralForm, setReferralForm] = useState({
    name: "",
    studentName: "",
    className: "",
    mobileNumber: "",
    area: "",
    notes: ""
  });

  const [resignations, setResignations] = useState([]);
  const [resignModalVisible, setResignModalVisible] = useState(false);
  const [editingResignId, setEditingResignId] = useState(null);
  const [resignForm, setResignForm] = useState({ lastWorkingDate: "", reason: "" });

  const [classes, setClasses] = useState([]);
  const [selectedClass, setSelectedClass] = useState(null);
  const [historyMonth, setHistoryMonth] = useState(currentMonthString());
  const [historyStudentId, setHistoryStudentId] = useState("all");
  const [mentorHistory, setMentorHistory] = useState({
    students: [],
    summary: [],
    records: [],
    totals: { present: 0, absent: 0, marked: 0 }
  });
  const [students, setStudents] = useState([]);
  const [attendanceMap, setAttendanceMap] = useState({});
  const [addStudentVisible, setAddStudentVisible] = useState(false);
  const [editingStudentUserId, setEditingStudentUserId] = useState(null);
  const [studentSearch, setStudentSearch] = useState("");
  const [studentForm, setStudentForm] = useState({
    firstName: "",
    studentId: "",
    rollNumber: "",
    mobile: ""
  });

  const [notices, setNotices] = useState([]);

  const showBanner = (text, tone = "info") => setMessage({ text, tone });

  const handleLogoutPress = async () => {
    try {
      await apiRequest("/api/mentor/logout", { method: "POST" });
    } catch {
      // Clear local session regardless
    }
    onLogout();
  };

  const loadCore = useCallback(async () => {
    try {
      const [meRes, attRes, leaveRes, refRes, resRes, clsRes, noticeRes] = await Promise.all([
        apiRequest("/api/mentor/me"),
        apiRequest(`/api/mentor/attendance/my?month=${month}`),
        apiRequest("/api/mentor/leave-requests"),
        apiRequest("/api/mentor/referrals"),
        apiRequest("/api/mentor/resignations"),
        apiRequest("/api/mentor/classes"),
        apiRequest("/api/mentor/notices")
      ]);
      const resolvedToday = meRes.today || attRes.today || "";
      setTeacher(meRes.teacher);
      setToday(resolvedToday);
      if (resolvedToday) {
        setLeaveForm((prev) =>
          prev.fromDate || prev.toDate
            ? prev
            : { ...prev, fromDate: resolvedToday, toDate: resolvedToday }
        );
      }
      setAttendanceData({
        todayRecord: attRes.todayRecord || null,
        records: attRes.records || []
      });
      setLeaveData({
        requests: leaveRes.requests || [],
        summary: leaveRes.summary || { approved: 0, pending: 0, rejected: 0 }
      });
      setReferralData({
        referrals: refRes.referrals || [],
        summary: refRes.summary || { total: 0, rewardedCount: 0, totalRewardAmount: 0 }
      });
      setResignations(resRes.resignations || []);
      const classList = clsRes.classes || [];
      setClasses(classList);
      setSelectedClass((prev) => {
        if (prev && classList.some((c) => c.classNumber === prev)) return prev;
        return classList[0]?.classNumber ?? null;
      });
      setNotices(noticeRes.notices || []);
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        onLogout();
        return;
      }
      showBanner(err.message, "error");
    }
  }, [month, onLogout]);

  const loadAttendanceOnly = useCallback(async (targetMonth) => {
    try {
      const res = await apiRequest(`/api/mentor/attendance/my?month=${targetMonth}`);
      setAttendanceData({
        todayRecord: res.todayRecord || null,
        records: res.records || []
      });
    } catch (err) {
      showBanner(err.message, "error");
    }
  }, []);

  const loadClassStudents = useCallback(async (classNumber) => {
    if (!classNumber) {
      setStudents([]);
      setAttendanceMap({});
      return;
    }
    try {
      const res = await apiRequest(`/api/mentor/classes/${classNumber}/students`);
      const list = res.students || [];
      setStudents(list);
      const nextMap = {};
      list.forEach((item) => {
        nextMap[item.userId] = item.attendanceStatus === "Present" ? "Present" : "Absent";
      });
      setAttendanceMap(nextMap);
    } catch (err) {
      showBanner(err.message, "error");
    }
  }, []);

  const loadClassHistory = useCallback(
    async (classNumber, targetMonth = historyMonth, targetStudentId = historyStudentId) => {
      if (!classNumber) {
        setMentorHistory({
          students: [],
          summary: [],
          records: [],
          totals: { present: 0, absent: 0, marked: 0 }
        });
        return;
      }
      try {
        const res = await apiRequest(
          `/api/mentor/classes/${classNumber}/attendance-history?month=${targetMonth}&studentUserId=${targetStudentId}`
        );
        setMentorHistory({
          students: res.students || [],
          summary: res.summary || [],
          records: res.records || [],
          totals: res.totals || { present: 0, absent: 0, marked: 0 }
        });
      } catch (err) {
        showBanner(err.message, "error");
      }
    },
    [historyMonth, historyStudentId]
  );

  useEffect(() => {
    loadCore();
  }, [loadCore]);

  useEffect(() => {
    if (selectedClass) {
      loadClassStudents(selectedClass);
      loadClassHistory(selectedClass, historyMonth, historyStudentId);
    }
  }, [selectedClass, historyMonth, historyStudentId, loadClassStudents, loadClassHistory]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadCore();
      if (selectedClass) {
        await Promise.all([
          loadClassStudents(selectedClass),
          loadClassHistory(selectedClass, historyMonth, historyStudentId)
        ]);
      }
    } finally {
      setRefreshing(false);
    }
  }, [loadCore, loadClassStudents, loadClassHistory, selectedClass, historyMonth, historyStudentId]);

  const handleCheckInOut = async (action) => {
    setBusy(true);
    setMessage(null);
    try {
      const location = await getCurrentGpsLocation();
      const res = await apiRequest(`/api/mentor/attendance/${action}`, {
        method: "POST",
        body: JSON.stringify({ location })
      });
      showBanner(res.message || "Attendance updated.", "success");
      await loadAttendanceOnly(month);
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitLeave = async () => {
    if (!leaveForm.fromDate || !leaveForm.toDate || !leaveForm.reason.trim()) {
      showBanner("Please enter from date, to date, and leave reason.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest("/api/mentor/leave-requests", {
        method: "POST",
        body: JSON.stringify({
          fromDate: leaveForm.fromDate.trim(),
          toDate: leaveForm.toDate.trim(),
          reason: leaveForm.reason.trim()
        })
      });
      setLeaveForm({ fromDate: today || "", toDate: today || "", reason: "" });
      setLeaveModalVisible(false);
      showBanner(res.message || "Leave request submitted.", "success");
      await loadCore();
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const openReferralModal = (item = null) => {
    if (item) {
      setEditingReferralId(item.id);
      setReferralForm({
        name: item.name || "",
        studentName: item.studentName || "",
        className: item.className || item.position || "",
        mobileNumber: item.mobileNumber || "",
        area: item.area || "",
        notes: item.notes || ""
      });
    } else {
      setEditingReferralId(null);
      setReferralForm({ name: "", studentName: "", className: "", mobileNumber: "", area: "", notes: "" });
    }
    setReferralModalVisible(true);
  };

  const handleSaveReferral = async () => {
    setBusy(true);
    try {
      const path = editingReferralId
        ? `/api/mentor/referrals/${editingReferralId}`
        : "/api/mentor/referrals";
      const method = editingReferralId ? "PUT" : "POST";
      const res = await apiRequest(path, {
        method,
        body: JSON.stringify({
          name: referralForm.name.trim(),
          studentName: referralForm.studentName.trim(),
          className: referralForm.className.trim(),
          mobileNumber: referralForm.mobileNumber.trim(),
          area: referralForm.area.trim(),
          notes: referralForm.notes.trim()
        })
      });
      setReferralModalVisible(false);
      showBanner(res.message || "Referral saved.", "success");
      await loadCore();
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteReferral = (id) => {
    Alert.alert("Delete referral", "Remove this pending referral?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            const res = await apiRequest(`/api/mentor/referrals/${id}`, { method: "DELETE" });
            showBanner(res.message || "Referral deleted.", "success");
            await loadCore();
          } catch (err) {
            showBanner(err.message, "error");
          }
        }
      }
    ]);
  };

  const openResignModal = (item = null) => {
    if (item) {
      setEditingResignId(item.id);
      setResignForm({
        lastWorkingDate: item.lastWorkingDate || "",
        reason: item.reason || ""
      });
    } else {
      setEditingResignId(null);
      setResignForm({
        lastWorkingDate: today ? addDaysToDate(today, 30) : "",
        reason: ""
      });
    }
    setResignModalVisible(true);
  };

  const handleSaveResignation = async () => {
    setBusy(true);
    try {
      const path = editingResignId
        ? `/api/mentor/resignations/${editingResignId}`
        : "/api/mentor/resignations";
      const method = editingResignId ? "PUT" : "POST";
      const res = await apiRequest(path, {
        method,
        body: JSON.stringify({
          lastWorkingDate: resignForm.lastWorkingDate.trim(),
          reason: resignForm.reason.trim()
        })
      });
      setResignModalVisible(false);
      showBanner(res.message || "Resignation saved.", "success");
      await loadCore();
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteResignation = (id) => {
    Alert.alert("Cancel resignation", "Delete this pending resignation request?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            const res = await apiRequest(`/api/mentor/resignations/${id}`, {
              method: "DELETE"
            });
            showBanner(res.message || "Resignation deleted.", "success");
            await loadCore();
          } catch (err) {
            showBanner(err.message, "error");
          }
        }
      }
    ]);
  };

  const openStudentModal = (student = null) => {
    if (student) {
      setEditingStudentUserId(student.userId);
      setStudentForm({
        firstName: student.firstName || "",
        rollNumber: student.rollNumber || "",
        mobile: student.mobile || "",
        area: student.area || ""
      });
    } else {
      setEditingStudentUserId(null);
      setStudentForm({ firstName: "", rollNumber: "", mobile: "", area: "" });
    }
    setAddStudentVisible(true);
  };

  const handleSaveStudent = async () => {
    if (!selectedClass) return;
    setBusy(true);
    try {
      const path = editingStudentUserId
        ? `/api/mentor/students/${editingStudentUserId}`
        : "/api/mentor/students";
      const method = editingStudentUserId ? "PUT" : "POST";
      const res = await apiRequest(path, {
        method,
        body: JSON.stringify({
          firstName: studentForm.firstName.trim(),
          rollNumber: studentForm.rollNumber.trim(),
          mobile: studentForm.mobile.trim(),
          area: (studentForm.area || "").trim(),
          classNumber: selectedClass
        })
      });
      setAddStudentVisible(false);
      setEditingStudentUserId(null);
      setStudentForm({ firstName: "", rollNumber: "", mobile: "", area: "" });
      const msg = res.temporaryPassword
        ? `${res.message} Student ID: ${res.studentId} · Password: ${res.temporaryPassword}`
        : res.message || "Student saved.";
      showBanner(msg, "success");
      await Promise.all([loadCore(), loadClassStudents(selectedClass)]);
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStudentAttendance = async () => {
    if (!selectedClass || students.length === 0) return;
    setBusy(true);
    try {
      const records = students.map((student) => ({
        studentUserId: student.userId,
        status: attendanceMap[student.userId] || "Present"
      }));
      const res = await apiRequest("/api/mentor/attendance", {
        method: "POST",
        body: JSON.stringify({ classNumber: selectedClass, records })
      });
      showBanner(res.message || "Student attendance saved.", "success");
      await Promise.all([
        loadClassStudents(selectedClass),
        loadClassHistory(selectedClass, historyMonth, historyStudentId)
      ]);
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const currentNav = NAV_ITEMS.find((item) => item.key === activeKey);
  const todayRec = attendanceData.todayRecord;
  const checkedIn = Boolean(todayRec?.checkIn);
  const checkedOut = Boolean(todayRec?.checkOut);

  return (
    <PortalShell
      title={currentNav?.label || "Teacher Dashboard"}
      subtitle={teacher?.fullName || user?.fullName || "Teacher Portal"}
      navItems={NAV_ITEMS}
      activeKey={activeKey}
      onSelect={(key) => {
        setMessage(null);
        setActiveKey(key);
      }}
      onLogout={handleLogoutPress}
    >
      <ScrollView
        contentContainerStyle={ui.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.gold}
          />
        }
      >
      {message ? (
        <Text style={message.tone === "error" ? ui.errorBanner : ui.successBanner}>
          {message.text}
        </Text>
      ) : null}

      {activeKey === "checkin" && (
        <View style={ui.card}>
          <Text style={ui.pageTitle}>Today's Teacher Check-in</Text>
          <Text style={ui.muted}>
            Date: {formatDate(today)} • GPS location check is verified at check-in and check-out.
          </Text>

          <View style={ui.statGrid}>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{formatTime(todayRec?.checkIn)}</Text>
              <Text style={ui.statLabel}>Check in</Text>
            </View>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{formatTime(todayRec?.checkOut)}</Text>
              <Text style={ui.statLabel}>Check out</Text>
            </View>
          </View>

          <View style={ui.rowBetween}>
            <Text style={ui.muted}>
              Duration: {formatDuration(todayRec?.checkIn, todayRec?.checkOut)}
            </Text>
            <StatusPill
              label={checkedOut ? "Completed" : checkedIn ? "Checked in" : "Not checked in"}
              tone={checkedOut ? "success" : checkedIn ? "warning" : "danger"}
            />
          </View>

          <View style={styles.btnRow}>
            <TouchableOpacity
              style={[ui.primaryButton, styles.flex1, (busy || checkedIn) && styles.disabled]}
              disabled={busy || checkedIn}
              onPress={() => handleCheckInOut("check-in")}
            >
              <Text style={ui.primaryButtonText}>
                {busy && !checkedIn ? "Checking GPS..." : "Check In"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                ui.secondaryButton,
                styles.flex1,
                (busy || !checkedIn || checkedOut) && styles.disabled
              ]}
              disabled={busy || !checkedIn || checkedOut}
              onPress={() => handleCheckInOut("check-out")}
            >
              <Text style={ui.secondaryButtonText}>Check Out</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {activeKey === "my-attendance" && (
        <View style={styles.stack}>
          <MonthSelector
            month={month}
            onChange={(next) => {
              setMonth(next);
              loadAttendanceOnly(next);
            }}
          />
          <View style={ui.statGrid}>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{attendanceData.records.length}</Text>
              <Text style={ui.statLabel}>Present Days</Text>
            </View>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>
                {attendanceData.records.filter((r) => r.checkOut).length}
              </Text>
              <Text style={ui.statLabel}>Completed Days</Text>
            </View>
          </View>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Attendance Log</Text>
            {attendanceData.records.length === 0 ? (
              <Text style={ui.muted}>No attendance records for this month.</Text>
            ) : (
              attendanceData.records.map((rec) => (
                <View key={rec.date} style={ui.subCard}>
                  <View style={ui.rowBetween}>
                    <Text style={styles.rowTitle}>{formatDate(rec.date)}</Text>
                    <StatusPill label={rec.status || "Present"} tone="success" />
                  </View>
                  <Text style={ui.muted}>
                    In: {formatTime(rec.checkIn)} • Out: {formatTime(rec.checkOut)} •{" "}
                    {formatDuration(rec.checkIn, rec.checkOut)}
                  </Text>
                </View>
              ))
            )}
          </View>
        </View>
      )}

      {activeKey === "leave" && (
        <View style={styles.stack}>
          <View style={ui.statGrid}>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{leaveData.summary.approved}</Text>
              <Text style={ui.statLabel}>Approved</Text>
            </View>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{leaveData.summary.pending}</Text>
              <Text style={ui.statLabel}>Pending</Text>
            </View>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{leaveData.summary.rejected}</Text>
              <Text style={ui.statLabel}>Rejected</Text>
            </View>
          </View>

          <TouchableOpacity
            style={ui.primaryButton}
            onPress={() => {
              setLeaveForm((prev) => ({
                fromDate: prev.fromDate || today || "",
                toDate: prev.toDate || today || "",
                reason: ""
              }));
              setLeaveModalVisible(true);
            }}
          >
            <Text style={ui.primaryButtonText}>+ Apply Leave</Text>
          </TouchableOpacity>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Leave History</Text>
            {leaveData.requests.length === 0 ? (
              <Text style={ui.muted}>No leave requests submitted yet.</Text>
            ) : (
              leaveData.requests.map((item) => (
                <View key={item.id} style={ui.subCard}>
                  <View style={ui.rowBetween}>
                    <Text style={styles.rowTitle}>
                      {formatDate(item.fromDate)} - {formatDate(item.toDate)}
                    </Text>
                    <StatusPill
                      label={formatRequestStatus(item.status)}
                      tone={toneForRequest(item.status)}
                    />
                  </View>
                  <Text style={ui.muted}>{item.reason}</Text>
                  <Text style={ui.muted}>
                    MD: {formatApprovalStep(item.mdStatus)} • Principal:{" "}
                    {formatApprovalStep(item.principalStatus)}
                  </Text>
                </View>
              ))
            )}
          </View>
        </View>
      )}

      {activeKey === "referral" && (
        <View style={styles.stack}>
          <View style={ui.statGrid}>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{referralData.summary.total}</Text>
              <Text style={ui.statLabel}>Referrals</Text>
            </View>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{referralData.summary.rewardedCount}</Text>
              <Text style={ui.statLabel}>Rewarded</Text>
            </View>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>
                {formatSalary(referralData.summary.totalRewardAmount)}
              </Text>
              <Text style={ui.statLabel}>Earned</Text>
            </View>
          </View>

          <TouchableOpacity
            style={ui.primaryButton}
            onPress={() => openReferralModal(null)}
          >
            <Text style={ui.primaryButtonText}>+ Add Referral</Text>
          </TouchableOpacity>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>My Referrals</Text>
            {referralData.referrals.length === 0 ? (
              <Text style={ui.muted}>No referrals added yet.</Text>
            ) : (
              referralData.referrals.map((item) => (
                <View key={item.id} style={ui.subCard}>
                  <View style={ui.rowBetween}>
                    <Text style={styles.rowTitle}>{item.name}</Text>
                    <StatusPill
                      label={formatRequestStatus(item.rewardStatus)}
                      tone={toneForRequest(item.rewardStatus)}
                    />
                  </View>
                  <Text style={ui.muted}>
                    Student: {item.studentName || "-"} • Class: {item.className || item.position || "-"}
                  </Text>
                  <Text style={ui.muted}>
                    Mobile: {item.mobileNumber} • Area: {item.area || "-"}
                  </Text>
                  <Text style={ui.muted}>
                    Reward: {formatSalary(item.rewardAmount)}
                    {item.rewardNotes ? ` • ${item.rewardNotes}` : ""}
                  </Text>
                  {item.notes ? <Text style={ui.muted}>Notes: {item.notes}</Text> : null}
                  {item.rewardStatus === "pending" ? (
                    <View style={ui.rowWrap}>
                      <TouchableOpacity
                        style={ui.secondaryButton}
                        onPress={() => openReferralModal(item)}
                      >
                        <Text style={ui.secondaryButtonText}>Edit</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.dangerButton}
                        onPress={() => handleDeleteReferral(item.id)}
                      >
                        <Text style={ui.dangerButtonText}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>
              ))
            )}
          </View>
        </View>
      )}

      {activeKey === "resignation" && (
        <View style={styles.stack}>
          <TouchableOpacity
            style={ui.primaryButton}
            onPress={() => openResignModal(null)}
          >
            <Text style={ui.primaryButtonText}>+ Apply Resignation</Text>
          </TouchableOpacity>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Resignation Applications</Text>
            <Text style={ui.muted}>Minimum 30 days' notice is required.</Text>
            {resignations.length === 0 ? (
              <Text style={ui.muted}>No resignation requests yet.</Text>
            ) : (
              resignations.map((item) => (
                <View key={item.id} style={ui.subCard}>
                  <View style={ui.rowBetween}>
                    <Text style={styles.rowTitle}>LWD: {formatDate(item.lastWorkingDate)}</Text>
                    <StatusPill
                      label={formatRequestStatus(item.status)}
                      tone={toneForRequest(item.status)}
                    />
                  </View>
                  <Text style={ui.muted}>
                    Notice Date: {formatDate(item.noticeDate)} ({item.noticePeriodDays} days)
                  </Text>
                  <Text style={ui.muted}>{item.reason}</Text>
                  <Text style={ui.muted}>
                    MD: {formatApprovalStep(item.mdStatus)} • Principal:{" "}
                    {formatApprovalStep(item.principalStatus)}
                  </Text>
                  {item.status === "pending_md" ? (
                    <View style={ui.rowWrap}>
                      <TouchableOpacity
                        style={ui.secondaryButton}
                        onPress={() => openResignModal(item)}
                      >
                        <Text style={ui.secondaryButtonText}>Edit</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.dangerButton}
                        onPress={() => handleDeleteResignation(item.id)}
                      >
                        <Text style={ui.dangerButtonText}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>
              ))
            )}
          </View>
        </View>
      )}

      {activeKey === "mentor-student-list" && (
        <View style={styles.stack}>
          {classes.length === 0 ? (
            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Student List</Text>
              <Text style={ui.muted}>
                No mentor class is currently assigned to your account. Contact school admin.
              </Text>
            </View>
          ) : (
            <>
              <View style={ui.rowWrap}>
                {classes.map((cls) => {
                  const active = cls.classNumber === selectedClass;
                  return (
                    <TouchableOpacity
                      key={cls.classNumber}
                      style={[ui.secondaryButton, active && styles.chipActive]}
                      onPress={() => {
                        setHistoryStudentId("all");
                        setSelectedClass(cls.classNumber);
                      }}
                    >
                      <Text style={[ui.secondaryButtonText, active && styles.chipActiveText]}>
                        Class {cls.classNumber} ({cls.studentCount})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                style={ui.primaryButton}
                onPress={() => openStudentModal(null)}
              >
                <Text style={ui.primaryButtonText}>+ Add Student</Text>
              </TouchableOpacity>

              <View style={ui.card}>
                <Text style={ui.sectionTitle}>Class {selectedClass} Student List</Text>
                <TextInput
                  style={ui.input}
                  placeholder="Search student by name, ID, roll, or mobile..."
                  placeholderTextColor={colors.muted}
                  value={studentSearch}
                  onChangeText={setStudentSearch}
                />
                {(() => {
                  const q = studentSearch.trim().toLowerCase();
                  const filteredStudents = q
                    ? students.filter((st) =>
                        `${st.firstName} ${st.studentId} ${st.rollNumber} ${st.mobile || ""}`
                          .toLowerCase()
                          .includes(q)
                      )
                    : students;
                  if (filteredStudents.length === 0) {
                    return (
                      <Text style={ui.muted}>
                        {students.length === 0
                          ? `No students enrolled in ${formatClassLabel(selectedClass)}.`
                          : "No students match your search."}
                      </Text>
                    );
                  }
                  return filteredStudents.map((st) => (
                    <View key={st.userId} style={ui.subCard}>
                      <View style={ui.rowBetween}>
                        <View style={styles.flex1}>
                          <Text style={styles.rowTitle}>{st.firstName}</Text>
                          <Text style={ui.muted}>
                            ID: {st.studentId} • Roll: {st.rollNumber} • Mobile: {st.mobile || "-"}
                          </Text>
                        </View>
                        <TouchableOpacity
                          style={[ui.secondaryButton, styles.smallChip]}
                          onPress={() => openStudentModal(st)}
                        >
                          <Text style={ui.secondaryButtonText}>Edit</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ));
                })()}
              </View>
            </>
          )}
        </View>
      )}

      {activeKey === "mentor-add-attendance" && (
        <View style={styles.stack}>
          {classes.length === 0 ? (
            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Add Attendance</Text>
              <Text style={ui.muted}>
                No mentor class is currently assigned to your account. Contact school admin.
              </Text>
            </View>
          ) : (
            <>
              <View style={ui.rowWrap}>
                {classes.map((cls) => {
                  const active = cls.classNumber === selectedClass;
                  return (
                    <TouchableOpacity
                      key={cls.classNumber}
                      style={[ui.secondaryButton, active && styles.chipActive]}
                      onPress={() => {
                        setHistoryStudentId("all");
                        setSelectedClass(cls.classNumber);
                      }}
                    >
                      <Text style={[ui.secondaryButtonText, active && styles.chipActiveText]}>
                        Class {cls.classNumber} ({cls.studentCount})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={ui.card}>
                <View style={ui.rowBetween}>
                  <Text style={ui.sectionTitle}>
                    Class {selectedClass} Attendance ({formatDate(today)})
                  </Text>
                  {students.length > 0 ? (
                    <Text style={ui.goldLinkText}>
                      {students.filter((st) => attendanceMap[st.userId] === "Present").length}{" "}
                      Present /{" "}
                      {students.filter((st) => attendanceMap[st.userId] !== "Present").length}{" "}
                      Absent
                    </Text>
                  ) : null}
                </View>
                <Text style={ui.muted}>
                  Tick the box to mark a student Present, leave unchecked for Absent, then save attendance.
                </Text>
                {students.length > 0 ? (
                  <View style={ui.rowWrap}>
                    <TouchableOpacity
                      style={[ui.secondaryButton, styles.smallChip]}
                      onPress={() => {
                        const allPresent = {};
                        students.forEach((st) => {
                          allPresent[st.userId] = "Present";
                        });
                        setAttendanceMap(allPresent);
                      }}
                    >
                      <Text style={ui.secondaryButtonText}>Mark All Present</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[ui.secondaryButton, styles.smallChip]}
                      onPress={() => {
                        const allAbsent = {};
                        students.forEach((st) => {
                          allAbsent[st.userId] = "Absent";
                        });
                        setAttendanceMap(allAbsent);
                      }}
                    >
                      <Text style={ui.secondaryButtonText}>Mark All Absent</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
                {students.length === 0 ? (
                  <Text style={ui.muted}>No students enrolled in Class {selectedClass}.</Text>
                ) : (
                  students.map((st) => {
                    const isPresent = attendanceMap[st.userId] === "Present";
                    return (
                      <TouchableOpacity
                        key={st.userId}
                        style={ui.subCard}
                        activeOpacity={0.75}
                        onPress={() =>
                          setAttendanceMap((prev) => ({
                            ...prev,
                            [st.userId]: isPresent ? "Absent" : "Present"
                          }))
                        }
                      >
                        <View style={ui.rowBetween}>
                          <View style={styles.flex1}>
                            <Text style={styles.rowTitle}>{st.firstName}</Text>
                            <Text style={ui.muted}>
                              ID: {st.studentId} • Roll: {st.rollNumber}
                            </Text>
                          </View>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <Ionicons
                              name={isPresent ? "checkbox" : "square-outline"}
                              size={24}
                              color={isPresent ? colors.gold : colors.muted}
                            />
                            <Text
                              style={{
                                color: isPresent ? colors.green : colors.muted,
                                fontWeight: "700",
                                fontSize: 12
                              }}
                            >
                              Present
                            </Text>
                          </View>
                        </View>
                      </TouchableOpacity>
                    );
                  })
                )}
              </View>

              <View style={styles.btnRow}>
                <TouchableOpacity
                  style={[
                    ui.primaryButton,
                    styles.flex1,
                    (busy || students.length === 0) && styles.disabled
                  ]}
                  disabled={busy || students.length === 0}
                  onPress={handleSaveStudentAttendance}
                >
                  <Text style={ui.primaryButtonText}>Save Attendance</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      )}

      {activeKey === "mentor-student-attendance" && (
        <View style={styles.stack}>
          {classes.length === 0 ? (
            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Student Attendance</Text>
              <Text style={ui.muted}>
                No mentor class is currently assigned to your account. Contact school admin.
              </Text>
            </View>
          ) : (
            <>
              <View style={ui.rowWrap}>
                {classes.map((cls) => {
                  const active = cls.classNumber === selectedClass;
                  return (
                    <TouchableOpacity
                      key={cls.classNumber}
                      style={[ui.secondaryButton, active && styles.chipActive]}
                      onPress={() => {
                        setHistoryStudentId("all");
                        setSelectedClass(cls.classNumber);
                      }}
                    >
                      <Text style={[ui.secondaryButtonText, active && styles.chipActiveText]}>
                        Class {cls.classNumber} ({cls.studentCount})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <MonthSelector
                month={historyMonth}
                onChange={(next) => setHistoryMonth(next)}
              />
              {mentorHistory.students.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={ui.rowWrap}>
                    <TouchableOpacity
                      style={[
                        ui.secondaryButton,
                        styles.smallChip,
                        historyStudentId === "all" && styles.chipActive
                      ]}
                      onPress={() => setHistoryStudentId("all")}
                    >
                      <Text
                        style={[
                          ui.secondaryButtonText,
                          historyStudentId === "all" && styles.chipActiveText
                        ]}
                      >
                        All Students
                      </Text>
                    </TouchableOpacity>
                    {mentorHistory.students.map((st) => {
                      const active = String(st.userId) === String(historyStudentId);
                      return (
                        <TouchableOpacity
                          key={st.userId}
                          style={[
                            ui.secondaryButton,
                            styles.smallChip,
                            active && styles.chipActive
                          ]}
                          onPress={() => setHistoryStudentId(String(st.userId))}
                        >
                          <Text
                            style={[
                              ui.secondaryButtonText,
                              active && styles.chipActiveText
                            ]}
                          >
                            {st.firstName} ({st.rollNumber})
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </ScrollView>
              ) : null}

              <View style={ui.statGrid}>
                <View style={ui.statCard}>
                  <Text style={ui.statValue}>{mentorHistory.totals.present}</Text>
                  <Text style={ui.statLabel}>Present</Text>
                </View>
                <View style={ui.statCard}>
                  <Text style={ui.statValue}>{mentorHistory.totals.absent}</Text>
                  <Text style={ui.statLabel}>Absent</Text>
                </View>
                <View style={ui.statCard}>
                  <Text style={ui.statValue}>{mentorHistory.totals.marked}</Text>
                  <Text style={ui.statLabel}>Marked</Text>
                </View>
              </View>

              <View style={ui.card}>
                <Text style={ui.sectionTitle}>Monthly Student Summary</Text>
                {mentorHistory.summary.length === 0 ? (
                  <Text style={ui.muted}>No students found for this class.</Text>
                ) : (
                  mentorHistory.summary.map((row) => (
                    <View key={row.userId} style={ui.subCard}>
                      <View style={ui.rowBetween}>
                        <Text style={styles.rowTitle}>
                          {row.firstName} (Roll {row.rollNumber})
                        </Text>
                        <StatusPill
                          label={`${row.percentage}%`}
                          tone={row.percentage >= 75 ? "success" : "warning"}
                        />
                      </View>
                      <Text style={ui.muted}>
                        ID: {row.studentId} • Present: {row.present} • Absent: {row.absent} • Marked: {row.marked}
                      </Text>
                    </View>
                  ))
                )}
              </View>

              <View style={ui.card}>
                <Text style={ui.sectionTitle}>Daily Attendance Records</Text>
                {mentorHistory.records.length === 0 ? (
                  <Text style={ui.muted}>No student attendance marked in this month.</Text>
                ) : (
                  mentorHistory.records.map((rec, idx) => (
                    <View key={`${rec.date}-${rec.userId}-${idx}`} style={ui.subCard}>
                      <View style={ui.rowBetween}>
                        <Text style={styles.rowTitle}>
                          {rec.firstName} • {formatDate(rec.date)}
                        </Text>
                        <StatusPill
                          label={rec.status}
                          tone={rec.status === "Present" ? "success" : "danger"}
                        />
                      </View>
                      <Text style={ui.muted}>
                        ID: {rec.studentId} • Roll: {rec.rollNumber}
                      </Text>
                    </View>
                  ))
                )}
              </View>
            </>
          )}
        </View>
      )}

      {activeKey === "notices" && (
        <View style={ui.card}>
          <Text style={ui.sectionTitle}>School Notices</Text>
          {notices.length === 0 ? (
            <Text style={ui.muted}>No school notices published yet.</Text>
          ) : (
            notices.map((n) => (
              <View key={n.id} style={ui.subCard}>
                <Text style={styles.rowTitle}>{n.title}</Text>
                <Text style={ui.muted}>
                  {formatDateTime(n.createdAt)} • By{" "}
                  {n.createdByName || n.createdBy || "School Admin"}
                </Text>
                <Text style={styles.bodyText}>{n.message}</Text>
              </View>
            ))
          )}
        </View>
      )}

      {activeKey === "profile" && (
        <View style={ui.card}>
          <Text style={ui.pageTitle}>Teacher Profile</Text>
          <View style={ui.subCard}>
            <Text style={ui.muted}>Teacher ID</Text>
            <Text style={styles.rowTitle}>{teacher?.teacherId || user?.username || "-"}</Text>
          </View>
          <View style={ui.subCard}>
            <Text style={ui.muted}>Full Name</Text>
            <Text style={styles.rowTitle}>{teacher?.fullName || user?.fullName || "-"}</Text>
          </View>
          <View style={ui.subCard}>
            <Text style={ui.muted}>Subject</Text>
            <Text style={styles.rowTitle}>{teacher?.subject || "-"}</Text>
          </View>
          <View style={ui.subCard}>
            <Text style={ui.muted}>Class Teacher</Text>
            <Text style={styles.rowTitle}>{teacher?.classTeacher || "-"}</Text>
          </View>
          <View style={ui.subCard}>
            <Text style={ui.muted}>Mentor Classes</Text>
            <Text style={styles.rowTitle}>
              {teacher?.mentorClasses?.length
                ? teacher.mentorClasses.map((c) => formatClassLabel(c)).join(", ")
                : "None"}
            </Text>
          </View>
          <View style={ui.subCard}>
            <Text style={ui.muted}>Mobile Number</Text>
            <Text style={styles.rowTitle}>{teacher?.phone || "-"}</Text>
          </View>
          <View style={ui.subCard}>
            <Text style={ui.muted}>Monthly Salary</Text>
            <Text style={styles.rowTitle}>{formatSalary(teacher?.salary)}</Text>
          </View>
        </View>
      )}
      </ScrollView>

      <AppModal
        visible={leaveModalVisible}
        title="Apply for Leave"
        onClose={() => setLeaveModalVisible(false)}
      >
        {today ? (
          <View style={ui.rowWrap}>
            {[
              { label: "Today", from: today, to: today },
              {
                label: "Tomorrow",
                from: addDaysToDate(today, 1),
                to: addDaysToDate(today, 1)
              },
              {
                label: "2 Days",
                from: today,
                to: addDaysToDate(today, 1)
              }
            ].map((preset) => (
              <TouchableOpacity
                key={preset.label}
                style={[ui.secondaryButton, styles.smallChip]}
                onPress={() =>
                  setLeaveForm((p) => ({
                    ...p,
                    fromDate: preset.from,
                    toDate: preset.to
                  }))
                }
              >
                <Text style={ui.secondaryButtonText}>{preset.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
        <Text style={ui.label}>From Date (YYYY-MM-DD)</Text>
        <TextInput
          style={ui.input}
          placeholder="e.g. 2026-12-20"
          placeholderTextColor={colors.muted}
          value={leaveForm.fromDate}
          onChangeText={(v) => setLeaveForm((p) => ({ ...p, fromDate: v }))}
        />
        <Text style={ui.label}>To Date (YYYY-MM-DD)</Text>
        <TextInput
          style={ui.input}
          placeholder="e.g. 2026-12-22"
          placeholderTextColor={colors.muted}
          value={leaveForm.toDate}
          onChangeText={(v) => setLeaveForm((p) => ({ ...p, toDate: v }))}
        />
        <Text style={ui.label}>Reason</Text>
        <TextInput
          style={[ui.input, ui.multiline]}
          multiline
          placeholder="Enter reason for leave..."
          placeholderTextColor={colors.muted}
          value={leaveForm.reason}
          onChangeText={(v) => setLeaveForm((p) => ({ ...p, reason: v }))}
        />
        <TouchableOpacity
          style={[ui.primaryButton, busy && styles.disabled]}
          disabled={busy}
          onPress={handleSubmitLeave}
        >
          <Text style={ui.primaryButtonText}>
            {busy ? "Submitting..." : "Submit Leave Request"}
          </Text>
        </TouchableOpacity>
      </AppModal>

      <AppModal
        visible={referralModalVisible}
        title={editingReferralId ? "Edit Referral" : "Add Referral"}
        onClose={() => setReferralModalVisible(false)}
      >
        <Text style={ui.label}>Referral person's name</Text>
        <TextInput
          style={ui.input}
          placeholder="Full name"
          placeholderTextColor={colors.muted}
          value={referralForm.name}
          onChangeText={(v) => setReferralForm((p) => ({ ...p, name: v }))}
        />
        <Text style={ui.label}>Student name</Text>
        <TextInput
          style={ui.input}
          placeholder="Student full name"
          placeholderTextColor={colors.muted}
          value={referralForm.studentName}
          onChangeText={(v) => setReferralForm((p) => ({ ...p, studentName: v }))}
        />
        <Text style={ui.label}>Class</Text>
        <TextInput
          style={ui.input}
          placeholder="e.g. Class 5"
          placeholderTextColor={colors.muted}
          value={referralForm.className}
          onChangeText={(v) => setReferralForm((p) => ({ ...p, className: v }))}
        />
        <Text style={ui.label}>Mobile number</Text>
        <TextInput
          style={ui.input}
          keyboardType="phone-pad"
          maxLength={10}
          placeholder="10-digit mobile"
          placeholderTextColor={colors.muted}
          value={referralForm.mobileNumber}
          onChangeText={(v) => setReferralForm((p) => ({ ...p, mobileNumber: v }))}
        />
        <Text style={ui.label}>Area</Text>
        <TextInput
          style={ui.input}
          placeholder="Area / Locality"
          placeholderTextColor={colors.muted}
          value={referralForm.area}
          onChangeText={(v) => setReferralForm((p) => ({ ...p, area: v }))}
        />
        <Text style={ui.label}>Notes (optional)</Text>
        <TextInput
          style={[ui.input, ui.multiline]}
          multiline
          placeholder="Additional notes..."
          placeholderTextColor={colors.muted}
          value={referralForm.notes}
          onChangeText={(v) => setReferralForm((p) => ({ ...p, notes: v }))}
        />
        <TouchableOpacity
          style={[ui.primaryButton, busy && styles.disabled]}
          disabled={busy}
          onPress={handleSaveReferral}
        >
          <Text style={ui.primaryButtonText}>{busy ? "Saving..." : "Save Referral"}</Text>
        </TouchableOpacity>
      </AppModal>

      <AppModal
        visible={resignModalVisible}
        title={editingResignId ? "Edit Resignation" : "Apply Resignation"}
        onClose={() => setResignModalVisible(false)}
      >
        <Text style={ui.label}>Last working date (min 30 days notice)</Text>
        <TextInput
          style={ui.input}
          placeholder="YYYY-MM-DD"
          placeholderTextColor={colors.muted}
          value={resignForm.lastWorkingDate}
          onChangeText={(v) => setResignForm((p) => ({ ...p, lastWorkingDate: v }))}
        />
        <Text style={ui.label}>Reason</Text>
        <TextInput
          style={[ui.input, ui.multiline]}
          multiline
          placeholder="Enter reason..."
          placeholderTextColor={colors.muted}
          value={resignForm.reason}
          onChangeText={(v) => setResignForm((p) => ({ ...p, reason: v }))}
        />
        <TouchableOpacity
          style={[ui.primaryButton, busy && styles.disabled]}
          disabled={busy}
          onPress={handleSaveResignation}
        >
          <Text style={ui.primaryButtonText}>{busy ? "Saving..." : "Submit Resignation"}</Text>
        </TouchableOpacity>
      </AppModal>

      <AppModal
        visible={addStudentVisible}
        title={
          editingStudentUserId
            ? "Edit Student"
            : `Add Student to ${formatClassLabel(selectedClass)}`
        }
        onClose={() => {
          setAddStudentVisible(false);
          setEditingStudentUserId(null);
        }}
      >
        <Text style={ui.label}>Student Name</Text>
        <TextInput
          style={ui.input}
          placeholder="e.g. Aarav Kumar"
          placeholderTextColor={colors.muted}
          value={studentForm.firstName}
          onChangeText={(v) => setStudentForm((p) => ({ ...p, firstName: v }))}
        />
        <Text style={ui.label}>Roll Number (optional — auto-assigned if blank)</Text>
        <TextInput
          style={ui.input}
          placeholder="e.g. 10"
          placeholderTextColor={colors.muted}
          value={studentForm.rollNumber}
          onChangeText={(v) => setStudentForm((p) => ({ ...p, rollNumber: v }))}
        />
        <Text style={ui.label}>Mobile Number</Text>
        <TextInput
          style={ui.input}
          keyboardType="phone-pad"
          maxLength={10}
          placeholder="10-digit mobile"
          placeholderTextColor={colors.muted}
          value={studentForm.mobile}
          onChangeText={(v) => setStudentForm((p) => ({ ...p, mobile: v }))}
        />
        <Text style={ui.label}>Area</Text>
        <TextInput
          style={ui.input}
          placeholder="Area / Locality"
          placeholderTextColor={colors.muted}
          value={studentForm.area || ""}
          onChangeText={(v) => setStudentForm((p) => ({ ...p, area: v }))}
        />
        <TouchableOpacity
          style={[ui.primaryButton, busy && styles.disabled]}
          disabled={busy}
          onPress={handleSaveStudent}
        >
          <Text style={ui.primaryButtonText}>
            {busy ? "Saving..." : editingStudentUserId ? "Save Changes" : "Add Student"}
          </Text>
        </TouchableOpacity>
      </AppModal>
    </PortalShell>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 14
  },
  btnRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 6
  },
  flex1: {
    flex: 1
  },
  disabled: {
    opacity: 0.5
  },
  rowTitle: {
    color: colors.heading,
    fontSize: 14,
    fontWeight: "700"
  },
  bodyText: {
    color: colors.ink,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 2
  },
  dangerButton: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.redBorder,
    backgroundColor: colors.redBg,
    alignItems: "center",
    justifyContent: "center"
  },
  chipActive: {
    backgroundColor: colors.gold,
    borderColor: colors.gold
  },
  chipActiveText: {
    color: colors.goldText
  },
  smallChip: {
    minHeight: 32,
    paddingHorizontal: 12,
    paddingVertical: 4
  },
  presentChip: {
    backgroundColor: "rgba(112, 208, 157, 0.16)",
    borderColor: colors.green
  },
  absentChip: {
    backgroundColor: colors.redBg,
    borderColor: colors.red
  }
});
