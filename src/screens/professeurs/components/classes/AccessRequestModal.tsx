import React, { useMemo } from "react";
import { View, Text, TouchableOpacity, StyleSheet, Modal, ActivityIndicator } from "react-native";
import { FontAwesome5 } from "@expo/vector-icons";
import { useThemeStore } from "../../../../store/useThemeStore";
import { ClassEntity } from "../../../../types";

import { shadow } from "../../../../styles/theme";
import ActiveProfileNotice from "../../../../components/common/ActiveProfileNotice";
import { useT } from "../../../../i18n";

interface AccessRequestModalProps {
  visible: boolean;
  /** Class resolved from GET /classes/by-code/{token}. */
  foundClass: ClassEntity | null;
  submitting: boolean;
  /** Server refusal of the request (profile not validated, already a member…), shown inside the dialog. */
  error?: string;
  onCancel: () => void;
  onSubmit: () => void;
}

/**
 * "Demande d'Accès" dialog: shows the class found for the typed token (name, professeur,
 * établissement) and Annuler / Envoyer la Demande. The request always follows the ACTIVE profile
 * shown in the header (POST /acceder/demandes `profil`): there is no "Demande en tant que" choice —
 * from the Professeur profile the account joins as a professor (right to publish once approved),
 * even when it is already a member of that class as a student or parent.
 */
const AccessRequestModal = ({ visible, foundClass, submitting, error, onCancel, onSubmit }: AccessRequestModalProps) => {
  const isDark = useThemeStore((s) => s.mode === "dark");
  const styles = useMemo(() => createStyles(isDark), [isDark]);
  const { t } = useT();
  const profName = foundClass?.professeur
    ? `${foundClass.professeur.prenom || ""} ${foundClass.professeur.nom || ""}`.trim()
    : foundClass?.moderator
      ? `${foundClass.moderator.prenom || ""} ${foundClass.moderator.nom || ""}`.trim()
      : "";

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <View style={styles.dialog}>
          <View style={styles.header}>
            <Text style={styles.title}>Demande d'Accès</Text>
            <TouchableOpacity hitSlop={10} onPress={onCancel} style={styles.closeBtn} accessibilityLabel="Fermer">
              <FontAwesome5 name="times-circle" size={20} color="#6B7280" />
            </TouchableOpacity>
          </View>

          <View style={styles.body}>
            <Text style={styles.lead}>
              Vous demandez l'accès à : <Text style={styles.leadStrong}>{foundClass?.nom || "—"}</Text>
            </Text>
            <View style={styles.metaRow}>
              <FontAwesome5 name="users" size={13} color="#6B7280" />
              <Text style={styles.metaText}>{profName || "Professeur non spécifié"}</Text>
            </View>
            {foundClass?.etablissement?.nom ? (
              <View style={styles.metaRow}>
                <FontAwesome5 name="building" size={13} color="#6B7280" />
                <Text style={styles.metaText}>{foundClass.etablissement.nom}</Text>
              </View>
            ) : null}

            <ActiveProfileNotice style={styles.profile} hint={t("accessProfile.professorHint")} />
            {error ? (
              <View style={styles.errorBox}>
                <FontAwesome5 name="exclamation-circle" size={13} color="#EF4444" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.footer}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onCancel} disabled={submitting}>
              <Text style={styles.cancelText}>Annuler</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.submitBtn, submitting && { opacity: 0.6 }]}
              onPress={onSubmit}
              disabled={submitting}
              activeOpacity={0.85}
            >
              {submitting ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
              <Text style={styles.submitText}>Envoyer la Demande</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (isDark: boolean) => {
  const card = isDark ? "#1E293B" : "#FFFFFF";
  const text = isDark ? "#F8FAFC" : "#111827";
  const body = isDark ? "#CBD5E1" : "#374151";
  const sub = isDark ? "#94A3B8" : "#6B7280";
  const border = isDark ? "#334155" : "#E5E7EB";

  return StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.5)",
      justifyContent: "center",
      padding: 16,
    },
    dialog: { backgroundColor: card, borderRadius: 12, padding: 24, maxHeight: "90%", ...shadow.hero },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16 },
    title: { fontSize: 20, fontWeight: "800", color: text, flex: 1 },
    closeBtn: { padding: 4 },
    body: { marginBottom: 8 },
    lead: { fontSize: 15, color: body },
    leadStrong: { fontWeight: "800", color: text },
    metaRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 },
    metaText: { fontSize: 13, color: sub, flex: 1 },
    profile: { marginTop: 18 },
    errorBox: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      marginTop: 12,
      padding: 10,
      borderRadius: 10,
      borderWidth: 1,
      backgroundColor: isDark ? "rgba(239,68,68,0.12)" : "#FEF2F2",
      borderColor: isDark ? "rgba(239,68,68,0.35)" : "#FECACA",
    },
    errorText: { flex: 1, fontSize: 13, lineHeight: 18, color: isDark ? "#FCA5A5" : "#B91C1C" },
    footer: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 24, flexWrap: "wrap" },
    cancelBtn: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: border,
    },
    cancelText: { fontSize: 14, color: body, fontWeight: "500" },
    submitBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 8,
      backgroundColor: "#2563EB",
    },
    submitText: { fontSize: 14, color: "#FFFFFF", fontWeight: "600" },
  });
};

export default AccessRequestModal;
