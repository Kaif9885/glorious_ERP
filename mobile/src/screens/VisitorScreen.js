import React, { useState } from "react";
import { Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { colors, ui } from "../theme";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "about", label: "About" },
  { key: "academics", label: "Academics" },
  { key: "admissions", label: "Admissions" },
  { key: "contact", label: "Contact" }
];

export default function VisitorScreen({ onBack }) {
  const [tab, setTab] = useState("overview");

  return (
    <SafeAreaView style={ui.screen}>
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.backBtn} onPress={onBack}>
          <Ionicons name="arrow-back" size={18} color={colors.gold} />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.brandTitle}>Glorious High-Tech School</Text>
          <Text style={ui.muted}>Visitor Guide · No Login Required</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.heroCard}>
          <View style={styles.pill}>
            <Text style={styles.pillText}>ADMISSIONS OPEN 2026-27 · NURSERY TO 8</Text>
          </View>
          <Text style={styles.heroTitle}>Welcome to Glorious High-Tech School</Text>
          <Text style={ui.muted}>
            Providing quality education since 2018 in Aranda, Hasanpura (Bihar). UDISE: 10161700107.
          </Text>
          <View style={styles.statsRow}>
            <View style={styles.statBox}>
              <Text style={styles.statNum}>600+</Text>
              <Text style={styles.statLabel}>Students</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statNum}>30+</Text>
              <Text style={styles.statLabel}>Teachers</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statNum}>08+</Text>
              <Text style={styles.statLabel}>Years</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statNum}>99%</Text>
              <Text style={styles.statLabel}>Success</Text>
            </View>
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
          {TABS.map((t) => {
            const active = t.key === tab;
            return (
              <TouchableOpacity
                key={t.key}
                style={[styles.tabPill, active && styles.tabPillActive]}
                onPress={() => setTab(t.key)}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {tab === "overview" && (
          <View style={styles.section}>
            <View style={ui.card}>
              <Text style={styles.cardHeading}>Our World-Class Facilities</Text>
              <Text style={styles.itemTitle}>Modern Labs</Text>
              <Text style={ui.muted}>State-of-the-art science and computer laboratories.</Text>
              <Text style={styles.itemTitle}>Digital Library</Text>
              <Text style={ui.muted}>Access to thousands of books and digital resources.</Text>
              <Text style={styles.itemTitle}>Sports Complex</Text>
              <Text style={ui.muted}>Indoor and outdoor facilities for various sports and P.T.</Text>
              <Text style={styles.itemTitle}>Safe Campus</Text>
              <Text style={ui.muted}>24/7 security and surveillance for student safety.</Text>
            </View>

            <View style={ui.card}>
              <Text style={styles.cardHeading}>What Our Community Says</Text>
              <Text style={styles.itemTitle}>Rohan Mehta</Text>
              <Text style={ui.muted}>"The individual attention my child receives at Glorious High-Tech is remarkable."</Text>
              <Text style={styles.itemTitle}>Rajesh Kumar</Text>
              <Text style={ui.muted}>"The tech-focused curriculum is exactly what children need today. Highly recommended!"</Text>
              <Text style={styles.itemTitle}>Zubair Khan</Text>
              <Text style={ui.muted}>"A very supportive environment for kids. My daughter has gained real confidence."</Text>
            </View>
          </View>
        )}

        {tab === "about" && (
          <View style={styles.section}>
            <View style={ui.card}>
              <Text style={styles.cardHeading}>A Legacy of Excellence (Est. 2018)</Text>
              <Text style={ui.muted}>
                Founded in 2018, Glorious High-Tech School offers quality education from Nursery to Class 8 with a focus on academic excellence and character development.
              </Text>
              <Text style={styles.itemTitle}>Our Mission</Text>
              <Text style={ui.muted}>
                To provide a transformative education that empowers students to become compassionate, innovative, and responsible global leaders.
              </Text>
              <Text style={styles.itemTitle}>Core Values</Text>
              <Text style={ui.muted}>Integrity · Excellence · Inclusivity</Text>
            </View>

            <View style={ui.card}>
              <Text style={styles.cardHeading}>Leadership Team</Text>
              <Text style={styles.itemTitle}>Mr. Mohammad Meraj — Managing Director</Text>
              <Text style={styles.itemTitle}>Mr. Tabrej Alam — Vice Principal</Text>
              <Text style={styles.itemTitle}>Mr. Waseem Akram — School Leadership</Text>
              <Text style={styles.itemTitle}>Mr. Md Naseem — School Leadership</Text>
            </View>
          </View>
        )}

        {tab === "academics" && (
          <View style={styles.section}>
            <View style={ui.card}>
              <Text style={styles.cardHeading}>Academic Programs (Nursery – Class 8)</Text>
              <Text style={styles.itemTitle}>Pre-Primary (Nursery – UKG)</Text>
              <Text style={ui.muted}>Play-based learning and creative expression.</Text>
              <Text style={styles.itemTitle}>Primary (Class 1 – 5)</Text>
              <Text style={ui.muted}>Literacy, numeracy, and social development through inquiry-based learning.</Text>
              <Text style={styles.itemTitle}>Middle (Class 6 – 8)</Text>
              <Text style={ui.muted}>English, Mathematics, Science, Social Studies, Computer Science, and Arts & Design.</Text>
            </View>
          </View>
        )}

        {tab === "admissions" && (
          <View style={styles.section}>
            <View style={ui.card}>
              <Text style={styles.cardHeading}>4-Step Admission Process</Text>
              <Text style={styles.itemTitle}>1. Application Submission</Text>
              <Text style={ui.muted}>Submit the application form and required documents.</Text>
              <Text style={styles.itemTitle}>2. Entrance Assessment</Text>
              <Text style={ui.muted}>Basic assessment in English and Mathematics (Class 1+).</Text>
              <Text style={styles.itemTitle}>3. Parent Interview</Text>
              <Text style={ui.muted}>Meeting with the admissions team.</Text>
              <Text style={styles.itemTitle}>4. Final Enrollment</Text>
              <Text style={ui.muted}>Complete fee payment and finalize enrollment. Merit & need-based scholarships available.</Text>
            </View>
          </View>
        )}

        {tab === "contact" && (
          <View style={styles.section}>
            <View style={ui.card}>
              <Text style={styles.cardHeading}>Contact & Office Hours</Text>
              <Text style={styles.itemTitle}>Campus Address</Text>
              <Text style={ui.muted}>Aranda, Hasanpura, Bihar - 841236 (UDISE: 10161700107)</Text>
              <Text style={styles.itemTitle}>Office Hours</Text>
              <Text style={ui.muted}>Mon – Sat: 7:00 AM – 5:00 PM | Sun: 9:00 AM – 1:00 PM</Text>
              <Text style={styles.itemTitle}>Phone Numbers</Text>
              {["+91 9097404626", "+91 8873794381", "+91 9708849817", "+91 9122419838"].map((phone) => (
                <TouchableOpacity key={phone} onPress={() => Linking.openURL(`tel:${phone.replace(/\s+/g, "")}`)}>
                  <Text style={styles.linkText}>{phone}</Text>
                </TouchableOpacity>
              ))}
              <Text style={styles.itemTitle}>Email</Text>
              <TouchableOpacity onPress={() => Linking.openURL("mailto:glorioushightechschool@yahoo.com")}>
                <Text style={styles.linkText}>glorioushightechschool@yahoo.com</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.gold
  },
  backText: { color: colors.gold, fontWeight: "700", fontSize: 13 },
  brandTitle: { color: colors.text, fontWeight: "700", fontSize: 15 },
  content: { padding: 16, gap: 14, paddingBottom: 36 },
  heroCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 10
  },
  pill: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(240,179,59,0.16)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4
  },
  pillText: { color: colors.gold, fontSize: 11, fontWeight: "700" },
  heroTitle: { color: colors.text, fontSize: 20, fontWeight: "700" },
  statsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  statBox: {
    flex: 1,
    minWidth: 72,
    backgroundColor: colors.bg,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border
  },
  statNum: { color: colors.gold, fontSize: 17, fontWeight: "700" },
  statLabel: { color: colors.muted, fontSize: 11 },
  tabRow: { gap: 8 },
  tabPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border
  },
  tabPillActive: { backgroundColor: colors.gold, borderColor: colors.gold },
  tabText: { color: colors.text, fontSize: 13, fontWeight: "600" },
  tabTextActive: { color: "#0b1913" },
  section: { gap: 12 },
  cardHeading: { color: colors.gold, fontSize: 16, fontWeight: "700", marginBottom: 4 },
  itemTitle: { color: colors.text, fontSize: 14, fontWeight: "700", marginTop: 8 },
  linkText: { color: colors.gold, fontSize: 14, fontWeight: "600", marginTop: 4 }
});
