import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { BottomSheet, Button } from '../ui';
import { radius, spacing, typography, useThemeColors } from '../../styles/theme';
import { classAdminService } from '../../services/api';
import { RejectionMotif } from '../../types';
import { useT } from '../../i18n';

/** Key of the extra "Autre" choice (never sent as such). */
const OTHER = '__autre__';

/**
 * Text sent to the server for the "Autre" choice. Always this French wording (also on the English
 * UI): the server copies the motif into the notification / e-mail sent to the professor.
 */
export const otherRejectMotif = (comment: string) => `Autre : ${comment.trim()}`;

/** Label of a catalogue motif: its `descriptif`, never the technical code / identifier as is. */
export const rejectMotifLabel = (m: RejectionMotif): string => {
  const label = (m.descriptif ?? '').trim();
  if (label) return label;
  // Motif saved without a description: a readable form of its code rather than "NOM_INVALIDE".
  const words = String(m.code ?? '').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : '';
};

interface ClassRejectSheetProps {
  visible: boolean;
  /** Sheet title ("Rejeter la classe"). */
  title: string;
  /** Sentence above the motifs (the confirmation wording, with the class name). */
  description?: string;
  onCancel: () => void;
  /**
   * `motif` = the label of the chosen motif, or "Autre : <commentaire>". A throw keeps the sheet
   * open with the message shown inside it.
   */
  onSubmit: (motif: string) => void | Promise<void>;
}

/**
 * "Rejeter la classe" — one sheet for the admin, the établissement gestionnaire and the creator
 * of an independent class. The motifs come from GET /motifsRejetClasses and only their label is
 * shown; an extra "Autre" choice requires a comment. The chosen text is sent as
 * PATCH /classes/{id}/reject?motif= (the server forwards it to the professor).
 */
const ClassRejectSheet = ({ visible, title, description, onCancel, onSubmit }: ClassRejectSheetProps) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useT();
  const [motifs, setMotifs] = useState<RejectionMotif[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setSelected(null);
    setComment('');
    setError('');
    setLoading(true);
    classAdminService
      .getRejectionMotifs()
      .then((list) => {
        if (!alive) return;
        // One row per label (a motif without any readable label is left out).
        const seen = new Set<string>();
        const usable = (Array.isArray(list) ? list : []).filter((m) => {
          const label = rejectMotifLabel(m);
          if (!label || seen.has(label.toLowerCase())) return false;
          seen.add(label.toLowerCase());
          return true;
        });
        setMotifs(usable);
        // No catalogue at all: only "Autre" is left, select it.
        if (usable.length === 0) setSelected(OTHER);
      })
      .catch(() => {
        if (!alive) return;
        setMotifs([]);
        setSelected(OTHER);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [visible]);

  const isOther = selected === OTHER;

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    if (!selected) {
      setError(t('classReject.motifRequired'));
      return;
    }
    let motif: string;
    if (isOther) {
      if (!comment.trim()) {
        setError(t('classReject.otherRequired'));
        return;
      }
      motif = otherRejectMotif(comment);
    } else {
      const m = motifs.find((x) => x.id === selected);
      motif = m ? rejectMotifLabel(m) : '';
      if (!motif) {
        setError(t('classReject.motifRequired'));
        return;
      }
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      await onSubmit(motif);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('classConfirm.rejectError'));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const choose = (id: string) => {
    if (submitting) return;
    setSelected(id);
    if (error) setError('');
  };

  const renderChoice = (id: string, label: string, icon?: string) => {
    const on = selected === id;
    return (
      <TouchableOpacity
        key={id}
        style={[styles.choice, on && styles.choiceOn]}
        onPress={() => choose(id)}
        activeOpacity={0.8}
        accessibilityRole="radio"
        accessibilityState={{ selected: on }}
        accessibilityLabel={label}
      >
        <View style={[styles.radio, on && styles.radioOn]}>{on ? <View style={styles.radioDot} /> : null}</View>
        <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{label}</Text>
        {icon ? <FontAwesome5 name={icon as any} size={12} color={on ? colors.dangerText : colors.textLight} /> : null}
      </TouchableOpacity>
    );
  };

  return (
    <BottomSheet visible={visible} onClose={() => !submitting && onCancel()} title={title}>
      <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {description ? <Text style={styles.description}>{description}</Text> : null}

        <Text style={styles.label}>
          {t('classReject.motifLabel')} <Text style={styles.required}>*</Text>
        </Text>
        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator size="small" color={colors.textMuted} />
            <Text style={styles.muted}>{t('classReject.loading')}</Text>
          </View>
        ) : (
          <View accessibilityRole="radiogroup">
            {motifs.map((m) => renderChoice(m.id, rejectMotifLabel(m)))}
            {renderChoice(OTHER, t('classReject.other'), 'pen')}
          </View>
        )}

        {isOther ? (
          <>
            <Text style={[styles.label, { marginTop: spacing.md }]}>
              {t('classReject.otherLabel')} <Text style={styles.required}>*</Text>
            </Text>
            <TextInput
              style={[styles.input, error && !comment.trim() ? styles.inputError : null]}
              multiline
              value={comment}
              onChangeText={(v) => {
                setComment(v);
                if (error) setError('');
              }}
              editable={!submitting}
              placeholder={t('classReject.otherPlaceholder')}
              placeholderTextColor={colors.textLight}
              maxLength={400}
            />
          </>
        ) : null}

        {error ? (
          <View style={styles.errorBox}>
            <FontAwesome5 name="exclamation-circle" size={12} color={colors.dangerText} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <Text style={styles.note}>{t('classReject.notifyNote')}</Text>
      </ScrollView>

      <View style={styles.footer}>
        <Button label={t('classConfirm.cancel')} variant="secondary" onPress={onCancel} disabled={submitting} style={{ flex: 1 }} />
        <Button
          label={t('classConfirm.confirm')}
          icon="times"
          variant="danger"
          onPress={handleSubmit}
          loading={submitting}
          disabled={loading}
          style={{ flex: 1 }}
        />
      </View>
    </BottomSheet>
  );
};

const createStyles = (colors: ReturnType<typeof useThemeColors>) =>
  StyleSheet.create({
    scroll: { maxHeight: 440 },
    description: { ...typography.body, color: colors.text, marginBottom: spacing.md },
    label: { ...typography.bodyBold, color: colors.text, marginBottom: spacing.sm },
    required: { color: colors.danger },
    muted: { ...typography.caption, color: colors.textMuted },
    loading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
    choice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      marginBottom: spacing.sm,
    },
    choiceOn: { borderColor: colors.danger, backgroundColor: colors.dangerLight },
    choiceText: { ...typography.body, color: colors.text, flex: 1 },
    choiceTextOn: { fontWeight: '700', color: colors.dangerText },
    radio: {
      width: 20,
      height: 20,
      borderRadius: 10,
      borderWidth: 1.5,
      borderColor: colors.grayMid,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioOn: { borderColor: colors.danger, backgroundColor: colors.danger },
    radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.white },
    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      minHeight: 92,
      textAlignVertical: 'top',
      fontSize: 14,
      color: colors.text,
      backgroundColor: colors.background,
    },
    inputError: { borderColor: colors.danger },
    errorBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      marginTop: spacing.sm,
      padding: spacing.sm,
      borderRadius: radius.sm,
      backgroundColor: colors.dangerLight,
    },
    errorText: { ...typography.caption, color: colors.dangerText, flex: 1 },
    note: { ...typography.caption, color: colors.textMuted, marginTop: spacing.md, marginBottom: spacing.sm },
    footer: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm, marginBottom: spacing.lg },
  });

export default ClassRejectSheet;
