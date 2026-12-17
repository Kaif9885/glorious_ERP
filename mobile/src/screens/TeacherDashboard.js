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
  formatDate,
  formatDateTime,
  formatDuration,
  formatRequestStatus,
  formatSalary,
  formatTime
} from "../utils/format";

const NAV_ITEMS = [
  { key: "hdr-att", label: "Teacher Attendance", groupHeader: true },
  { key: "checkin", label: "Teacher Check-in", icon: "location-outline", indent: true },
  { key: "my-attendance", label: "My Attendance", icon: "calendar-outline", indent: true },
  { key: "leave-balance", label: "My Leave Balance", icon: "stats-chart-outline", indent: true },
  { key: "leave-request", label: "Leave Request", icon: "document-text-outline", indent: true },
  { key: "referral", label: "Referral", icon: "heart-outline", indent: true },
  { key: "resignation", label: "Resign App", icon: "create-outline", indent: true },
  { key: "hdr-school", label: "Academics & School", groupHeader: true },
  { key: "mentor", label: "Mentor & Student Attendance", icon: "people-outline" },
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
  const [leaveForm, setLeaveForm] = useState({ fromDate: "", toDate: "", reason: "" });

  const [referralData, setReferralData] = useState({
    referrals: [],
    summary: { total: 0, rewardedCount: 0, totalRewardAmount: 0 }
  });
  const [referralModalVisible, setReferralModalVisible] = useState(false);
  const [editingReferralId, setEditingReferralId] = useState(null);
  const [referralForm, setReferralForm] = useState({
    name: "",
    mobileNumber: "",
    position: "",
    notes: ""
  });

  const [resignations, setResignations] = useState([]);
  const [resignModalVisible, setResignModalVisible] = useState(false);
  const [editingResignId, setEditingResignId] = useState(null);
  const [resignForm, setResignForm] = useState({ lastWorkingDate: "", reason: "" });

  const [classes, setClasses] = useState([]);
  const [selectedClass, setSelectedClass] = useState(null);
  const [students, setStudents] = useState([]);
  const [attendanceMap, setAttendanceMap] = useState({});
  const [addStudentVisible, setAddStudentVisible] = useState(false);
  const [studentForm, setStudentForm] = useState({
    firstName: "",
    studentId: "",
    rollNumber: "",
    mobile: ""
  });
  const [mobileModalStudent, setMobileModalStudent] = useState(null);
  const [mobileInput, setMobileInput] = useState("");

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
        nextMap[item.userId] = item.attendanceStatus === "Absent" ? "Absent" : "Present";
      });
      setAttendanceMap(nextMap);
    } catch (err) {
      showBanner(err.message, "error");
    }
  }, []);

  useEffect(() => {
    loadCore();
  }, [loadCore]);

  useEffect(() => {
    if (selectedClass) {
      loadClassStudents(selectedClass);
    }
  }, [selectedClass, loadClassStudents]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadCore();
      if (selectedClass) await loadClassStudents(selectedClass);
    } finally {
      setRefreshing(false);
    }
  }, [loadCore, loadClassStudents, selectedClass]);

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
      setLeaveForm({ fromDate: "", toDate: "", reason: "" });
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
        mobileNumber: item.mobileNumber || "",
        position: item.position || "",
        notes: item.notes || ""
      });
    } else {
      setEditingReferralId(null);
      setReferralForm({ name: "", mobileNumber: "", position: "", notes: "" });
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
          mobileNumber: referralForm.mobileNumber.trim(),
          position: referralForm.position.trim(),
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

  const handleAddStudent = async () => {
    if (!selectedClass) return;
    setBusy(true);
    try {
      const res = await apiRequest("/api/mentor/students", {
        method: "POST",
        body: JSON.stringify({
          firstName: studentForm.firstName.trim(),
          studentId: studentForm.studentId.trim(),
          rollNumber: studentForm.rollNumber.trim(),
          mobile: studentForm.mobile.trim(),
          classNumber: selectedClass
        })
      });
      setAddStudentVisible(false);
      setStudentForm({ firstName: "", studentId: "", rollNumber: "", mobile: "" });
      showBanner(res.message || "Student added.", "success");
      await Promise.all([loadCore(), loadClassStudents(selectedClass)]);
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateStudentMobile = async () => {
    if (!mobileModalStudent) return;
    setBusy(true);
    try {
      const res = await apiRequest(
        `/api/mentor/students/${mobileModalStudent.userId}/mobile`,
        {
          method: "PATCH",
          body: JSON.stringify({ mobile: mobileInput.trim() })
        }
      );
      setMobileModalStudent(null);
      showBanner(res.message || "Mobile updated.", "success");
      await loadClassStudents(selectedClass);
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
      await loadClassStudents(selectedClass);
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

      {activeKey === "leave-balance" && (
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

      {activeKey === "leave-request" && (
        <View style={ui.card}>
          <Text style={ui.pageTitle}>Apply for Leave</Text>
          <Text style={ui.muted}>Submit your leave request for MD & Principal review.</Text>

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
                    Class: {item.position || "-"} • Mobile: {item.mobileNumber}
                  </Text>
                  <Text style={ui.muted}>
                    Reward: {formatSalary(item.rewardAmount)}
                    {item.rewardNotes ? ` • ${item.rewardNotes}` : ""}
                  </Text>
                  {item.notes ? <Text style={ui.muted}>Details: {item.notes}</Text> : null}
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

      {activeKey === "mentor" && (
        <View style={styles.stack}>
          {classes.length === 0 ? (
            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Mentor Class</Text>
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
                      style={[
                        ui.secondaryButton,
                        active && styles.chipActive
                      ]}
                      onPress={() => setSelectedClass(cls.classNumber)}
                    >
                      <Text
                        style={[
                          ui.secondaryButtonText,
                          active && styles.chipActiveText
                        ]}
                      >
                        Class {cls.classNumber} ({cls.studentCount})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.btnRow}>
                <TouchableOpacity
                  style={[ui.secondaryButton, styles.flex1]}
                  onPress={() => setAddStudentVisible(true)}
                >
                  <Text style={ui.secondaryButtonText}>+ Add Student</Text>
                </TouchableOpacity>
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

              <View style={ui.card}>
                <View style={ui.rowBetween}>
                  <Text style={ui.sectionTitle}>
                    Class {selectedClass} Students ({formatDate(today)})
                  </Text>
                  {students.length > 0 ? (
                    <Text style={ui.goldLinkText}>
                      {students.filter((st) => (attendanceMap[st.userId] || "Present") === "Present").length}{" "}
                      Present /{" "}
                      {students.filter((st) => attendanceMap[st.userId] === "Absent").length}{" "}
                      Absent
                    </Text>
                  ) : null}
                </View>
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
                    const status = attendanceMap[st.userId] || "Present";
                    return (
                      <View key={st.userId} style={ui.subCard}>
                        <Text style={styles.rowTitle}>{st.firstName}</Text>
                        <Text style={ui.muted}>
                          ID: {st.studentId} • Roll: {st.rollNumber} • Mobile: {st.mobile || "-"}
                        </Text>
                        <View style={ui.rowWrap}>
                          {["Present", "Absent"].map((choice) => {
                            const selected = status === choice;
                            return (
                              <TouchableOpacity
                                key={choice}
                                style={[
                                  ui.secondaryButton,
                                  styles.smallChip,
                                  selected &&
                                    (choice === "Present"
                                      ? styles.presentChip
                                      : styles.absentChip)
                                ]}
                                onPress={() =>
                                  setAttendanceMap((prev) => ({
                                    ...prev,
                                    [st.userId]: choice
                                  }))
                                }
                              >
                                <Text
                                  style={{
                                    color: selected
                                      ? choice === "Present"
                                        ? colors.green
                                        : colors.red
                                      : colors.ink,
                                    fontWeight: "700",
                                    fontSize: 12
                                  }}
                                >
                                  {choice}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                          <TouchableOpacity
                            style={[ui.secondaryButton, styles.smallChip]}
                            onPress={() => {
                              setMobileModalStudent(st);
                              setMobileInput(st.mobile || "");
                            }}
                          >
                            <Text style={ui.secondaryButtonText}>Edit Mobile</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    );
                  })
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
                ? teacher.mentorClasses.map((c) => `Class ${c}`).join(", ")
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
        visible={referralModalVisible}
        title={editingReferralId ? "Edit Referral" : "Add Referral"}
        onClose={() => setReferralModalVisible(false)}
      >
        <Text style={ui.label}>Referred person's name</Text>
        <TextInput
          style={ui.input}
          placeholder="Full name"
          placeholderTextColor={colors.muted}
          value={referralForm.name}
          onChangeText={(v) => setReferralForm((p) => ({ ...p, name: v }))}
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
        <Text style={ui.label}>Class</Text>
        <TextInput
          style={ui.input}
          placeholder="e.g. Class 5"
          placeholderTextColor={colors.muted}
          value={referralForm.position}
          onChangeText={(v) => setReferralForm((p) => ({ ...p, position: v }))}
        />
        <Text style={ui.label}>Details</Text>
        <TextInput
          style={[ui.input, ui.multiline]}
          multiline
          placeholder="Additional details..."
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
        title={`Add Student to Class ${selectedClass || ""}`}
        onClose={() => setAddStudentVisible(false)}
      >
        <Text style={ui.label}>Student First Name</Text>
        <TextInput
          style={ui.input}
          placeholder="e.g. Aarav"
          placeholderTextColor={colors.muted}
          value={studentForm.firstName}
          onChangeText={(v) => setStudentForm((p) => ({ ...p, firstName: v }))}
        />
        <Text style={ui.label}>Student ID</Text>
        <TextInput
          style={ui.input}
          placeholder="e.g. STU010"
          placeholderTextColor={colors.muted}
          autoCapitalize="characters"
          value={studentForm.studentId}
          onChangeText={(v) => setStudentForm((p) => ({ ...p, studentId: v }))}
        />
        <Text style={ui.label}>Roll Number</Text>
        <TextInput
          style={ui.input}
          placeholder="e.g. 10"
          placeholderTextColor={colors.muted}
          value={studentForm.rollNumber}
          onChangeText={(v) => setStudentForm((p) => ({ ...p, rollNumber: v }))}
        />
        <Text style={ui.label}>10-Digit Mobile (Password)</Text>
        <TextInput
          style={ui.input}
          keyboardType="phone-pad"
          maxLength={10}
          placeholder="10-digit mobile"
          placeholderTextColor={colors.muted}
          value={studentForm.mobile}
          onChangeText={(v) => setStudentForm((p) => ({ ...p, mobile: v }))}
        />
        <TouchableOpacity
          style={[ui.primaryButton, busy && styles.disabled]}
          disabled={busy}
          onPress={handleAddStudent}
        >
          <Text style={ui.primaryButtonText}>{busy ? "Adding..." : "Add Student"}</Text>
        </TouchableOpacity>
      </AppModal>

      <AppModal
        visible={Boolean(mobileModalStudent)}
        title={`Edit Mobile (${mobileModalStudent?.firstName || ""})`}
        onClose={() => setMobileModalStudent(null)}
      >
        <Text style={ui.label}>10-Digit Mobile Number</Text>
        <TextInput
          style={ui.input}
          keyboardType="phone-pad"
          maxLength={10}
          placeholder="10-digit mobile"
          placeholderTextColor={colors.muted}
          value={mobileInput}
          onChangeText={setMobileInput}
        />
        <TouchableOpacity
          style={[ui.primaryButton, busy && styles.disabled]}
          disabled={busy}
          onPress={handleUpdateStudentMobile}
        >
          <Text style={ui.primaryButtonText}>{busy ? "Saving..." : "Update Mobile"}</Text>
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
