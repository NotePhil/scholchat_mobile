import React, { useMemo } from "react";
import { StyleProp, StyleSheet, Text, View, ViewStyle } from "react-native";
import { FontAwesome5 } from "@expo/vector-icons";
import { radius, shadow, spacing, typography, useThemeColors } from "../../styles/theme";
import { useT } from "../../i18n";

interface Props {
  /** Mark typed by the teacher (shown once the evaluation is marked). */
  note?: string | null;
  appreciation?: string | null;
  /** True once the teacher has marked the evaluation. */
  graded: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Learner / parent view of an evaluation WITHOUT online question (done on paper): nothing can be
 * started or handed in — "Évaluation notée par votre professeur" and, once marked, the note and
 * the appreciation.
 */
const PaperExamNotice = ({ note, appreciation, graded, style }: Props) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useT();
  const hasNote = graded && note != null && String(note).trim() !== "";
  return (
    <View style={[styles.card, style]}>
      <View style={styles.head}>
        <View style={styles.icon}>
          <FontAwesome5 name="chalkboard-teacher" size={18} color={colors.primaryText} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title}>{t("paperExam.title")}</Text>
          <Text style={styles.text}>{graded ? t("paperExam.markedText") : t("paperExam.waitingLong")}</Text>
        </View>
      </View>

      {graded ? (
        <View style={styles.result}>
          {hasNote ? (
            <View style={styles.noteRow}>
              <FontAwesome5 name="trophy" size={15} color={colors.purple} />
              <Text style={styles.noteLabel}>{t("paperExam.noteLabel")}</Text>
              <Text style={styles.noteValue}>{String(note)}</Text>
            </View>
          ) : null}
          <Text style={styles.appreciationLabel}>{t("paperExam.appreciationLabel")}</Text>
          <Text style={[styles.appreciation, !appreciation && styles.appreciationEmpty]}>
            {appreciation ? `"${appreciation}"` : t("paperExam.noAppreciation")}
          </Text>
        </View>
      ) : (
        <View style={styles.pending}>
          <FontAwesome5 name="clock" size={12} color={colors.warningText} />
          <Text style={styles.pendingText}>{t("paperExam.notMarkedYet")}</Text>
        </View>
      )}
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useThemeColors>) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
      gap: spacing.md,
      ...shadow.card,
    },
    head: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
    icon: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.primaryLight,
    },
    title: { ...typography.h4, color: colors.text },
    text: { ...typography.caption, color: colors.textMuted, marginTop: 2 },
    result: {
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.purple,
      backgroundColor: colors.purpleLight,
      padding: spacing.md,
      gap: 4,
    },
    noteRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.xs },
    noteLabel: { ...typography.bodyBold, color: colors.text },
    noteValue: { ...typography.h3, color: colors.purple, marginLeft: "auto" },
    appreciationLabel: { ...typography.captionBold, color: colors.textMuted },
    appreciation: { ...typography.body, color: colors.text, fontStyle: "italic" },
    appreciationEmpty: { color: colors.textMuted },
    pending: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      padding: spacing.sm,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.warning,
      backgroundColor: colors.warningLight,
    },
    pendingText: { ...typography.caption, color: colors.warningText, flex: 1 },
  });

export default PaperExamNotice;
