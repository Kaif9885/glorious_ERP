import React, { useEffect, useState } from "react";
import {
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { colors, ui } from "../theme";
import { getApiBaseUrl, setApiBaseUrl } from "../api/client";
import { AppModal } from "../components/PortalShell";
import UserGuideModal from "../components/UserGuideModal";

const VISITOR_URL = "https://glorioushigh-tech-school.netlify.app/";

const ROLE_CARDS = [
  {
    key: "student",
    title: "Student",
    subtitle: "Monthly Attendance & Notices",
    icon: "book-outline"
  },
  {
    key: "teacher",
    title: "Teacher",
    subtitle: "Attendance, Leave & Mentor",
    icon: "school-outline"
  },
  {
    key: "driver",
    title: "Driver",
    subtitle: "Check-in, Live Route & Notices",
    icon: "bus-outline"
  },
  {
    key: "owner",
    title: "Owner",
    subtitle: "Administration & Reports",
    icon: "shield-checkmark-outline"
  },
  {
    key: "visitor",
    title: "Visitor",
    subtitle: "Explore School & Admissions",
    icon: "information-circle-outline"
  }
];

export default function WelcomeScreen({ onSelectRole }) {
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [serverUrl, setServerUrl] = useState("");
  const [savedNotice, setSavedNotice] = useState("");

  useEffect(() => {
    getApiBaseUrl().then(setServerUrl).catch(() => {});
  }, []);

  async function saveServerUrl() {
    const next = await setApiBaseUrl(serverUrl);
    setServerUrl(next);
    setSavedNotice(`Saved: ${next}`);
    setTimeout(() => {
      setSavedNotice("");
      setServerModalOpen(false);
    }, 700);
  }

  return (
    <SafeAreaView style={ui.screen}>
      <ScrollView contentContainerStyle={styles.container}>
        <TouchableOpacity
          style={styles.serverChip}
          onPress={() => setServerModalOpen(true)}
        >
          <Ionicons name="server-outline" size={14} color={colors.gold} />
          <Text style={styles.serverChipText} numberOfLines={1}>
            Server: {serverUrl || "localhost:3000"}
          </Text>
        </TouchableOpacity>

        <View style={styles.hero}>
          <View style={styles.logoRing}>
            <Image
              source={require("../../assets/ghsc-logo-transparent.png")}
              style={styles.logoImage}
            />
          </View>
          <View style={styles.eyebrow}>
            <Text style={styles.eyebrowText}>GLORIOUS HIGH-TECH SCHOOL</Text>
          </View>
          <Text style={styles.heroTitle}>Welcome to the School Portal</Text>
          <Text style={[ui.muted, { textAlign: "center", maxWidth: 320 }]}>
            Select your role below to sign in with your registered 10-digit mobile number.
          </Text>
        </View>

        <View style={styles.grid}>
          {ROLE_CARDS.map((role) => (
            <TouchableOpacity
              key={role.key}
              style={styles.roleCard}
              activeOpacity={0.85}
              onPress={() => (role.key === "visitor" ? Linking.openURL(VISITOR_URL).catch(() => {}) : onSelectRole(role.key))}
            >
              <View style={styles.roleIconCircle}>
                <Ionicons name={role.icon} size={30} color={colors.gold} />
              </View>
              <Text style={styles.roleTitle}>{role.title}</Text>
              <Text style={styles.roleSub}>{role.subtitle}</Text>
              <View style={styles.selectPill}>
                <Text style={styles.selectPillText}>Select</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>

      <AppModal
        visible={serverModalOpen}
        title="Backend Server URL"
        onClose={() => setServerModalOpen(false)}
      >
        <Text style={ui.muted}>
          For Expo Go on a physical phone, enter your PC's local IP (e.g. http://192.168.1.5:3000) or your deployed HTTPS URL.
        </Text>
        <Text style={ui.label}>Server URL</Text>
        <TextInput
          style={ui.input}
          value={serverUrl}
          onChangeText={setServerUrl}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="http://192.168.1.5:3000"
          placeholderTextColor={colors.muted}
        />
        {savedNotice ? <Text style={ui.successBanner}>{savedNotice}</Text> : null}
        <View style={ui.rowWrap}>
          <TouchableOpacity style={[ui.primaryButton, { flex: 1 }]} onPress={saveServerUrl}>
            <Text style={ui.primaryButtonText}>Save URL</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={ui.secondaryButton}
            onPress={() => setServerModalOpen(false)}
          >
            <Text style={ui.secondaryButtonText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </AppModal>
      <UserGuideModal storageSuffix="welcome" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: 20,
    justifyContent: "center",
    gap: 24
  },
  serverChip: {
    alignSelf: "flex-end",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    maxWidth: "85%",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.cardAlt
  },
  serverChipText: {
    color: colors.muted,
    fontSize: 11
  },
  hero: {
    alignItems: "center",
    gap: 10
  },
  logoRing: {
    width: 88,
    height: 88,
    borderRadius: 44,
    padding: 12,
    borderWidth: 1,
    borderColor: "rgba(244, 181, 47, 0.45)",
    backgroundColor: colors.input,
    alignItems: "center",
    justifyContent: "center"
  },
  logoImage: {
    width: "100%",
    height: "100%",
    resizeMode: "contain"
  },
  eyebrow: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(244, 181, 47, 0.35)",
    backgroundColor: colors.cardAlt
  },
  eyebrowText: {
    color: colors.gold,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.9
  },
  heroTitle: {
    color: colors.heading,
    fontSize: 24,
    fontWeight: "700",
    textAlign: "center"
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12
  },
  roleCard: {
    width: "48%",
    flexGrow: 1,
    minWidth: 145,
    paddingVertical: 20,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    alignItems: "center",
    gap: 10
  },
  roleIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: "rgba(244, 181, 47, 0.4)",
    backgroundColor: colors.input,
    alignItems: "center",
    justifyContent: "center"
  },
  roleTitle: {
    color: colors.heading,
    fontSize: 16,
    fontWeight: "700"
  },
  roleSub: {
    color: colors.muted,
    fontSize: 11,
    textAlign: "center",
    lineHeight: 15
  },
  selectPill: {
    marginTop: 4,
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#354a3f",
    backgroundColor: colors.input
  },
  selectPillText: {
    color: "#cdd8d1",
    fontSize: 11,
    fontWeight: "700"
  }
});
