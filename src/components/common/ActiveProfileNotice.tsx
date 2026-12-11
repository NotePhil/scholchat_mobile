import React, { useMemo } from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { radius, spacing, typography, useThemeColors } from '../../styles/theme';
import { useAuthStore } from '../../store/useAuthStore';
import { TranslationKey, useT } from '../../i18n';
import { AppRole } from '../../types';

const ROLE_KEY: Partial<Record<AppRole, TranslationKey>> = {
  student: 'roles.student',
  parent: 'roles.parent',
  professor: 'roles.professor',
  tutor: 'roles.tutor',
  gestionnaire: 'roles.gestionnaire',
  establishment: 'roles.establishment',
  admin: 'roles.admin',
};

const ROLE_ICON: Partial<Record<AppRole, string>> = {
  student: 'user-graduate',
  parent: 'user-friends',
  professor: 'chalkboard-teacher',
  tutor: 'chalkboard-teacher',
};

interface Props {
  style?: StyleProp<ViewStyle>;
  /** Extra sentence under the profile line (e.g. what the professor profile gives). */
  hint?: string;
}

/**
 * Read-only line of the class access-request dialogs: the request follows the ACTIVE profile shown
 * in the header (never re-asked) — "Demande envoyée avec votre profil actif : Professeur".
 */
const ActiveProfileNotice = ({ style, hint }: Props) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useT();
  const role = useAuthStore((s) => s.role);
  const roleLabel = t(ROLE_KEY[role] ?? 'roles.unknown');
  return (
    <View style={[styles.box, style]} accessibilityRole="text">
      <View style={styles.icon}>
        <FontAwesome5 name={(ROLE_ICON[role] ?? 'id-badge') as any} size={13} color={colors.primaryText} />
      </View>
      <View style={styles.body}>
        <Text style={styles.line}>
          {t('accessProfile.activeLine')} <Text style={styles.role}>{roleLabel}</Text>
        </Text>
        <Text style={styles.hint}>{hint ?? t('accessProfile.switchHint')}</Text>
      </View>
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useThemeColors>) =>
  StyleSheet.create({
    box: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.primaryMid,
      backgroundColor: colors.infoLight,
    },
    icon: {
      width: 30,
      height: 30,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primaryLight,
    },
    body: { flex: 1, minWidth: 0, gap: 2 },
    line: { ...typography.body, color: colors.text },
    role: { fontWeight: '800', color: colors.primaryText },
    hint: { ...typography.caption, color: colors.textMuted },
  });

export default ActiveProfileNotice;
