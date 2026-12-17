import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { apiRequest, getAuthToken, setAuthToken } from "./src/api/client";
import DriverDashboard from "./src/screens/DriverDashboard";
import LoginScreen from "./src/screens/LoginScreen";
import OwnerDashboard from "./src/screens/OwnerDashboard";
import StudentDashboard from "./src/screens/StudentDashboard";
import TeacherDashboard from "./src/screens/TeacherDashboard";
import WelcomeScreen from "./src/screens/WelcomeScreen";
import { colors } from "./src/theme";

export default function App() {
  const [booting, setBooting] = useState(true);
  const [selectedRole, setSelectedRole] = useState(null);
  const [user, setUser] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await getAuthToken();
        if (token) {
          const data = await apiRequest("/api/me");
          if (active && data?.user) {
            setUser(data.user);
          }
        }
      } catch {
        await setAuthToken(null);
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = useCallback(async () => {
    await setAuthToken(null);
    setUser(null);
    setSelectedRole(null);
  }, []);

  let content = null;
  if (booting) {
    content = (
      <View style={styles.splash}>
        <ActivityIndicator size="large" color={colors.gold} />
        <Text style={styles.splashText}>Loading Glorious High-Tech School...</Text>
      </View>
    );
  } else if (!user) {
    content = selectedRole ? (
      <LoginScreen
        role={selectedRole}
        onBack={() => setSelectedRole(null)}
        onLoginSuccess={(loggedUser) => {
          setUser(loggedUser);
        }}
      />
    ) : (
      <WelcomeScreen onSelectRole={(roleKey) => setSelectedRole(roleKey)} />
    );
  } else if (user.role === "student") {
    content = <StudentDashboard onLogout={handleLogout} />;
  } else if (user.role === "teacher") {
    content = <TeacherDashboard user={user} onLogout={handleLogout} />;
  } else if (user.role === "driver") {
    content = <DriverDashboard onLogout={handleLogout} />;
  } else if (user.role === "admin") {
    content = <OwnerDashboard user={user} onLogout={handleLogout} />;
  } else {
    content = <WelcomeScreen onSelectRole={(roleKey) => setSelectedRole(roleKey)} />;
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" backgroundColor={colors.page} />
      {content}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: colors.page,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    padding: 24
  },
  splashText: {
    color: colors.muted,
    fontSize: 13
  }
});
