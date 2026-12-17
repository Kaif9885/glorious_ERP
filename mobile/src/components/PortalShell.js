import React, { useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { colors, ui } from "../theme";
import { currentMonthString, formatMonthLabel, shiftMonth } from "../utils/format";

export function StatusPill({ label, tone = "danger" }) {
  const borderColor = tone === "success"
    ? colors.greenBorder
    : tone === "warning"
      ? colors.gold
      : colors.red;
  const textColor = tone === "success"
    ? colors.green
    : tone === "warning"
      ? colors.gold
      : "#f17d65";
  return (
    <View style={[styles.pill, { borderColor }]}>
      <Text style={[styles.pillText, { color: textColor }]}>{label}</Text>
    </View>
  );
}

export function MonthSelector({ month, onChange }) {
  const isCurrent = month === currentMonthString();
  return (
    <View style={[ui.card, styles.monthBar]}>
      <TouchableOpacity
        style={styles.monthArrow}
        onPress={() => onChange(shiftMonth(month, -1))}
      >
        <Ionicons name="chevron-back" size={18} color={colors.gold} />
      </TouchableOpacity>
      <View style={styles.monthCenter}>
        <Text style={styles.monthText}>{formatMonthLabel(month)}</Text>
        {!isCurrent ? (
          <TouchableOpacity
            style={styles.thisMonthChip}
            onPress={() => onChange(currentMonthString())}
          >
            <Text style={styles.thisMonthText}>This Month</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <TouchableOpacity
        style={styles.monthArrow}
        onPress={() => onChange(shiftMonth(month, 1))}
      >
        <Ionicons name="chevron-forward" size={18} color={colors.gold} />
      </TouchableOpacity>
    </View>
  );
}

export function AppModal({ visible, title, onClose, children }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={ui.modalBackdrop}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View style={ui.modalCard}>
          <View style={[ui.rowBetween, { marginBottom: 12 }]}>
            <Text style={ui.sectionTitle}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={22} color={colors.muted} />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function PortalShell({
  title,
  subtitle,
  navItems,
  activeKey,
  onSelect,
  onLogout,
  extraTopAction,
  children
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <SafeAreaView style={ui.screen} edges={["top", "left", "right"]}>
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.menuButton}
          onPress={() => setMenuOpen(true)}
          accessibilityLabel="Open menu"
        >
          <Ionicons name="menu" size={22} color={colors.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.topTitle} numberOfLines={1}>{title}</Text>
          {subtitle ? <Text style={styles.topSubtitle} numberOfLines={1}>{subtitle}</Text> : null}
        </View>
        {extraTopAction}
        <TouchableOpacity style={styles.logoutChip} onPress={onLogout}>
          <Ionicons name="log-out-outline" size={16} color={colors.ink} />
          <Text style={styles.logoutText}>Log Out</Text>
        </TouchableOpacity>
      </View>

      <View style={{ flex: 1 }}>{children}</View>

      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <View style={styles.drawerBackdrop}>
          <View style={styles.drawer}>
            <SafeAreaView style={{ flex: 1 }} edges={["top", "bottom"]}>
              <View style={styles.brandRow}>
                <Image
                  source={require("../../assets/ghsc-logo-transparent.png")}
                  style={styles.brandLogo}
                />
                <View>
                  <Text style={styles.brandName}>Glorious</Text>
                  <Text style={styles.brandSub}>High-Tech School</Text>
                </View>
              </View>

              <ScrollView style={{ marginTop: 18 }} contentContainerStyle={{ gap: 4 }}>
                {navItems.map((item) => {
                  if (item.groupHeader) {
                    return (
                      <Text key={item.key} style={styles.groupHeader}>
                        {item.label}
                      </Text>
                    );
                  }
                  const active = item.key === activeKey;
                  return (
                    <TouchableOpacity
                      key={item.key}
                      style={[
                        styles.navButton,
                        item.indent && styles.navIndent,
                        active && styles.navButtonActive
                      ]}
                      onPress={() => {
                        setMenuOpen(false);
                        onSelect(item.key);
                      }}
                    >
                      <Ionicons
                        name={item.icon || "ellipse-outline"}
                        size={17}
                        color={active ? colors.goldText : "#d2ddd6"}
                      />
                      <Text style={[styles.navText, active && styles.navTextActive]}>
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <TouchableOpacity
                style={styles.drawerLogout}
                onPress={() => {
                  setMenuOpen(false);
                  onLogout();
                }}
              >
                <Ionicons name="log-out-outline" size={18} color={colors.red} />
                <Text style={[ui.dangerButtonText, { fontSize: 13 }]}>Log Out</Text>
              </TouchableOpacity>
            </SafeAreaView>
          </View>
          <Pressable style={{ flex: 1 }} onPress={() => setMenuOpen(false)} />
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    backgroundColor: colors.sidebar
  },
  menuButton: {
    width: 38,
    height: 38,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    alignItems: "center",
    justifyContent: "center"
  },
  topTitle: {
    color: colors.heading,
    fontSize: 15,
    fontWeight: "700"
  },
  topSubtitle: {
    color: colors.muted,
    fontSize: 11
  },
  logoutChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: "#26372f"
  },
  logoutText: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: "700"
  },
  drawerBackdrop: {
    flex: 1,
    flexDirection: "row",
    backgroundColor: colors.overlay
  },
  drawer: {
    width: 265,
    backgroundColor: colors.sidebar,
    borderRightWidth: 1,
    borderRightColor: colors.line,
    paddingHorizontal: 12,
    paddingVertical: 14
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.line
  },
  brandLogo: {
    width: 36,
    height: 36,
    resizeMode: "contain"
  },
  brandName: {
    color: colors.gold,
    fontSize: 16,
    fontWeight: "700"
  },
  brandSub: {
    color: "#d3ddd7",
    fontSize: 10
  },
  groupHeader: {
    color: colors.gold,
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: 10,
    marginBottom: 4,
    paddingHorizontal: 8
  },
  navButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 6
  },
  navIndent: {
    marginLeft: 10
  },
  navButtonActive: {
    backgroundColor: colors.gold
  },
  navText: {
    color: "#d2ddd6",
    fontSize: 13,
    fontWeight: "600",
    flexShrink: 1
  },
  navTextActive: {
    color: colors.goldText,
    fontWeight: "700"
  },
  drawerLogout: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderTopWidth: 1,
    borderTopColor: colors.line
  },
  pill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: "flex-start"
  },
  pillText: {
    fontSize: 10,
    fontWeight: "700"
  },
  monthBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    paddingHorizontal: 10
  },
  monthArrow: {
    width: 34,
    height: 34,
    borderRadius: 6,
    backgroundColor: colors.cardAlt,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center"
  },
  monthText: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: "700"
  },
  monthCenter: {
    alignItems: "center",
    gap: 4
  },
  thisMonthChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(244, 181, 47, 0.45)",
    backgroundColor: colors.cardAlt
  },
  thisMonthText: {
    color: colors.gold,
    fontSize: 10,
    fontWeight: "700"
  }
});
