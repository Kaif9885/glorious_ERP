import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import * as Location from "expo-location";
import { apiRequest } from "../api/client";
import { colors, ui } from "../theme";
import { MonthSelector, PortalShell, StatusPill } from "../components/PortalShell";
import {
  currentMonthString,
  formatDate,
  formatDateTime,
  formatDuration,
  formatTime,
  getCurrentGpsLocation
} from "../utils/format";

const NAV_ITEMS = [
  { key: "check-in", label: "Driver Check-in", icon: "checkmark-circle-outline" },
  { key: "my-attendance", label: "My Attendance", icon: "calendar-outline" },
  { key: "location", label: "Live Location", icon: "navigate-outline" },
  { key: "notices", label: "School Notices", icon: "megaphone-outline" }
];

export default function DriverDashboard({ onLogout }) {
  const [activePage, setActivePage] = useState("check-in");
  const [driver, setDriver] = useState(null);
  const [month, setMonth] = useState(currentMonthString());
  const [attendance, setAttendance] = useState({ today: "", todayRecord: null, records: [] });
  const [attError, setAttError] = useState("");
  const [attStatus, setAttStatus] = useState("");
  const [attBusy, setAttBusy] = useState(false);

  const [routeNote, setRouteNote] = useState("");
  const [liveState, setLiveState] = useState({ location: null, assignedRoute: null, warnings: [] });
  const [isSharing, setIsSharing] = useState(false);
  const [locError, setLocError] = useState("");
  const [locStatus, setLocStatus] = useState("");
  const [notices, setNotices] = useState([]);
  const [refreshing, setRefreshing] = useState(false);

  const watchSubRef = useRef(null);
  const lastSentAtRef = useRef(0);
  const sharingRef = useRef(false);

  const stopWatcher = useCallback(() => {
    sharingRef.current = false;
    if (watchSubRef.current) {
      watchSubRef.current.remove();
      watchSubRef.current = null;
    }
  }, []);

  const loadAll = useCallback(async (selectedMonth = month) => {
    const [meRes, attRes, locRes, noticeRes] = await Promise.all([
      apiRequest("/api/driver/me"),
      apiRequest(`/api/driver/attendance/my?month=${encodeURIComponent(selectedMonth)}`),
      apiRequest("/api/driver/location"),
      apiRequest("/api/driver/notices")
    ]);
    setDriver(meRes.driver);
    setAttendance(attRes);
    setLiveState(locRes);
    if (locRes.location?.routeNote) setRouteNote(locRes.location.routeNote);
    setIsSharing(Boolean(locRes.location?.isSharing));
    setNotices(noticeRes.notices || []);
  }, [month]);

  useEffect(() => {
    loadAll(month).catch((err) => setAttError(err.message));
  }, [month, loadAll]);

  useEffect(() => () => stopWatcher(), [stopWatcher]);

  async function onRefresh() {
    setRefreshing(true);
    try {
      await loadAll(month);
    } catch (err) {
      setAttError(err.message);
    }
    setRefreshing(false);
  }

  async function handleCheck(action) {
    setAttError("");
    setAttBusy(true);
    try {
      const location = await getCurrentGpsLocation();
      const res = await apiRequest(`/api/driver/attendance/${action}`, {
        method: "POST",
        body: JSON.stringify({ location })
      });
      setAttStatus(res.message);
      const attRes = await apiRequest(`/api/driver/attendance/my?month=${encodeURIComponent(month)}`);
      setAttendance(attRes);
    } catch (err) {
      setAttError(err.message);
    } finally {
      setAttBusy(false);
    }
  }

  async function sendGpsCoords(coords) {
    setLocError("");
    const res = await apiRequest("/api/driver/location", {
      method: "POST",
      body: JSON.stringify({
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracy: coords.accuracy,
        routeNote
      })
    });
    setLiveState({
      location: res.location,
      assignedRoute: res.assignedRoute,
      warnings: res.warnings || []
    });
    setLocStatus(res.location?.routeStatus === "off_route" ? "" : res.message);
  }

  async function handleToggleSharing() {
    setLocError("");
    if (isSharing) {
      stopWatcher();
      setIsSharing(false);
      try {
        const res = await apiRequest("/api/driver/location/stop", { method: "POST" });
        setLocStatus(res.message);
        const locRes = await apiRequest("/api/driver/location");
        setLiveState(locRes);
      } catch (err) {
        setLocError(err.message);
      }
      return;
    }

    try {
      setLocStatus("Starting live GPS sharing...");
      const firstLoc = await getCurrentGpsLocation();
      sharingRef.current = true;
      setIsSharing(true);
      lastSentAtRef.current = Date.now();
      await sendGpsCoords(firstLoc);
      watchSubRef.current = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 10 },
        (pos) => {
          if (!sharingRef.current) return;
          const now = Date.now();
          if (now - lastSentAtRef.current < 5000) return;
          lastSentAtRef.current = now;
          sendGpsCoords(pos.coords).catch((err) => setLocError(err.message));
        }
      );
    } catch (err) {
      stopWatcher();
      setIsSharing(false);
      setLocStatus("");
      setLocError(err.message);
    }
  }

  async function handleUpdateOnce() {
    setLocError("");
    try {
      const coords = await getCurrentGpsLocation();
      lastSentAtRef.current = Date.now();
      await sendGpsCoords(coords);
    } catch (err) {
      setLocError(err.message);
    }
  }

  async function handleLogout() {
    stopWatcher();
    try {
      await apiRequest("/api/driver/logout", { method: "POST" });
    } catch {
      // ignore
    }
    onLogout();
  }

  const todayRec = attendance.todayRecord;
  const loc = liveState.location;
  const route = liveState.assignedRoute;

  return (
    <PortalShell
      title="Driver Dashboard"
      subtitle={driver ? `${driver.fullName} · ${driver.username}` : "Driver"}
      navItems={NAV_ITEMS}
      activeKey={activePage}
      onSelect={setActivePage}
      onLogout={handleLogout}
    >
      <ScrollView
        contentContainerStyle={ui.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gold} />}
      >
        {activePage === "check-in" ? (
          <View style={{ gap: 12 }}>
            <Text style={ui.pageTitle}>Driver Attendance</Text>
            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Today's Attendance</Text>
              <Text style={ui.successBanner}>
                {!todayRec
                  ? "Check-in abhi record nahi hua hai."
                  : todayRec.checkOut
                    ? "Aaj ki attendance complete ho gayi hai."
                    : "Aaj ka check-in record ho gaya hai. Check-out karne ke liye neeche click karein."}
              </Text>
              {attStatus && !attError ? <Text style={ui.muted}>{attStatus}</Text> : null}
              {attError ? <Text style={ui.errorBanner}>{attError}</Text> : null}

              <View style={ui.subCard}>
                <View style={ui.rowBetween}>
                  <Text style={ui.muted}>Date</Text>
                  <Text style={styles.val}>{formatDate(attendance.today)}</Text>
                </View>
                <View style={ui.rowBetween}>
                  <Text style={ui.muted}>Check-in</Text>
                  <Text style={styles.val}>{formatTime(todayRec?.checkIn)}</Text>
                </View>
                <View style={ui.rowBetween}>
                  <Text style={ui.muted}>Check-out</Text>
                  <Text style={styles.val}>{formatTime(todayRec?.checkOut)}</Text>
                </View>
                <View style={ui.rowBetween}>
                  <Text style={ui.muted}>Total Time</Text>
                  <Text style={[styles.val, { color: colors.gold }]}>
                    {todayRec ? formatDuration(todayRec.checkIn, todayRec.checkOut) : "—"}
                  </Text>
                </View>
              </View>

              <View style={ui.rowWrap}>
                <TouchableOpacity
                  style={[ui.primaryButton, { flex: 1, opacity: todayRec || attBusy ? 0.5 : 1 }]}
                  disabled={Boolean(todayRec) || attBusy}
                  onPress={() => handleCheck("check-in")}
                >
                  <Text style={ui.primaryButtonText}>
                    {attBusy && !todayRec ? "Checking location..." : todayRec ? "Checked in" : "Check in"}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[ui.secondaryButton, { flex: 1, opacity: !todayRec || todayRec?.checkOut || attBusy ? 0.5 : 1 }]}
                  disabled={!todayRec || Boolean(todayRec?.checkOut) || attBusy}
                  onPress={() => handleCheck("check-out")}
                >
                  <Text style={ui.secondaryButtonText}>
                    {attBusy && todayRec ? "Checking location..." : todayRec?.checkOut ? "Checked out" : "Check out"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        ) : null}

        {activePage === "my-attendance" ? (
          <View style={{ gap: 12 }}>
            <Text style={ui.pageTitle}>My Attendance</Text>
            <MonthSelector month={month} onChange={setMonth} />
            <View style={ui.card}>
              {attendance.records.length ? (
                attendance.records.map((rec) => (
                  <View key={rec.date} style={ui.subCard}>
                    <View style={ui.rowBetween}>
                      <Text style={styles.val}>{formatDate(rec.date)}</Text>
                      <StatusPill label={rec.status} tone="success" />
                    </View>
                    <Text style={ui.muted}>
                      In: {formatTime(rec.checkIn)} · Out: {formatTime(rec.checkOut)}
                    </Text>
                  </View>
                ))
              ) : (
                <Text style={ui.muted}>Is month ka attendance record nahi hai.</Text>
              )}
            </View>
          </View>
        ) : null}

        {activePage === "location" ? (
          <View style={{ gap: 12 }}>
            <Text style={ui.pageTitle}>Live Location Tracking</Text>
            <View style={ui.card}>
              <View style={ui.rowBetween}>
                <Text style={ui.sectionTitle}>GPS Status</Text>
                <StatusPill
                  label={isSharing ? "Sharing live" : "Offline"}
                  tone={isSharing ? "success" : "danger"}
                />
              </View>

              <Text style={ui.label}>Bus / Route label (optional)</Text>
              <TextInput
                style={ui.input}
                value={routeNote}
                onChangeText={setRouteNote}
                placeholder="For example, Bus 1 - Main Gate"
                placeholderTextColor={colors.muted}
                maxLength={100}
              />

              <View style={ui.rowWrap}>
                <TouchableOpacity
                  style={[isSharing ? ui.secondaryButton : ui.primaryButton, { flex: 1 }]}
                  onPress={handleToggleSharing}
                >
                  <Text style={isSharing ? ui.secondaryButtonText : ui.primaryButtonText}>
                    {isSharing ? "Stop Live Sharing" : "Start Live Sharing"}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity style={ui.secondaryButton} onPress={handleUpdateOnce}>
                  <Text style={ui.secondaryButtonText}>Update Now</Text>
                </TouchableOpacity>
              </View>

              {locStatus ? <Text style={ui.successBanner}>{locStatus}</Text> : null}
              {loc?.routeStatus === "off_route" && route ? (
                <Text style={ui.errorBanner}>
                  WARNING: You are off your assigned route ({route.routeName}) by {loc.deviationMeters} m (allowed: {route.toleranceMeters} m). Return to route.
                </Text>
              ) : null}
              {locError ? <Text style={ui.errorBanner}>{locError}</Text> : null}

              <View style={ui.subCard}>
                <Text style={ui.label}>Assigned Route</Text>
                {route ? (
                  <Text style={ui.muted}>
                    {route.routeName} · {route.waypoints?.length || 0} stops · Corridor {route.toleranceMeters} m ·{" "}
                    {loc?.routeStatus === "on_route"
                      ? `On Route (${loc.deviationMeters ?? 0} m)`
                      : loc?.routeStatus === "off_route"
                        ? `OFF ROUTE (${loc.deviationMeters ?? 0} m)`
                        : "Waiting for GPS"}
                  </Text>
                ) : (
                  <Text style={ui.muted}>No route assigned yet by school administrator.</Text>
                )}
              </View>

              {loc ? (
                <View style={ui.subCard}>
                  <View style={ui.rowBetween}>
                    <Text style={ui.muted}>Coordinates</Text>
                    <Text style={styles.val}>
                      {Number(loc.latitude).toFixed(5)}, {Number(loc.longitude).toFixed(5)}
                    </Text>
                  </View>
                  <View style={ui.rowBetween}>
                    <Text style={ui.muted}>Updated</Text>
                    <Text style={styles.val}>{formatDateTime(loc.updatedAt)}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() =>
                      Linking.openURL(`https://www.google.com/maps?q=${loc.latitude},${loc.longitude}`)
                    }
                  >
                    <Text style={ui.goldLinkText}>Open in Google Maps</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>

            <View style={ui.card}>
              <Text style={ui.sectionTitle}>Off-Route Warnings</Text>
              {liveState.warnings?.length ? (
                liveState.warnings.map((w) => (
                  <View key={w.id} style={ui.subCard}>
                    <View style={ui.rowBetween}>
                      <Text style={styles.val}>{w.routeName}</Text>
                      <StatusPill
                        label={w.acknowledged ? "Acknowledged" : "Warning"}
                        tone={w.acknowledged ? "success" : "danger"}
                      />
                    </View>
                    <Text style={ui.muted}>
                      {w.deviationMeters} m away (limit {w.toleranceMeters} m) · {formatDateTime(w.createdAt)}
                    </Text>
                  </View>
                ))
              ) : (
                <Text style={ui.muted}>No off-route warnings recorded.</Text>
              )}
            </View>
          </View>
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
                <Text style={ui.muted}>Abhi koi notice nahi hai.</Text>
              </View>
            )}
          </View>
        ) : null}
      </ScrollView>
    </PortalShell>
  );
}

const styles = StyleSheet.create({
  val: {
    color: colors.heading,
    fontSize: 13,
    fontWeight: "700"
  },
  noticeBody: {
    color: "#d0dad4",
    fontSize: 13,
    lineHeight: 19
  }
});
