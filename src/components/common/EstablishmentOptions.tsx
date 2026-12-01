import React, { useMemo } from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { radius, spacing, typography, useThemeColors } from '../../styles/theme';
import { TranslationKey, useT } from '../../i18n';
import { Etablissement } from '../../types';

interface Props {
  establishment: Pick<Etablissement, 'optionEnvoiMailNewClasse' | 'optionTokenGeneral'>;
  /** `rows`: titled block with a description per option (details). `chips`: one line per option (list cards). */
  variant?: 'rows' | 'chips';
  style?: StyleProp<ViewStyle>;
}

const OPTIONS: {
  field: 'optionEnvoiMailNewClasse' | 'optionTokenGeneral';
  icon: string;
  label: TranslationKey;
  description: TranslationKey;
}[] = [
  {
    field: 'optionEnvoiMailNewClasse',
    icon: 'clipboard-check',
    label: 'establishmentOptions.validation',
    description: 'establishmentOptions.validationHint',
  },
  {
    field: 'optionTokenGeneral',
    icon: 'key',
    label: 'establishmentOptions.uniqueCode',
    description: 'establishmentOptions.uniqueCodeHint',
  },
];

/**
 * Read-only configuration options of an établissement — "Validation nouvelle classe"
 * (optionEnvoiMailNewClasse) and "Code unique" (optionTokenGeneral), each with an
 * Activée / Désactivée chip — shown directly in the details and on the list cards, so the
 * state is visible without opening "Modifier".
 */
const EstablishmentOptions = ({ establishment, variant = 'rows', style }: Props) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useT();

  const chip = (on: boolean, label: string) => (
    <View style={[styles.chip, { backgroundColor: on ? colors.successLight : colors.surfaceElevated }]}>
      <FontAwesome5 name={on ? 'check-circle' : 'times-circle'} size={10} color={on ? colors.successText : colors.textMuted} solid />
      <Text style={[styles.chipText, { color: on ? colors.successText : colors.textMuted }]}>{label}</Text>
    </View>
  );

  if (variant === 'chips') {
    return (
      <View style={[styles.compact, style]}>
        {OPTIONS.map((o) => {
          const on = !!establishment[o.field];
          return (
            <View key={o.field} style={styles.compactRow} accessible accessibilityLabel={`${t(o.label)} : ${t(on ? 'establishmentOptions.enabled' : 'establishmentOptions.disabled')}`}>
              <FontAwesome5 name={o.icon as any} size={10} color={colors.textMuted} />
              <Text style={styles.compactLabel} numberOfLines={1}>
                {t(o.label)}
              </Text>
              {chip(on, t(on ? 'establishmentOptions.enabled' : 'establishmentOptions.disabled'))}
            </View>
          );
        })}
      </View>
    );
  }

  return (
    <View style={style}>
      <Text style={styles.title}>{t('establishmentOptions.title')}</Text>
      {OPTIONS.map((o, i) => {
        const on = !!establishment[o.field];
        return (
          <View
            key={o.field}
            style={[styles.row, i > 0 && styles.rowBorder]}
            accessible
            accessibilityLabel={`${t(o.label)} : ${t(on ? 'establishmentOptions.enabled' : 'establishmentOptions.disabled')}`}
          >
            <View style={[styles.rowIcon, { backgroundColor: on ? colors.successLight : colors.surfaceElevated }]}>
              <FontAwesome5 name={o.icon as any} size={13} color={on ? colors.successText : colors.textMuted} />
            </View>
            <View style={styles.rowBody}>
              <Text style={styles.rowLabel}>{t(o.label)}</Text>
              <Text style={styles.rowHint}>{t(o.description)}</Text>
            </View>
            {chip(on, t(on ? 'establishmentOptions.enabled' : 'establishmentOptions.disabled'))}
          </View>
        );
      })}
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useThemeColors>) =>
  StyleSheet.create({
    title: { ...typography.bodyBold, color: colors.text, marginBottom: spacing.xs },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
    rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
    rowIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    rowBody: { flex: 1, minWidth: 0 },
    rowLabel: { ...typography.bodyBold, color: colors.text },
    rowHint: { ...typography.caption, color: colors.textMuted, marginTop: 1 },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
      borderRadius: radius.full,
    },
    chipText: { ...typography.caption, fontWeight: '700' },
    compact: { gap: 6 },
    compactRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    compactLabel: { ...typography.caption, color: colors.textMuted, flex: 1 },
  });

export default EstablishmentOptions;
