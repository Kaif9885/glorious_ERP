import { StyleSheet } from "react-native";

export const colors = {
  page: "#0e1e18",
  sidebar: "#0d211a",
  card: "#1b2a24",
  cardAlt: "#14251d",
  input: "#102019",
  line: "#2b3c34",
  inputLine: "#33443b",
  ink: "#e6ece8",
  heading: "#f1f6f3",
  muted: "#9aa9a0",
  gold: "#f4b52f",
  goldText: "#1d211c",
  red: "#ef6a52",
  redBg: "rgba(239, 106, 82, 0.14)",
  redBorder: "rgba(239, 106, 82, 0.55)",
  green: "#70d09d",
  greenBorder: "#55b887",
  overlay: "rgba(0, 0, 0, 0.72)"
};

export const ui = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.page
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 36,
    gap: 14
  },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    padding: 14,
    gap: 10
  },
  subCard: {
    backgroundColor: colors.cardAlt,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 8,
    padding: 12,
    gap: 6
  },
  pageTitle: {
    color: colors.heading,
    fontSize: 20,
    fontWeight: "700"
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: "700"
  },
  muted: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18
  },
  label: {
    color: "#c1ccc5",
    fontSize: 12,
    fontWeight: "600",
    marginTop: 4
  },
  input: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: colors.inputLine,
    borderRadius: 6,
    backgroundColor: colors.input,
    color: colors.ink,
    fontSize: 13
  },
  multiline: {
    minHeight: 84,
    textAlignVertical: "top"
  },
  primaryButton: {
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: 6,
    backgroundColor: colors.gold,
    alignItems: "center",
    justifyContent: "center"
  },
  primaryButtonText: {
    color: colors.goldText,
    fontSize: 13,
    fontWeight: "700"
  },
  secondaryButton: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: "#26372f",
    alignItems: "center",
    justifyContent: "center"
  },
  secondaryButtonText: {
    color: "#e2e8e4",
    fontSize: 12,
    fontWeight: "700"
  },
  dangerButtonText: {
    color: colors.red,
    fontSize: 12,
    fontWeight: "700"
  },
  goldLinkText: {
    color: colors.gold,
    fontSize: 12,
    fontWeight: "700"
  },
  errorBanner: {
    padding: 10,
    borderWidth: 1,
    borderColor: colors.redBorder,
    borderRadius: 6,
    backgroundColor: colors.redBg,
    color: "#ffb4a6",
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 18
  },
  successBanner: {
    padding: 10,
    borderWidth: 1,
    borderColor: colors.greenBorder,
    borderRadius: 6,
    backgroundColor: "rgba(112, 208, 157, 0.12)",
    color: colors.green,
    fontSize: 12,
    fontWeight: "600"
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10
  },
  rowWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8
  },
  statGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  statCard: {
    flexGrow: 1,
    minWidth: 100,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderLeftWidth: 4,
    borderLeftColor: colors.gold,
    borderRadius: 6,
    padding: 12
  },
  statValue: {
    color: colors.gold,
    fontSize: 18,
    fontWeight: "700"
  },
  statLabel: {
    color: colors.muted,
    fontSize: 11,
    marginTop: 4
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: "center",
    padding: 16
  },
  modalCard: {
    maxHeight: "88%",
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    padding: 16
  }
});
