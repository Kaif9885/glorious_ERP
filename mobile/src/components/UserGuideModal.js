import React, { useEffect, useState } from "react";
import { Modal, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import * as SecureStore from "expo-secure-store";
import { colors } from "../theme";

const STORAGE_KEY = "ghsc_mobile_guide_seen_v1";

const DEFAULT_STEPS = [
  {
    title: "Choose your portal",
    body: "Tap Student, Teacher, Driver, Owner, or Visitor to open the right section."
  },
  {
    title: "Sign in safely",
    body: "Use your ID, password, and the Security Code shown on the login screen."
  },
  {
    title: "Need help?",
    body: "Use Forgot Password if needed, or ask your class mentor if you are stuck."
  }
];

export default function UserGuideModal({ storageSuffix = "welcome", steps = DEFAULT_STEPS }) {
  const [visible, setVisible] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const key = `${STORAGE_KEY}_${storageSuffix}`;

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(key)
      .then((seen) => {
        if (active && !seen) setVisible(true);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [key]);

  const finish = () => {
    setVisible(false);
    setStepIndex(0);
    SecureStore.setItemAsync(key, "1").catch(() => {});
  };

  const current = steps[stepIndex] || steps[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= steps.length - 1;

  return (
    <>
      <TouchableOpacity
        style={styles.replayBtn}
        activeOpacity={0.85}
        onPress={() => { setStepIndex(0); setVisible(true); }}
      >
        <Text style={styles.replayText}>? Guide</Text>
      </TouchableOpacity>

      <Modal visible={visible} transparent animationType="fade" onRequestClose={finish}>
        <View style={styles.overlay}>
          <View style={styles.card}>
            <Text style={styles.stepLabel}>
              Step {stepIndex + 1} of {steps.length}
            </Text>
            <Text style={styles.title}>{current.title}</Text>
            <Text style={styles.body}>{current.body}</Text>
            <View style={styles.actions}>
              <TouchableOpacity style={styles.btn} onPress={finish}>
                <Text style={styles.btnText}>Skip</Text>
              </TouchableOpacity>
              <View style={styles.rightActions}>
                {!isFirst ? (
                  <TouchableOpacity
                    style={styles.btn}
                    onPress={() => setStepIndex((i) => Math.max(0, i - 1))}
                  >
                    <Text style={styles.btnText}>Back</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={[styles.btn, styles.primaryBtn]}
                  onPress={() => (isLast ? finish() : setStepIndex((i) => i + 1))}
                >
                  <Text style={[styles.btnText, styles.primaryBtnText]}>
                    {isLast ? "Done" : "Next"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  replayBtn: {
    position: "absolute",
    left: 14,
    bottom: 16,
    zIndex: 20,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#395044",
    backgroundColor: "#10211ae6"
  },
  replayText: {
    color: colors.gold,
    fontSize: 12,
    fontWeight: "700"
  },
  overlay: {
    flex: 1,
    backgroundColor: "rgba(7,16,12,0.68)",
    alignItems: "center",
    justifyContent: "center",
    padding: 20
  },
  card: {
    width: "100%",
    maxWidth: 360,
    padding: 18,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(244,181,47,0.55)",
    backgroundColor: "#10211a"
  },
  stepLabel: {
    color: colors.gold,
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6
  },
  title: {
    color: "#ffffff",
    fontSize: 17,
    fontWeight: "700",
    marginTop: 4,
    marginBottom: 6
  },
  body: {
    color: "#cbd7d0",
    fontSize: 13,
    lineHeight: 20,
    marginBottom: 14
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8
  },
  rightActions: {
    flexDirection: "row",
    gap: 6
  },
  btn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#395044",
    backgroundColor: "#183026"
  },
  primaryBtn: {
    borderColor: colors.gold,
    backgroundColor: colors.gold
  },
  btnText: {
    color: "#eef4f0",
    fontSize: 12,
    fontWeight: "700"
  },
  primaryBtnText: {
    color: "#10211a"
  }
});
