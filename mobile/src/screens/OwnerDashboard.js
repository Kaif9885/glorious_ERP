import React, { useCallback, useEffect, useState } from "react";
import * as Location from "expo-location";
import {
  Alert,
  Linking,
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
  formatRequestStatus,
  formatSalary,
  formatTime
} from "../utils/format";

const NAV_ITEMS = [
  { key: "hdr-main", label: "School Overview", groupHeader: true },
  { key: "dashboard", label: "Dashboard", icon: "grid-outline" },
  { key: "teachers", label: "Teachers", icon: "school-outline" },
  { key: "teacher-attendance", label: "Teacher Attendance", icon: "time-outline" },
  { key: "attendance-report", label: "Attendance Report", icon: "bar-chart-outline" },
  { key: "hdr-ops", label: "Operations", groupHeader: true },
  { key: "mentor", label: "Mentor & Classes", icon: "people-outline" },
  { key: "drivers", label: "Drivers & GPS", icon: "bus-outline" },
  { key: "referrals", label: "Referrals", icon: "heart-outline" },
  { key: "resignations", label: "Resignations", icon: "create-outline" },
  { key: "hdr-admin", label: "Administration", groupHeader: true },
  { key: "notices", label: "Notices", icon: "megaphone-outline" },
  { key: "profile", label: "My Profile", icon: "person-circle-outline" }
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

function toneForStatus(status) {
  if (status === "approved" || status === "paid" || status === "on_route" || status === "Present") {
    return "success";
  }
  if (status === "rejected" || status === "off_route" || status === "Absent") {
    return "danger";
  }
  return "warning";
}

export default function OwnerDashboard({ user, onLogout }) {
  const [activeKey, setActiveKey] = useState("dashboard");
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [teacherSearch, setTeacherSearch] = useState("");
  const [driverSearch, setDriverSearch] = useState("");
  const [reportSearch, setReportSearch] = useState("");

  const [stats, setStats] = useState({ teacherCount: 0, presentCount: 0, absentCount: 0 });
  const [notices, setNotices] = useState([]);
  const [noticeForm, setNoticeForm] = useState({ title: "", message: "" });

  const [teachers, setTeachers] = useState([]);
  const [teacherModalVisible, setTeacherModalVisible] = useState(false);
  const [editingTeacherId, setEditingTeacherId] = useState(null);
  const [teacherForm, setTeacherForm] = useState({
    fullName: "",
    username: "",
    subject: "",
    classTeacher: "",
    phone: "",
    salary: ""
  });

  // Teacher Attendance kiosk & portal
  const [kioskTab, setKioskTab] = useState("login");
  const [activeSessions, setActiveSessions] = useState([]);
  const [kioskCreds, setKioskCreds] = useState({ teacherId: "", password: "" });
  const [kioskMonth, setKioskMonth] = useState(currentMonthString());
  const [kioskAttendance, setKioskAttendance] = useState({ teacher: null, records: [] });
  const [kioskLeaveData, setKioskLeaveData] = useState({ teacher: null, requests: [] });
  const [kioskLeaveForm, setKioskLeaveForm] = useState({ fromDate: "", toDate: "", reason: "" });
  const [kioskReferralData, setKioskReferralData] = useState({ teacher: null, referrals: [] });
  const [kioskReferralForm, setKioskReferralForm] = useState({
    name: "",
    mobileNumber: "",
    position: "",
    notes: ""
  });
  const [kioskResignData, setKioskResignData] = useState({
    teacher: null,
    resignations: [],
    today: ""
  });
  const [kioskResignForm, setKioskResignForm] = useState({ lastWorkingDate: "", reason: "" });

  // Attendance report
  const [reportMonth, setReportMonth] = useState(currentMonthString());
  const [reportTeacherId, setReportTeacherId] = useState("all");
  const [reportData, setReportData] = useState({
    totals: { present: 0, absent: 0, average: 0 },
    teacherSummary: [],
    dailyReport: []
  });

  // Mentors
  const [mentors, setMentors] = useState([]);
  const [assignForm, setAssignForm] = useState({ teacherId: "", classNumber: "1" });
  const [mentorClassView, setMentorClassView] = useState(null);
  const [mentorStudentForm, setMentorStudentForm] = useState({ firstName: "", mobile: "" });

  // Drivers
  const [drivers, setDrivers] = useState([]);
  const [driverModalVisible, setDriverModalVisible] = useState(false);
  const [editingDriverId, setEditingDriverId] = useState(null);
  const [driverForm, setDriverForm] = useState({ driverId: "", fullName: "", mobile: "" });
  const [routeModalDriver, setRouteModalDriver] = useState(null);
  const [routeForm, setRouteForm] = useState({
    routeName: "",
    toleranceMeters: "150",
    waypoints: ""
  });
  const [warningsModalDriver, setWarningsModalDriver] = useState(null);
  const [driverWarnings, setDriverWarnings] = useState([]);

  // Referrals & Resignations
  const [referralAdminData, setReferralAdminData] = useState({
    referrals: [],
    summary: { total: 0, pending: 0, totalRewardAmount: 0 }
  });
  const [rewardModalItem, setRewardModalItem] = useState(null);
  const [rewardForm, setRewardForm] = useState({
    rewardStatus: "approved",
    rewardAmount: "0",
    rewardNotes: ""
  });

  const [resignationAdminData, setResignationAdminData] = useState({
    resignations: [],
    summary: { total: 0, pending: 0, approved: 0 }
  });
  const [reviewModalItem, setReviewModalItem] = useState(null);
  const [reviewStatus, setReviewStatus] = useState("approved");

  // Owner mobile password change
  const [profileForm, setProfileForm] = useState({
    mobile: user?.phone || "",
    password: ""
  });

  const showBanner = (text, tone = "info") => setMessage({ text, tone });

  const handleLogoutPress = async () => {
    try {
      await apiRequest("/api/logout", { method: "POST" });
    } catch {
      // Clear local session regardless
    }
    onLogout();
  };

  const loadCore = useCallback(async () => {
    try {
      const [dashRes, teachRes, actRes, menRes, drvRes, refRes, resRes, notRes] =
        await Promise.all([
          apiRequest("/api/dashboard"),
          apiRequest("/api/teachers"),
          apiRequest("/api/teacher-attendance/active"),
          apiRequest("/api/mentors"),
          apiRequest("/api/drivers"),
          apiRequest("/api/referrals"),
          apiRequest("/api/resignations"),
          apiRequest("/api/notices")
        ]);
      setStats(dashRes.stats || { teacherCount: 0, presentCount: 0, absentCount: 0 });
      setTeachers(teachRes.teachers || []);
      setActiveSessions(actRes.sessions || []);
      setMentors(menRes.mentors || []);
      setDrivers(drvRes.drivers || []);
      setReferralAdminData({
        referrals: refRes.referrals || [],
        summary: refRes.summary || { total: 0, pending: 0, totalRewardAmount: 0 }
      });
      setResignationAdminData({
        resignations: resRes.resignations || [],
        summary: resRes.summary || { total: 0, pending: 0, approved: 0 }
      });
      setNotices(notRes.notices || []);
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        onLogout();
        return;
      }
      showBanner(err.message, "error");
    }
  }, [onLogout]);

  const loadKioskPortal = useCallback(async (monthVal) => {
    try {
      const [att, lv, rf, rs] = await Promise.all([
        apiRequest(`/api/teacher-attendance/my?month=${monthVal}`),
        apiRequest("/api/teacher-portal/leave-requests"),
        apiRequest("/api/teacher-portal/referrals"),
        apiRequest("/api/teacher-portal/resignations")
      ]);
      setKioskAttendance({ teacher: att.teacher, records: att.records || [] });
      setKioskLeaveData({ teacher: lv.teacher, requests: lv.requests || [] });
      setKioskReferralData({ teacher: rf.teacher, referrals: rf.referrals || [] });
      setKioskResignData({
        teacher: rs.teacher,
        resignations: rs.resignations || [],
        today: rs.today || ""
      });
      if (rs.today) {
        setKioskResignForm((p) =>
          p.lastWorkingDate ? p : { ...p, lastWorkingDate: addDaysToDate(rs.today, 30) }
        );
      }
    } catch (err) {
      showBanner(err.message, "error");
    }
  }, []);

  const loadReport = useCallback(async (monthVal, tId) => {
    try {
      const res = await apiRequest(
        `/api/attendance/report?month=${monthVal}&teacherId=${tId}`
      );
      setReportData({
        totals: res.totals || { present: 0, absent: 0, average: 0 },
        teacherSummary: res.teacherSummary || [],
        dailyReport: res.dailyReport || []
      });
    } catch (err) {
      showBanner(err.message, "error");
    }
  }, []);

  useEffect(() => {
    loadCore();
  }, [loadCore]);

  useEffect(() => {
    if (activeKey === "teacher-attendance") {
      loadKioskPortal(kioskMonth);
    }
  }, [activeKey, kioskMonth, loadKioskPortal]);

  useEffect(() => {
    if (activeKey === "attendance-report") {
      loadReport(reportMonth, reportTeacherId);
    }
  }, [activeKey, reportMonth, reportTeacherId, loadReport]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadCore();
      if (activeKey === "teacher-attendance") await loadKioskPortal(kioskMonth);
      if (activeKey === "attendance-report") await loadReport(reportMonth, reportTeacherId);
    } finally {
      setRefreshing(false);
    }
  }, [activeKey, kioskMonth, loadCore, loadKioskPortal, loadReport, reportMonth, reportTeacherId]);

  const openTeacherModal = (item = null) => {
    if (item) {
      setEditingTeacherId(item.id);
      setTeacherForm({
        fullName: item.fullName || "",
        username: item.username || "",
        subject: item.subject || "",
        classTeacher: item.classTeacher || "",
        phone: item.phone || "",
        salary: String(item.salary ?? "")
      });
    } else {
      setEditingTeacherId(null);
      setTeacherForm({
        fullName: "",
        username: "",
        subject: "",
        classTeacher: "",
        phone: "",
        salary: ""
      });
    }
    setTeacherModalVisible(true);
  };

  const handleSaveTeacher = async () => {
    setBusy(true);
    try {
      const path = editingTeacherId
        ? `/api/teachers/${editingTeacherId}`
        : "/api/teachers";
      const method = editingTeacherId ? "PUT" : "POST";
      const res = await apiRequest(path, {
        method,
        body: JSON.stringify({
          fullName: teacherForm.fullName.trim(),
          username: teacherForm.username.trim(),
          subject: teacherForm.subject.trim(),
          classTeacher: teacherForm.classTeacher.trim(),
          phone: teacherForm.phone.trim(),
          salary: Number(teacherForm.salary)
        })
      });
      setTeacherModalVisible(false);
      showBanner(res.message || "Teacher saved.", "success");
      await loadCore();
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTeacher = (item) => {
    Alert.alert("Deactivate teacher", `Remove ${item.fullName} (${item.username})?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            const res = await apiRequest(`/api/teachers/${item.id}`, { method: "DELETE" });
            showBanner(res.message || "Teacher removed.", "success");
            await loadCore();
          } catch (err) {
            showBanner(err.message, "error");
          }
        }
      }
    ]);
  };

  const handleKioskLogin = async () => {
    setBusy(true);
    try {
      const res = await apiRequest("/api/teacher-attendance/login", {
        method: "POST",
        body: JSON.stringify({
          teacherId: kioskCreds.teacherId.trim(),
          password: kioskCreds.password.trim()
        })
      });
      setKioskCreds({ teacherId: "", password: "" });
      showBanner(res.message || "Teacher logged in.", "success");
      await Promise.all([loadCore(), loadKioskPortal(kioskMonth)]);
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleKioskLogout = async (attendanceId) => {
    setBusy(true);
    try {
      const res = await apiRequest(`/api/teacher-attendance/${attendanceId}/logout`, {
        method: "POST"
      });
      showBanner(res.message || "Teacher checked out.", "success");
      await loadCore();
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleAssignMentor = async () => {
    if (!assignForm.teacherId) {
      showBanner("Please select a teacher first.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest("/api/mentors", {
        method: "POST",
        body: JSON.stringify({
          teacherId: Number(assignForm.teacherId),
          classNumber: Number(assignForm.classNumber)
        })
      });
      showBanner(res.message || "Mentor assigned.", "success");
      await loadCore();
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const openMentorStudents = async (classNumber) => {
    try {
      const res = await apiRequest(`/api/mentors/${classNumber}/students`);
      setMentorClassView(res);
      setMentorStudentForm({ firstName: "", mobile: "" });
    } catch (err) {
      showBanner(err.message, "error");
    }
  };

  const handleAddMentorStudent = async () => {
    if (!mentorClassView) return;
    setBusy(true);
    try {
      const res = await apiRequest(
        `/api/mentors/${mentorClassView.classNumber}/students`,
        {
          method: "POST",
          body: JSON.stringify({
            firstName: mentorStudentForm.firstName.trim(),
            mobile: mentorStudentForm.mobile.trim()
          })
        }
      );
      showBanner(res.message || "Student added.", "success");
      await Promise.all([
        loadCore(),
        openMentorStudents(mentorClassView.classNumber)
      ]);
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const openDriverModal = (item = null) => {
    if (item) {
      setEditingDriverId(item.id);
      setDriverForm({
        driverId: item.driverId || "",
        fullName: item.fullName || "",
        mobile: item.phone || ""
      });
    } else {
      setEditingDriverId(null);
      setDriverForm({ driverId: "", fullName: "", mobile: "" });
    }
    setDriverModalVisible(true);
  };

  const handleSaveDriver = async () => {
    setBusy(true);
    try {
      const path = editingDriverId ? `/api/drivers/${editingDriverId}` : "/api/drivers";
      const method = editingDriverId ? "PUT" : "POST";
      const res = await apiRequest(path, {
        method,
        body: JSON.stringify({
          driverId: driverForm.driverId.trim(),
          fullName: driverForm.fullName.trim(),
          mobile: driverForm.mobile.trim()
        })
      });
      setDriverModalVisible(false);
      showBanner(res.message || "Driver saved.", "success");
      await loadCore();
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeactivateDriver = (item) => {
    Alert.alert("Deactivate driver", `Deactivate ${item.fullName} (${item.driverId})?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Deactivate",
        style: "destructive",
        onPress: async () => {
          try {
            const res = await apiRequest(`/api/drivers/${item.id}`, { method: "DELETE" });
            showBanner(res.message || "Driver deactivated.", "success");
            await loadCore();
          } catch (err) {
            showBanner(err.message, "error");
          }
        }
      }
    ]);
  };

  const openRouteModal = (driver) => {
    setRouteModalDriver(driver);
    setRouteForm({
      routeName: driver.assignedRouteName || "",
      toleranceMeters: String(driver.toleranceMeters ?? 150),
      waypoints: (driver.assignedWaypoints || [])
        .map((pt) => `${pt.latitude}, ${pt.longitude}`)
        .join("\n")
    });
  };

  const handleAppendGpsWaypoint = async () => {
    try {
      const loc = await getCurrentGpsLocation();
      const line = `${loc.latitude.toFixed(6)}, ${loc.longitude.toFixed(6)}`;
      setRouteForm((p) => ({
        ...p,
        waypoints: p.waypoints.trim() ? `${p.waypoints.trim()}\n${line}` : line
      }));
    } catch (err) {
      showBanner(err.message, "error");
    }
  };

  const handleSaveRoute = async () => {
    if (!routeModalDriver) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/api/drivers/${routeModalDriver.id}/route`, {
        method: "PUT",
        body: JSON.stringify({
          routeName: routeForm.routeName.trim(),
          toleranceMeters: Number(routeForm.toleranceMeters),
          waypoints: routeForm.waypoints
        })
      });
      setRouteModalDriver(null);
      showBanner(res.message || "Driver route saved.", "success");
      await loadCore();
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleClearRoute = async () => {
    if (!routeModalDriver) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/api/drivers/${routeModalDriver.id}/route`, {
        method: "DELETE"
      });
      setRouteModalDriver(null);
      showBanner(res.message || "Route removed.", "success");
      await loadCore();
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const openWarningsModal = async (driver) => {
    setWarningsModalDriver(driver);
    try {
      const res = await apiRequest(`/api/drivers/${driver.id}/warnings`);
      setDriverWarnings(res.warnings || []);
    } catch (err) {
      showBanner(err.message, "error");
    }
  };

  const handleAcknowledgeWarnings = async () => {
    if (!warningsModalDriver) return;
    setBusy(true);
    try {
      await apiRequest(`/api/drivers/${warningsModalDriver.id}/warnings/acknowledge`, {
        method: "POST"
      });
      const res = await apiRequest(`/api/drivers/${warningsModalDriver.id}/warnings`);
      setDriverWarnings(res.warnings || []);
      await loadCore();
      showBanner("Warnings acknowledged.", "success");
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveReward = async () => {
    if (!rewardModalItem) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/api/referrals/${rewardModalItem.id}/reward`, {
        method: "PUT",
        body: JSON.stringify({
          rewardStatus: rewardForm.rewardStatus,
          rewardAmount: Number(rewardForm.rewardAmount || 0),
          rewardNotes: rewardForm.rewardNotes.trim()
        })
      });
      setRewardModalItem(null);
      showBanner(res.message || "Referral reward updated.", "success");
      await loadCore();
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleReviewResignation = async () => {
    if (!reviewModalItem) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/api/resignations/${reviewModalItem.id}/review`, {
        method: "PUT",
        body: JSON.stringify({ status: reviewStatus })
      });
      setReviewModalItem(null);
      showBanner(res.message || "Resignation updated.", "success");
      await loadCore();
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleAddNotice = async () => {
    if (!noticeForm.title.trim() || !noticeForm.message.trim()) {
      showBanner("Enter both notice title and message.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest("/api/notices", {
        method: "POST",
        body: JSON.stringify({
          title: noticeForm.title.trim(),
          message: noticeForm.message.trim()
        })
      });
      setNoticeForm({ title: "", message: "" });
      showBanner(res.message || "Notice published.", "success");
      await loadCore();
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteNotice = (id) => {
    Alert.alert("Delete notice", "Delete this notice?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await apiRequest(`/api/notices/${id}`, { method: "DELETE" });
            await loadCore();
          } catch (err) {
            showBanner(err.message, "error");
          }
        }
      }
    ]);
  };

  const handleUpdateOwnerMobile = async () => {
    setBusy(true);
    try {
      const res = await apiRequest("/api/profile/mobile", {
        method: "PUT",
        body: JSON.stringify({
          mobile: profileForm.mobile.trim(),
          password: profileForm.password.trim()
        })
      });
      setProfileForm((p) => ({ ...p, password: "" }));
      showBanner(res.message || "Owner mobile updated.", "success");
    } catch (err) {
      showBanner(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const currentNav = NAV_ITEMS.find((item) => item.key === activeKey);

  return (
    <PortalShell
      title={currentNav?.label || "Owner Dashboard"}
      subtitle={user?.fullName || "School Administrator"}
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

      {activeKey === "dashboard" && (
        <View style={styles.stack}>
          <View style={ui.statGrid}>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{stats.teacherCount}</Text>
              <Text style={ui.statLabel}>Teachers</Text>
            </View>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>
                {stats.presentCount}/{stats.teacherCount}
              </Text>
              <Text style={ui.statLabel}>Present Today</Text>
            </View>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{stats.absentCount}</Text>
              <Text style={ui.statLabel}>Absent Today</Text>
            </View>
          </View>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Quick Review &amp; Alerts</Text>
            <View style={ui.rowWrap}>
              <TouchableOpacity
                style={ui.secondaryButton}
                onPress={() => setActiveKey("referrals")}
              >
                <Text style={ui.secondaryButtonText}>
                  Pending Referrals: {referralAdminData.summary.pending}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={ui.secondaryButton}
                onPress={() => setActiveKey("resignations")}
              >
                <Text style={ui.secondaryButtonText}>
                  Pending Resignations: {resignationAdminData.summary.pending}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={ui.secondaryButton}
                onPress={() => setActiveKey("drivers")}
              >
                <Text style={ui.secondaryButtonText}>
                  Off-Route Drivers:{" "}
                  {drivers.filter((d) => d.routeStatus === "off_route").length}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Latest School Notices</Text>
            {notices.length === 0 ? (
              <Text style={ui.muted}>No notices published yet.</Text>
            ) : (
              notices.slice(0, 5).map((n) => (
                <View key={n.id} style={ui.subCard}>
                  <Text style={styles.rowTitle}>{n.title}</Text>
                  <Text style={ui.muted}>{formatDateTime(n.createdAt)}</Text>
                  <Text style={styles.bodyText}>{n.message}</Text>
                </View>
              ))
            )}
          </View>
        </View>
      )}

      {activeKey === "teachers" && (
        <View style={styles.stack}>
          <TouchableOpacity
            style={ui.primaryButton}
            onPress={() => openTeacherModal(null)}
          >
            <Text style={ui.primaryButtonText}>+ Add Teacher</Text>
          </TouchableOpacity>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Teaching Staff ({teachers.length})</Text>
            <TextInput
              style={ui.input}
              placeholder="Search teacher by name, ID, subject, or phone..."
              placeholderTextColor={colors.muted}
              value={teacherSearch}
              onChangeText={setTeacherSearch}
            />
            {teachers
              .filter((t) => {
                const q = teacherSearch.trim().toLowerCase();
                if (!q) return true;
                return `${t.fullName} ${t.username} ${t.subject} ${t.classTeacher} ${t.phone}`
                  .toLowerCase()
                  .includes(q);
              })
              .map((t) => (
              <View key={t.id} style={ui.subCard}>
                <View style={ui.rowBetween}>
                  <Text style={styles.rowTitle}>
                    {t.fullName} ({t.username})
                  </Text>
                  <Text style={styles.goldText}>{formatSalary(t.salary)}</Text>
                </View>
                <Text style={ui.muted}>
                  Subject: {t.subject} • Class: {t.classTeacher} • Mobile: {t.phone}
                </Text>
                <View style={ui.rowWrap}>
                  <TouchableOpacity
                    style={ui.secondaryButton}
                    onPress={() => openTeacherModal(t)}
                  >
                    <Text style={ui.secondaryButtonText}>Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.dangerButton}
                    onPress={() => handleDeleteTeacher(t)}
                  >
                    <Text style={ui.dangerButtonText}>Delete</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        </View>
      )}

      {activeKey === "teacher-attendance" && (
        <View style={styles.stack}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chipRow}>
              {[
                { key: "login", label: "Teacher Login" },
                { key: "my", label: "My Attendance" },
                { key: "leave", label: "Leave Request" },
                { key: "referral", label: "Referral" },
                { key: "resign", label: "Resign App" }
              ].map((tab) => (
                <TouchableOpacity
                  key={tab.key}
                  style={[
                    ui.secondaryButton,
                    kioskTab === tab.key && styles.chipActive
                  ]}
                  onPress={() => setKioskTab(tab.key)}
                >
                  <Text
                    style={[
                      ui.secondaryButtonText,
                      kioskTab === tab.key && styles.chipActiveText
                    ]}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>

          {kioskTab === "login" && (
            <View style={styles.stack}>
              <View style={ui.card}>
                <Text style={ui.sectionTitle}>Teacher Check-In Kiosk</Text>
                <Text style={ui.label}>Teacher ID</Text>
                <TextInput
                  style={ui.input}
                  placeholder="e.g. T001"
                  placeholderTextColor={colors.muted}
                  autoCapitalize="characters"
                  value={kioskCreds.teacherId}
                  onChangeText={(v) => setKioskCreds((p) => ({ ...p, teacherId: v }))}
                />
                <Text style={ui.label}>10-Digit Mobile Password</Text>
                <TextInput
                  style={ui.input}
                  secureTextEntry
                  keyboardType="phone-pad"
                  maxLength={10}
                  placeholder="10-digit mobile"
                  placeholderTextColor={colors.muted}
                  value={kioskCreds.password}
                  onChangeText={(v) => setKioskCreds((p) => ({ ...p, password: v }))}
                />
                <TouchableOpacity
                  style={[ui.primaryButton, busy && styles.disabled]}
                  disabled={busy}
                  onPress={handleKioskLogin}
                >
                  <Text style={ui.primaryButtonText}>Record Teacher Login</Text>
                </TouchableOpacity>
              </View>

              <View style={ui.card}>
                <Text style={ui.sectionTitle}>Active Teacher Sessions Today</Text>
                {activeSessions.length === 0 ? (
                  <Text style={ui.muted}>No active teacher sessions.</Text>
                ) : (
                  activeSessions.map((s) => (
                    <View key={s.id} style={ui.subCard}>
                      <View style={ui.rowBetween}>
                        <View style={styles.flex1}>
                          <Text style={styles.rowTitle}>
                            {s.teacherName} ({s.teacherId})
                          </Text>
                          <Text style={ui.muted}>Checked in: {formatTime(s.checkIn)}</Text>
                        </View>
                        <TouchableOpacity
                          style={styles.dangerButton}
                          onPress={() => handleKioskLogout(s.id)}
                        >
                          <Text style={ui.dangerButtonText}>Log Out</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))
                )}
              </View>
            </View>
          )}

          {kioskTab === "my" && (
            <View style={styles.stack}>
              <MonthSelector
                month={kioskMonth}
                onChange={(m) => {
                  setKioskMonth(m);
                  loadKioskPortal(m);
                }}
              />
              <View style={ui.card}>
                <Text style={ui.sectionTitle}>
                  {kioskAttendance.teacher
                    ? `${kioskAttendance.teacher.fullName} (${kioskAttendance.teacher.username})`
                    : "Sign in a teacher in Teacher Login tab first"}
                </Text>
                {kioskAttendance.records.map((r) => (
                  <View key={r.date} style={ui.subCard}>
                    <View style={ui.rowBetween}>
                      <Text style={styles.rowTitle}>
                        {formatDate(r.date)} ({r.day})
                      </Text>
                      <StatusPill label={r.status} tone={toneForStatus(r.status)} />
                    </View>
                    <Text style={ui.muted}>
                      In: {formatTime(r.loginTime)} • Out: {formatTime(r.logoutTime)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {kioskTab === "leave" && (
            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Kiosk Leave Request</Text>
              <Text style={ui.muted}>
                {kioskLeaveData.teacher
                  ? `Teacher: ${kioskLeaveData.teacher.fullName}`
                  : "Sign in a teacher first in Teacher Login tab."}
              </Text>
              <Text style={ui.label}>From Date (YYYY-MM-DD)</Text>
              <TextInput
                style={ui.input}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.muted}
                value={kioskLeaveForm.fromDate}
                onChangeText={(v) => setKioskLeaveForm((p) => ({ ...p, fromDate: v }))}
              />
              <Text style={ui.label}>To Date (YYYY-MM-DD)</Text>
              <TextInput
                style={ui.input}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.muted}
                value={kioskLeaveForm.toDate}
                onChangeText={(v) => setKioskLeaveForm((p) => ({ ...p, toDate: v }))}
              />
              <Text style={ui.label}>Reason</Text>
              <TextInput
                style={ui.input}
                placeholder="Leave reason"
                placeholderTextColor={colors.muted}
                value={kioskLeaveForm.reason}
                onChangeText={(v) => setKioskLeaveForm((p) => ({ ...p, reason: v }))}
              />
              <TouchableOpacity
                style={ui.primaryButton}
                onPress={async () => {
                  try {
                    const res = await apiRequest("/api/teacher-portal/leave-requests", {
                      method: "POST",
                      body: JSON.stringify(kioskLeaveForm)
                    });
                    setKioskLeaveForm({ fromDate: "", toDate: "", reason: "" });
                    showBanner(res.message, "success");
                    await loadKioskPortal(kioskMonth);
                  } catch (err) {
                    showBanner(err.message, "error");
                  }
                }}
              >
                <Text style={ui.primaryButtonText}>Submit Leave Request</Text>
              </TouchableOpacity>
            </View>
          )}

          {kioskTab === "referral" && (
            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Kiosk Referral</Text>
              <Text style={ui.muted}>
                {kioskReferralData.teacher
                  ? `Teacher: ${kioskReferralData.teacher.fullName}`
                  : "Sign in a teacher first in Teacher Login tab."}
              </Text>
              <Text style={ui.label}>Referred person's name</Text>
              <TextInput
                style={ui.input}
                placeholder="Full name"
                placeholderTextColor={colors.muted}
                value={kioskReferralForm.name}
                onChangeText={(v) => setKioskReferralForm((p) => ({ ...p, name: v }))}
              />
              <Text style={ui.label}>Mobile number</Text>
              <TextInput
                style={ui.input}
                keyboardType="phone-pad"
                maxLength={10}
                placeholder="10-digit mobile"
                placeholderTextColor={colors.muted}
                value={kioskReferralForm.mobileNumber}
                onChangeText={(v) => setKioskReferralForm((p) => ({ ...p, mobileNumber: v }))}
              />
              <Text style={ui.label}>Class</Text>
              <TextInput
                style={ui.input}
                placeholder="e.g. Class 6"
                placeholderTextColor={colors.muted}
                value={kioskReferralForm.position}
                onChangeText={(v) => setKioskReferralForm((p) => ({ ...p, position: v }))}
              />
              <Text style={ui.label}>Details</Text>
              <TextInput
                style={ui.input}
                placeholder="Details"
                placeholderTextColor={colors.muted}
                value={kioskReferralForm.notes}
                onChangeText={(v) => setKioskReferralForm((p) => ({ ...p, notes: v }))}
              />
              <TouchableOpacity
                style={ui.primaryButton}
                onPress={async () => {
                  try {
                    const res = await apiRequest("/api/teacher-portal/referrals", {
                      method: "POST",
                      body: JSON.stringify(kioskReferralForm)
                    });
                    setKioskReferralForm({ name: "", mobileNumber: "", position: "", notes: "" });
                    showBanner(res.message, "success");
                    await Promise.all([loadCore(), loadKioskPortal(kioskMonth)]);
                  } catch (err) {
                    showBanner(err.message, "error");
                  }
                }}
              >
                <Text style={ui.primaryButtonText}>Submit Referral</Text>
              </TouchableOpacity>
            </View>
          )}

          {kioskTab === "resign" && (
            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Kiosk Resignation Application</Text>
              <Text style={ui.muted}>
                {kioskResignData.teacher
                  ? `Teacher: ${kioskResignData.teacher.fullName}`
                  : "Sign in a teacher first in Teacher Login tab."}
              </Text>
              <Text style={ui.label}>Last working date (min 30 days)</Text>
              <TextInput
                style={ui.input}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.muted}
                value={kioskResignForm.lastWorkingDate}
                onChangeText={(v) => setKioskResignForm((p) => ({ ...p, lastWorkingDate: v }))}
              />
              <Text style={ui.label}>Reason</Text>
              <TextInput
                style={ui.input}
                placeholder="Resignation reason"
                placeholderTextColor={colors.muted}
                value={kioskResignForm.reason}
                onChangeText={(v) => setKioskResignForm((p) => ({ ...p, reason: v }))}
              />
              <TouchableOpacity
                style={ui.primaryButton}
                onPress={async () => {
                  try {
                    const res = await apiRequest("/api/teacher-portal/resignations", {
                      method: "POST",
                      body: JSON.stringify(kioskResignForm)
                    });
                    setKioskResignForm((p) => ({ ...p, reason: "" }));
                    showBanner(res.message, "success");
                    await Promise.all([loadCore(), loadKioskPortal(kioskMonth)]);
                  } catch (err) {
                    showBanner(err.message, "error");
                  }
                }}
              >
                <Text style={ui.primaryButtonText}>Submit Resignation</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}

      {activeKey === "attendance-report" && (
        <View style={styles.stack}>
          <MonthSelector month={reportMonth} onChange={setReportMonth} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chipRow}>
              <TouchableOpacity
                style={[
                  ui.secondaryButton,
                  reportTeacherId === "all" && styles.chipActive
                ]}
                onPress={() => setReportTeacherId("all")}
              >
                <Text
                  style={[
                    ui.secondaryButtonText,
                    reportTeacherId === "all" && styles.chipActiveText
                  ]}
                >
                  All Teachers
                </Text>
              </TouchableOpacity>
              {teachers.map((t) => (
                <TouchableOpacity
                  key={t.id}
                  style={[
                    ui.secondaryButton,
                    reportTeacherId === String(t.id) && styles.chipActive
                  ]}
                  onPress={() => setReportTeacherId(String(t.id))}
                >
                  <Text
                    style={[
                      ui.secondaryButtonText,
                      reportTeacherId === String(t.id) && styles.chipActiveText
                    ]}
                  >
                    {t.fullName}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>

          <View style={ui.statGrid}>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{reportData.totals.present}</Text>
              <Text style={ui.statLabel}>Present</Text>
            </View>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{reportData.totals.absent}</Text>
              <Text style={ui.statLabel}>Absent</Text>
            </View>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{reportData.totals.average}%</Text>
              <Text style={ui.statLabel}>Attendance %</Text>
            </View>
          </View>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Teacher Summary</Text>
            {reportData.teacherSummary.map((row) => (
              <View key={row.teacherId} style={ui.subCard}>
                <View style={ui.rowBetween}>
                  <Text style={styles.rowTitle}>
                    {row.name} ({row.teacherId})
                  </Text>
                  <StatusPill
                    label={`${row.average}%`}
                    tone={row.average >= 75 ? "success" : "warning"}
                  />
                </View>
                <Text style={ui.muted}>
                  Present: {row.present} • Absent: {row.absent}
                </Text>
              </View>
            ))}
          </View>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Daily Report ({reportData.dailyReport.length})</Text>
            <TextInput
              style={ui.input}
              placeholder="Filter daily report by teacher name, ID, or status..."
              placeholderTextColor={colors.muted}
              value={reportSearch}
              onChangeText={setReportSearch}
            />
            {reportData.dailyReport
              .filter((row) => {
                const q = reportSearch.trim().toLowerCase();
                if (!q) return true;
                return `${row.teacherName} ${row.teacherId} ${row.date} ${row.status}`
                  .toLowerCase()
                  .includes(q);
              })
              .slice(0, 60)
              .map((row, idx) => (
              <View key={`${row.teacherId}-${row.date}-${idx}`} style={ui.subCard}>
                <View style={ui.rowBetween}>
                  <Text style={styles.rowTitle}>
                    {row.teacherName} • {formatDate(row.date)} ({row.day})
                  </Text>
                  <StatusPill label={row.status} tone={toneForStatus(row.status)} />
                </View>
                <Text style={ui.muted}>
                  In: {formatTime(row.loginTime)} • Out: {formatTime(row.logoutTime)}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {activeKey === "mentor" && (
        <View style={styles.stack}>
          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Assign Class Mentor</Text>
            <Text style={ui.label}>Select Teacher</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.chipRow}>
                {teachers.map((t) => (
                  <TouchableOpacity
                    key={t.id}
                    style={[
                      ui.secondaryButton,
                      assignForm.teacherId === String(t.id) && styles.chipActive
                    ]}
                    onPress={() => setAssignForm((p) => ({ ...p, teacherId: String(t.id) }))}
                  >
                    <Text
                      style={[
                        ui.secondaryButtonText,
                        assignForm.teacherId === String(t.id) && styles.chipActiveText
                      ]}
                    >
                      {t.fullName}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>

            <Text style={ui.label}>Class Number (1 to 10)</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.chipRow}>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => (
                  <TouchableOpacity
                    key={num}
                    style={[
                      ui.secondaryButton,
                      assignForm.classNumber === String(num) && styles.chipActive
                    ]}
                    onPress={() => setAssignForm((p) => ({ ...p, classNumber: String(num) }))}
                  >
                    <Text
                      style={[
                        ui.secondaryButtonText,
                        assignForm.classNumber === String(num) && styles.chipActiveText
                      ]}
                    >
                      Class {num}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>

            <TouchableOpacity
              style={[ui.primaryButton, busy && styles.disabled]}
              disabled={busy}
              onPress={handleAssignMentor}
            >
              <Text style={ui.primaryButtonText}>Assign Mentor</Text>
            </TouchableOpacity>
          </View>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Class Mentors ({mentors.length})</Text>
            {mentors.map((m) => (
              <View key={m.id} style={ui.subCard}>
                <View style={ui.rowBetween}>
                  <View style={styles.flex1}>
                    <Text style={styles.rowTitle}>Class {m.classNumber}</Text>
                    <Text style={ui.muted}>
                      Mentor: {m.teacherName} ({m.teacherId}) • Students: {m.studentCount}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={ui.secondaryButton}
                    onPress={() => openMentorStudents(m.classNumber)}
                  >
                    <Text style={ui.secondaryButtonText}>Students</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        </View>
      )}

      {activeKey === "drivers" && (
        <View style={styles.stack}>
          <TouchableOpacity
            style={ui.primaryButton}
            onPress={() => openDriverModal(null)}
          >
            <Text style={ui.primaryButtonText}>+ Add Driver</Text>
          </TouchableOpacity>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Driver Accounts & Live Tracking</Text>
            <TextInput
              style={ui.input}
              placeholder="Search driver by name, ID, phone, or route..."
              placeholderTextColor={colors.muted}
              value={driverSearch}
              onChangeText={setDriverSearch}
            />
            {drivers
              .filter((d) => {
                const q = driverSearch.trim().toLowerCase();
                if (!q) return true;
                return `${d.fullName} ${d.driverId} ${d.phone} ${d.assignedRouteName || ""}`
                  .toLowerCase()
                  .includes(q);
              })
              .map((d) => {
              const hasLoc = d.latitude !== null && d.longitude !== null;
              const statusLabel =
                d.routeStatus === "off_route"
                  ? "Off Route"
                  : d.routeStatus === "on_route"
                  ? "On Route"
                  : "Unassigned";
              return (
                <View key={d.id} style={ui.subCard}>
                  <View style={ui.rowBetween}>
                    <Text style={styles.rowTitle}>
                      {d.fullName} ({d.driverId})
                    </Text>
                    <StatusPill label={statusLabel} tone={toneForStatus(d.routeStatus)} />
                  </View>
                  <Text style={ui.muted}>Mobile: {d.phone}</Text>
                  <Text style={ui.muted}>
                    Route: {d.assignedRouteName || "Not set"} • Warnings: {d.warningCount} (New:{" "}
                    {d.unacknowledgedWarnings})
                  </Text>
                  {hasLoc ? (
                    <Text style={ui.muted}>
                      GPS: {Number(d.latitude).toFixed(5)}, {Number(d.longitude).toFixed(5)} •{" "}
                      {formatDateTime(d.locationUpdatedAt)}
                    </Text>
                  ) : null}
                  <View style={ui.rowWrap}>
                    <TouchableOpacity
                      style={ui.secondaryButton}
                      onPress={() => openDriverModal(d)}
                    >
                      <Text style={ui.secondaryButtonText}>Edit</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={ui.secondaryButton}
                      onPress={() => openRouteModal(d)}
                    >
                      <Text style={ui.secondaryButtonText}>Set Route</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={ui.secondaryButton}
                      onPress={() => openWarningsModal(d)}
                    >
                      <Text style={ui.secondaryButtonText}>Warnings</Text>
                    </TouchableOpacity>
                    {hasLoc ? (
                      <TouchableOpacity
                        style={ui.secondaryButton}
                        onPress={() =>
                          Linking.openURL(
                            `https://www.google.com/maps?q=${encodeURIComponent(
                              `${d.latitude},${d.longitude}`
                            )}`
                          )
                        }
                      >
                        <Text style={ui.goldLinkText}>Track Map</Text>
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity
                      style={styles.dangerButton}
                      onPress={() => handleDeactivateDriver(d)}
                    >
                      <Text style={ui.dangerButtonText}>Deactivate</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      )}

      {activeKey === "referrals" && (
        <View style={styles.stack}>
          <View style={ui.statGrid}>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{referralAdminData.summary.total}</Text>
              <Text style={ui.statLabel}>Referrals</Text>
            </View>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{referralAdminData.summary.pending}</Text>
              <Text style={ui.statLabel}>Pending</Text>
            </View>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>
                {formatSalary(referralAdminData.summary.totalRewardAmount)}
              </Text>
              <Text style={ui.statLabel}>Total Reward</Text>
            </View>
          </View>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Teacher Referrals</Text>
            {referralAdminData.referrals.map((item) => (
              <View key={item.id} style={ui.subCard}>
                <View style={ui.rowBetween}>
                  <Text style={styles.rowTitle}>{item.name}</Text>
                  <StatusPill
                    label={formatRequestStatus(item.rewardStatus)}
                    tone={toneForStatus(item.rewardStatus)}
                  />
                </View>
                <Text style={ui.muted}>
                  By: {item.teacherName} ({item.teacherId}) • Class: {item.position}
                </Text>
                <Text style={ui.muted}>
                  Mobile: {item.mobileNumber} • Reward: {formatSalary(item.rewardAmount)}
                </Text>
                {item.notes ? <Text style={ui.muted}>Details: {item.notes}</Text> : null}
                <TouchableOpacity
                  style={[ui.secondaryButton, { alignSelf: "flex-start" }]}
                  onPress={() => {
                    setRewardModalItem(item);
                    setRewardForm({
                      rewardStatus: item.rewardStatus || "approved",
                      rewardAmount: String(item.rewardAmount ?? 0),
                      rewardNotes: item.rewardNotes || ""
                    });
                  }}
                >
                  <Text style={ui.secondaryButtonText}>Set Reward</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        </View>
      )}

      {activeKey === "resignations" && (
        <View style={styles.stack}>
          <View style={ui.statGrid}>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{resignationAdminData.summary.total}</Text>
              <Text style={ui.statLabel}>Total</Text>
            </View>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{resignationAdminData.summary.pending}</Text>
              <Text style={ui.statLabel}>Pending</Text>
            </View>
            <View style={ui.statCard}>
              <Text style={ui.statValue}>{resignationAdminData.summary.approved}</Text>
              <Text style={ui.statLabel}>Approved</Text>
            </View>
          </View>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Teacher Resignation Applications</Text>
            {resignationAdminData.resignations.map((item) => (
              <View key={item.id} style={ui.subCard}>
                <View style={ui.rowBetween}>
                  <Text style={styles.rowTitle}>
                    {item.teacherName} ({item.teacherId})
                  </Text>
                  <StatusPill
                    label={formatRequestStatus(item.status)}
                    tone={toneForStatus(item.status)}
                  />
                </View>
                <Text style={ui.muted}>
                  Notice: {formatDate(item.noticeDate)} • LWD: {formatDate(item.lastWorkingDate)}
                </Text>
                <Text style={ui.muted}>{item.reason}</Text>
                <Text style={ui.muted}>
                  MD: {formatApprovalStep(item.mdStatus)} • Principal:{" "}
                  {formatApprovalStep(item.principalStatus)}
                </Text>
                <TouchableOpacity
                  style={[ui.secondaryButton, { alignSelf: "flex-start" }]}
                  onPress={() => {
                    setReviewModalItem(item);
                    setReviewStatus(item.status || "approved");
                  }}
                >
                  <Text style={ui.secondaryButtonText}>Review Status</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        </View>
      )}

      {activeKey === "notices" && (
        <View style={styles.stack}>
          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Publish New Notice</Text>
            <Text style={ui.label}>Notice Title</Text>
            <TextInput
              style={ui.input}
              placeholder="e.g. Winter Timing Update"
              placeholderTextColor={colors.muted}
              value={noticeForm.title}
              onChangeText={(v) => setNoticeForm((p) => ({ ...p, title: v }))}
            />
            <Text style={ui.label}>Message</Text>
            <TextInput
              style={[ui.input, ui.multiline]}
              multiline
              placeholder="Enter notice message..."
              placeholderTextColor={colors.muted}
              value={noticeForm.message}
              onChangeText={(v) => setNoticeForm((p) => ({ ...p, message: v }))}
            />
            <TouchableOpacity
              style={[ui.primaryButton, busy && styles.disabled]}
              disabled={busy}
              onPress={handleAddNotice}
            >
              <Text style={ui.primaryButtonText}>Publish Notice</Text>
            </TouchableOpacity>
          </View>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Published Notices</Text>
            {notices.map((n) => (
              <View key={n.id} style={ui.subCard}>
                <View style={ui.rowBetween}>
                  <Text style={styles.rowTitle}>{n.title}</Text>
                  <TouchableOpacity
                    style={styles.dangerButton}
                    onPress={() => handleDeleteNotice(n.id)}
                  >
                    <Text style={ui.dangerButtonText}>Delete</Text>
                  </TouchableOpacity>
                </View>
                <Text style={ui.muted}>{formatDateTime(n.createdAt)}</Text>
                <Text style={styles.bodyText}>{n.message}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {activeKey === "profile" && (
        <View style={ui.card}>
          <Text style={ui.pageTitle}>Owner Profile & Mobile Password</Text>
          <Text style={ui.muted}>Update the owner 10-digit mobile number & login password.</Text>

          <Text style={ui.label}>New 10-Digit Mobile Number</Text>
          <TextInput
            style={ui.input}
            keyboardType="phone-pad"
            maxLength={10}
            placeholder="10-digit mobile"
            placeholderTextColor={colors.muted}
            value={profileForm.mobile}
            onChangeText={(v) => setProfileForm((p) => ({ ...p, mobile: v }))}
          />
          <Text style={ui.label}>Current 10-Digit Password</Text>
          <TextInput
            style={ui.input}
            secureTextEntry
            keyboardType="phone-pad"
            maxLength={10}
            placeholder="Current password"
            placeholderTextColor={colors.muted}
            value={profileForm.password}
            onChangeText={(v) => setProfileForm((p) => ({ ...p, password: v }))}
          />
          <TouchableOpacity
            style={[ui.primaryButton, busy && styles.disabled]}
            disabled={busy}
            onPress={handleUpdateOwnerMobile}
          >
            <Text style={ui.primaryButtonText}>Save Owner Mobile</Text>
          </TouchableOpacity>
        </View>
      )}
      </ScrollView>

      <AppModal
        visible={teacherModalVisible}
        title={editingTeacherId ? "Edit Teacher" : "Add Teacher"}
        onClose={() => setTeacherModalVisible(false)}
      >
        <Text style={ui.label}>Full Name</Text>
        <TextInput
          style={ui.input}
          value={teacherForm.fullName}
          onChangeText={(v) => setTeacherForm((p) => ({ ...p, fullName: v }))}
        />
        <Text style={ui.label}>Teacher ID</Text>
        <TextInput
          style={ui.input}
          autoCapitalize="characters"
          value={teacherForm.username}
          onChangeText={(v) => setTeacherForm((p) => ({ ...p, username: v }))}
        />
        <Text style={ui.label}>Subject</Text>
        <TextInput
          style={ui.input}
          value={teacherForm.subject}
          onChangeText={(v) => setTeacherForm((p) => ({ ...p, subject: v }))}
        />
        <Text style={ui.label}>Class Teacher</Text>
        <TextInput
          style={ui.input}
          value={teacherForm.classTeacher}
          onChangeText={(v) => setTeacherForm((p) => ({ ...p, classTeacher: v }))}
        />
        <Text style={ui.label}>10-Digit Mobile</Text>
        <TextInput
          style={ui.input}
          keyboardType="phone-pad"
          maxLength={10}
          value={teacherForm.phone}
          onChangeText={(v) => setTeacherForm((p) => ({ ...p, phone: v }))}
        />
        <Text style={ui.label}>Monthly Salary</Text>
        <TextInput
          style={ui.input}
          keyboardType="numeric"
          value={teacherForm.salary}
          onChangeText={(v) => setTeacherForm((p) => ({ ...p, salary: v }))}
        />
        <TouchableOpacity style={ui.primaryButton} onPress={handleSaveTeacher}>
          <Text style={ui.primaryButtonText}>Save Teacher</Text>
        </TouchableOpacity>
      </AppModal>

      <AppModal
        visible={Boolean(mentorClassView)}
        title={`Class ${mentorClassView?.classNumber || ""} Students`}
        onClose={() => setMentorClassView(null)}
      >
        <Text style={ui.muted}>
          Mentor: {mentorClassView?.mentor?.teacherName} ({mentorClassView?.mentor?.teacherId})
        </Text>
        <Text style={ui.label}>Add Student (First Name & Mobile)</Text>
        <TextInput
          style={ui.input}
          placeholder="First name"
          placeholderTextColor={colors.muted}
          value={mentorStudentForm.firstName}
          onChangeText={(v) => setMentorStudentForm((p) => ({ ...p, firstName: v }))}
        />
        <TextInput
          style={ui.input}
          keyboardType="phone-pad"
          maxLength={10}
          placeholder="10-digit mobile"
          placeholderTextColor={colors.muted}
          value={mentorStudentForm.mobile}
          onChangeText={(v) => setMentorStudentForm((p) => ({ ...p, mobile: v }))}
        />
        <TouchableOpacity style={ui.primaryButton} onPress={handleAddMentorStudent}>
          <Text style={ui.primaryButtonText}>+ Add Student</Text>
        </TouchableOpacity>
        {(mentorClassView?.students || []).map((st) => (
          <View key={st.studentId} style={ui.subCard}>
            <Text style={styles.rowTitle}>{st.firstName}</Text>
            <Text style={ui.muted}>
              ID: {st.studentId} • Roll: {st.rollNumber}
            </Text>
          </View>
        ))}
      </AppModal>

      <AppModal
        visible={driverModalVisible}
        title={editingDriverId ? "Edit Driver" : "Add Driver"}
        onClose={() => setDriverModalVisible(false)}
      >
        <Text style={ui.label}>Driver ID</Text>
        <TextInput
          style={ui.input}
          autoCapitalize="characters"
          value={driverForm.driverId}
          onChangeText={(v) => setDriverForm((p) => ({ ...p, driverId: v }))}
        />
        <Text style={ui.label}>Full Name</Text>
        <TextInput
          style={ui.input}
          value={driverForm.fullName}
          onChangeText={(v) => setDriverForm((p) => ({ ...p, fullName: v }))}
        />
        <Text style={ui.label}>10-Digit Mobile (Password)</Text>
        <TextInput
          style={ui.input}
          keyboardType="phone-pad"
          maxLength={10}
          value={driverForm.mobile}
          onChangeText={(v) => setDriverForm((p) => ({ ...p, mobile: v }))}
        />
        <TouchableOpacity style={ui.primaryButton} onPress={handleSaveDriver}>
          <Text style={ui.primaryButtonText}>Save Driver</Text>
        </TouchableOpacity>
      </AppModal>

      <AppModal
        visible={Boolean(routeModalDriver)}
        title={`Set Route (${routeModalDriver?.driverId || ""})`}
        onClose={() => setRouteModalDriver(null)}
      >
        <Text style={ui.label}>Route Name</Text>
        <TextInput
          style={ui.input}
          placeholder="e.g. Route A - City Center"
          placeholderTextColor={colors.muted}
          value={routeForm.routeName}
          onChangeText={(v) => setRouteForm((p) => ({ ...p, routeName: v }))}
        />
        <Text style={ui.label}>Allowed Deviation (Meters, 20-5000)</Text>
        <TextInput
          style={ui.input}
          keyboardType="numeric"
          value={routeForm.toleranceMeters}
          onChangeText={(v) => setRouteForm((p) => ({ ...p, toleranceMeters: v }))}
        />
        <View style={ui.rowWrap}>
          {["100", "150", "300", "500"].map((m) => (
            <TouchableOpacity
              key={m}
              style={[
                ui.secondaryButton,
                routeForm.toleranceMeters === m && styles.chipActive
              ]}
              onPress={() => setRouteForm((p) => ({ ...p, toleranceMeters: m }))}
            >
              <Text
                style={[
                  ui.secondaryButtonText,
                  routeForm.toleranceMeters === m && styles.chipActiveText
                ]}
              >
                {m} m
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={ui.label}>Waypoints (one "lat, lng" per line)</Text>
        <TextInput
          style={[ui.input, ui.multiline]}
          multiline
          placeholder="26.912400, 75.787300"
          placeholderTextColor={colors.muted}
          value={routeForm.waypoints}
          onChangeText={(v) => setRouteForm((p) => ({ ...p, waypoints: v }))}
        />
        <TouchableOpacity style={ui.secondaryButton} onPress={handleAppendGpsWaypoint}>
          <Text style={ui.secondaryButtonText}>+ Append Current GPS Waypoint</Text>
        </TouchableOpacity>
        <View style={styles.btnRow}>
          <TouchableOpacity style={[ui.primaryButton, styles.flex1]} onPress={handleSaveRoute}>
            <Text style={ui.primaryButtonText}>Save Route</Text>
          </TouchableOpacity>
          {routeModalDriver?.assignedRouteName ? (
            <TouchableOpacity style={styles.dangerButton} onPress={handleClearRoute}>
              <Text style={ui.dangerButtonText}>Clear</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </AppModal>

      <AppModal
        visible={Boolean(warningsModalDriver)}
        title={`Off-Route Warnings (${warningsModalDriver?.driverId || ""})`}
        onClose={() => setWarningsModalDriver(null)}
      >
        {driverWarnings.length > 0 ? (
          <TouchableOpacity style={ui.secondaryButton} onPress={handleAcknowledgeWarnings}>
            <Text style={ui.secondaryButtonText}>Acknowledge All Warnings</Text>
          </TouchableOpacity>
        ) : null}
        {driverWarnings.length === 0 ? (
          <Text style={ui.muted}>No off-route warnings recorded.</Text>
        ) : (
          driverWarnings.map((w) => (
            <View key={w.id} style={ui.subCard}>
              <View style={ui.rowBetween}>
                <Text style={styles.rowTitle}>{w.routeName}</Text>
                <StatusPill
                  label={w.acknowledged ? "Acknowledged" : "New"}
                  tone={w.acknowledged ? "success" : "danger"}
                />
              </View>
              <Text style={ui.muted}>
                {formatDateTime(w.createdAt)} • +{w.deviationMeters} m (limit {w.toleranceMeters} m)
              </Text>
            </View>
          ))
        )}
      </AppModal>

      <AppModal
        visible={Boolean(rewardModalItem)}
        title={`Referral Reward (${rewardModalItem?.name || ""})`}
        onClose={() => setRewardModalItem(null)}
      >
        <Text style={ui.label}>Reward Status</Text>
        <View style={ui.rowWrap}>
          {["pending", "approved", "paid", "rejected"].map((st) => (
            <TouchableOpacity
              key={st}
              style={[
                ui.secondaryButton,
                rewardForm.rewardStatus === st && styles.chipActive
              ]}
              onPress={() => setRewardForm((p) => ({ ...p, rewardStatus: st }))}
            >
              <Text
                style={[
                  ui.secondaryButtonText,
                  rewardForm.rewardStatus === st && styles.chipActiveText
                ]}
              >
                {formatRequestStatus(st)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={ui.label}>Reward Amount (INR)</Text>
        <TextInput
          style={ui.input}
          keyboardType="numeric"
          value={rewardForm.rewardAmount}
          onChangeText={(v) => setRewardForm((p) => ({ ...p, rewardAmount: v }))}
        />
        <Text style={ui.label}>Notes</Text>
        <TextInput
          style={ui.input}
          value={rewardForm.rewardNotes}
          onChangeText={(v) => setRewardForm((p) => ({ ...p, rewardNotes: v }))}
        />
        <TouchableOpacity style={ui.primaryButton} onPress={handleSaveReward}>
          <Text style={ui.primaryButtonText}>Save Reward</Text>
        </TouchableOpacity>
      </AppModal>

      <AppModal
        visible={Boolean(reviewModalItem)}
        title={`Review Resignation (${reviewModalItem?.teacherName || ""})`}
        onClose={() => setReviewModalItem(null)}
      >
        <Text style={ui.label}>Decision Status</Text>
        <View style={ui.rowWrap}>
          {[
            { value: "pending_md", label: "Pending MD" },
            { value: "pending_principal", label: "Pending Principal" },
            { value: "approved", label: "Approved" },
            { value: "rejected", label: "Rejected" }
          ].map((opt) => (
            <TouchableOpacity
              key={opt.value}
              style={[
                ui.secondaryButton,
                reviewStatus === opt.value && styles.chipActive
              ]}
              onPress={() => setReviewStatus(opt.value)}
            >
              <Text
                style={[
                  ui.secondaryButtonText,
                  reviewStatus === opt.value && styles.chipActiveText
                ]}
              >
                {opt.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <TouchableOpacity style={ui.primaryButton} onPress={handleReviewResignation}>
          <Text style={ui.primaryButtonText}>Update Status</Text>
        </TouchableOpacity>
      </AppModal>
    </PortalShell>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 14
  },
  chipRow: {
    flexDirection: "row",
    gap: 8
  },
  btnRow: {
    flexDirection: "row",
    gap: 10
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
  goldText: {
    color: colors.gold,
    fontSize: 13,
    fontWeight: "700"
  },
  bodyText: {
    color: colors.ink,
    fontSize: 13,
    lineHeight: 19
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
  }
});
