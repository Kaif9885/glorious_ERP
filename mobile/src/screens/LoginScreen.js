import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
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
import { apiRequest, setAuthToken } from "../api/client";

const ROLE_META = {
  student: {
    title: "Student Login",
    idLabel: "Student ID",
    placeholder: "For example, STU001",
    icon: "book-outline",
    defaultId: ""
  },
  teacher: {
    title: "Teacher Login",
    idLabel: "Teacher ID",
    placeholder: "For example, T001",
    icon: "school-outline",
    defaultId: ""
  },
  driver: {
    title: "Driver Login",
    idLabel: "Driver ID",
    placeholder: "For example, D001",
    icon: "bus-outline",
    defaultId: ""
  },
  owner: {
    title: "Owner Login",
    idLabel: "Owner ID",
    placeholder: "admin",
    icon: "shield-checkmark-outline",
    defaultId: "admin"
  }
};

export default function LoginScreen({ role, onBack, onLoginSuccess }) {
  const meta = ROLE_META[role] || ROLE_META.student;
  const [username, setUsername] = useState(meta.defaultId);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [challenge, setChallenge] = useState({ challengeId: "", question: "Loading..." });
  const [securityCode, setSecurityCode] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadSecurityCode = useCallback(async () => {
    setChallenge((prev) => ({ ...prev, question: "Loading..." }));
    try {
      const next = await apiRequest("/api/security-code", { method: "POST" });
      setChallenge(next);
    } catch (err) {
      setChallenge({ challengeId: "", question: "Unavailable" });
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    setUsername(meta.defaultId);
    setPassword("");
    setSecurityCode("");
    setError("");
    loadSecurityCode();
  }, [role, meta.defaultId, loadSecurityCode]);

  async function handleLogin() {
    setError("");
    setSubmitting(true);
    try {
      const data = await apiRequest("/api/login", {
        method: "POST",
        body: JSON.stringify({
          role,
          username: username.trim(),
          password: password.trim(),
          challengeId: challenge.challengeId,
          securityCode: securityCode.trim(),
          client: "mobile"
        })
      });
      if (!data.token || !data.user) {
        throw new Error("Server did not return a mobile session token.");
      }
      await setAuthToken(data.token);
      onLoginSuccess(data.user);
    } catch (err) {
      setError(err.message);
      setSecurityCode("");
      await loadSecurityCode();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={ui.screen}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <TouchableOpacity style={styles.backButton} onPress={onBack}>
            <Ionicons name="arrow-back" size={18} color={colors.gold} />
            <Text style={ui.goldLinkText}>Back to roles</Text>
          </TouchableOpacity>

          <View style={styles.card}>
            <View style={styles.header}>
              <View style={styles.iconCircle}>
                <Ionicons name={meta.icon} size={22} color={colors.gold} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>{meta.title}</Text>
                <Text style={ui.muted}>
                  {role === "student"
                    ? "Enter your Student ID, password, and security code."
                    : "Enter your ID, password, and security code."}
                </Text>
              </View>
            </View>

            <View style={{ gap: 8 }}>
              <Text style={ui.label}>{meta.idLabel}</Text>
              <TextInput
                style={ui.input}
                value={username}
                onChangeText={setUsername}
                placeholder={meta.placeholder}
                placeholderTextColor={colors.muted}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={30}
              />

              <Text style={ui.label}>Password (10-digit mobile number)</Text>
              <View style={styles.passwordWrap}>
                <TextInput
                  style={[ui.input, { flex: 1, paddingRight: 44 }]}
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Enter your 10-digit mobile number"
                  placeholderTextColor={colors.muted}
                  keyboardType="number-pad"
                  secureTextEntry={!showPassword}
                  maxLength={10}
                />
                <TouchableOpacity
                  style={styles.eyeButton}
                  onPress={() => setShowPassword((prev) => !prev)}
                  hitSlop={8}
                  accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                >
                  <Ionicons
                    name={showPassword ? "eye-off-outline" : "eye-outline"}
                    size={18}
                    color={colors.gold}
                  />
                </TouchableOpacity>
              </View>

              <View style={[ui.rowBetween, { marginTop: 4 }]}>
                <Text style={ui.label}>Security Code</Text>
                <Ionicons name="lock-closed-outline" size={16} color={colors.gold} />
              </View>
              <View style={styles.securityRow}>
                <View style={styles.challengeBox}>
                  <Text style={styles.challengeText}>{challenge.question}</Text>
                  <TouchableOpacity style={styles.refreshButton} onPress={loadSecurityCode}>
                    <Text style={styles.refreshText}>Refresh</Text>
                  </TouchableOpacity>
                </View>
                <TextInput
                  style={[ui.input, { flex: 1 }]}
                  value={securityCode}
                  onChangeText={setSecurityCode}
                  placeholder="Answer"
                  placeholderTextColor={colors.muted}
                  keyboardType="number-pad"
                  returnKeyType="done"
                  onSubmitEditing={handleLogin}
                  maxLength={6}
                />
              </View>

              {error ? <Text style={[ui.errorBanner, { marginTop: 4 }]}>{error}</Text> : null}

              <TouchableOpacity
                style={[ui.primaryButton, { marginTop: 8, opacity: submitting ? 0.7 : 1 }]}
                onPress={handleLogin}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator color={colors.goldText} />
                ) : (
                  <Text style={ui.primaryButtonText}>Login</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: 20,
    justifyContent: "center",
    gap: 14
  },
  backButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start"
  },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    padding: 20,
    gap: 16
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.line
  },
  iconCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    borderColor: "rgba(244, 181, 47, 0.45)",
    backgroundColor: colors.input,
    alignItems: "center",
    justifyContent: "center"
  },
  title: {
    color: colors.heading,
    fontSize: 18,
    fontWeight: "700",
    marginBottom: 2
  },
  securityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8
  },
  challengeBox: {
    flex: 1.25,
    minHeight: 42,
    paddingHorizontal: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.cardAlt,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6
  },
  challengeText: {
    color: colors.gold,
    fontSize: 14,
    fontWeight: "700"
  },
  refreshButton: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.line
  },
  refreshText: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "600"
  },
  passwordWrap: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center"
  },
  eyeButton: {
    position: "absolute",
    right: 10,
    padding: 6
  }
});
