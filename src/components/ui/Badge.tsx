import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { radius, spacing, typography, useThemeColors } from '../../styles/theme';

export type BadgeTone = 'success' | 'danger' | 'warning' | 'info' | 'neutral';

interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  /** FontAwesome5 icon name shown before the label. */
  icon?: string;
}

const Badge = ({ label, tone = 'neutral', icon }: BadgeProps) => {
  const colors = useThemeColors();
  const { styles, toneColors } = useMemo(() => createStyles(colors), [colors]);
  const { bg, fg } = toneColors[tone];
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      {icon ? <FontAwesome5 name={icon as any} size={10} color={fg} /> : null}
      <Text style={[styles.text, { color: fg }]} numberOfLines={1}>{label}</Text>
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useThemeColors>) => {
  const toneColors: Record<BadgeTone, { bg: string; fg: string }> = {
    // *Text tokens, not the raw accents: #10B981 on #D1FAE5 is ~2.3:1, the text token clears 4.5:1 in both modes.
    success: { bg: colors.successLight, fg: colors.successText },
    danger: { bg: colors.dangerLight, fg: colors.dangerText },
    warning: { bg: colors.warningLight, fg: colors.warningText },
    info: { bg: colors.primaryLight, fg: colors.primaryText },
    neutral: { bg: colors.surfaceElevated, fg: colors.textMuted },
  };

  const styles = StyleSheet.create({
    badge: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
      borderRadius: radius.full,
    },
    text: {
      ...typography.caption,
      fontWeight: '600',
      flexShrink: 1,
    },
  });

  return { styles, toneColors };
};

export default Badge;
