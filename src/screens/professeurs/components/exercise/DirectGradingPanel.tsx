import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { shadow, useThemeColors } from '../../../../styles/theme';
import { useThemeStore } from '../../../../store/useThemeStore';
import { participationService } from '../../../../services/api';
import { Participation } from '../../../../types';
import { useT } from '../../../../i18n';

/**
 * "Saisie directe des notes" — the teacher marks an evaluation done on paper, without online
 * questions: every student of the classes of the programmed exercise
 * (GET /participations-exercises/exercise/{id}/notation-directe) with a note input, an
 * appreciation input and a save action per row
 * (PUT /participations-exercises/notation-directe → participation CORRIGE, student notified).
 * Available for any programmed exercise; it is the only path when the exercise has no question.
 */

type RowState = 'graded' | 'online' | 'none';

interface Draft {
  note: string;
  appreciation: string;
}

interface Props {
  /** Programmed exercise (exerciseProgrammerId). */
  exerciseProgrammerId: string;
  /** The exercise has no online question at all (paper evaluation). */
  noQuestions?: boolean;
  notify: (type: 'success' | 'error', text: string) => void;
  /** A mark was saved (the caller may refresh its own counters). */
  onSaved?: () => void;
}

const PAGE_SIZE = 8;

const TONES = {
  green: { bg: '#F0FDF4', fg: '#15803D', bd: '#BBF7D0', bgD: 'rgba(34,197,94,0.16)', fgD: '#86EFAC', bdD: 'rgba(34,197,94,0.35)' },
  orange: { bg: '#FFF7ED', fg: '#C2410C', bd: '#FED7AA', bgD: 'rgba(249,115,22,0.16)', fgD: '#FDBA74', bdD: 'rgba(249,115,22,0.35)' },
  gray: { bg: '#F8FAFC', fg: '#64748B', bd: '#E2E8F0', bgD: 'rgba(148,163,184,0.14)', fgD: '#CBD5E1', bdD: 'rgba(148,163,184,0.3)' },
} as const;

const stateOf = (p: Participation): RowState => {
  const etat = p.etatSoumission;
  if (etat === 'CORRIGE' || etat === 'VALIDE') return 'graded';
  if (etat === 'SOUMIS' || etat === 'EN_ATTENTE_CORRECTION') return 'online';
  return 'none';
};

const initialsOf = (p: Participation) =>
  ((p.utilisateurPrenom || '').charAt(0) + (p.utilisateurNom || '').charAt(0)).toUpperCase() || '?';

/** "14" / "14,5" → "14/20" / "14.5/20" (a bare number is a mark out of 20 everywhere in the app). */
export const normalizeDirectNote = (raw: string): string => {
  const v = raw.trim().replace(/\s+/g, ' ');
  if (/^\d+([.,]\d+)?$/.test(v)) return `${v.replace(',', '.')}/20`;
  return v.replace(/\s*\/\s*/g, '/');
};

/** "x/y" with x > y is a typing mistake; anything else non-empty is accepted (free marking scales). */
const isOutOfScale = (note: string) => {
  const m = note.match(/^(\d+(?:[.,]\d+)?)\/(\d+(?:[.,]\d+)?)$/);
  if (!m) return false;
  return parseFloat(m[1].replace(',', '.')) > parseFloat(m[2].replace(',', '.'));
};

const DirectGradingPanel = ({ exerciseProgrammerId, noQuestions = false, notify, onSaved }: Props) => {
  const colors = useThemeColors();
  const isDark = useThemeStore((s) => s.mode === 'dark');
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { t } = useT();
  const tone = useCallback(
    (k: keyof typeof TONES) => {
      const x = TONES[k];
      return isDark ? { bg: x.bgD, fg: x.fgD, bd: x.bdD } : { bg: x.bg, fg: x.fg, bd: x.bd };
    },
    [isDark]
  );

  const [rows, setRows] = useState<Participation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState<Record<string, boolean>>({});
  const [onlyPending, setOnlyPending] = useState(false);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await participationService.getDirectGradingGrid(exerciseProgrammerId);
      setRows(list.filter((p) => !!p.utilisateurId));
      setDrafts({});
      setRowErrors({});
      setJustSaved({});
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('directGrading.loadError'));
    } finally {
      setLoading(false);
    }
  }, [exerciseProgrammerId, t]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [onlyPending, query]);

  const draftOf = (p: Participation): Draft =>
    drafts[String(p.utilisateurId)] ?? { note: p.note ?? '', appreciation: p.appreciation ?? '' };

  const setDraft = (p: Participation, patch: Partial<Draft>) => {
    const id = String(p.utilisateurId);
    setDrafts((prev) => ({ ...prev, [id]: { ...draftOf(p), ...patch } }));
    if (rowErrors[id]) setRowErrors((prev) => ({ ...prev, [id]: '' }));
    if (justSaved[id]) setJustSaved((prev) => ({ ...prev, [id]: false }));
  };

  const save = async (p: Participation) => {
    const id = String(p.utilisateurId);
    if (saving) return;
    const d = draftOf(p);
    const note = normalizeDirectNote(d.note);
    if (!note) {
      setRowErrors((prev) => ({ ...prev, [id]: t('directGrading.noteRequired') }));
      return;
    }
    if (isOutOfScale(note)) {
      setRowErrors((prev) => ({ ...prev, [id]: t('directGrading.noteOutOfScale') }));
      return;
    }
    setSaving(id);
    try {
      const saved = await participationService.gradeDirectly({
        utilisateurId: id,
        exerciseProgrammerId,
        note,
        appreciation: d.appreciation.trim() || undefined,
      });
      setRows((prev) =>
        prev.map((r) =>
          String(r.utilisateurId) === id
            ? {
                ...r,
                ...saved,
                // Keep the names of the grid when the answer does not repeat them.
                utilisateurNom: saved?.utilisateurNom ?? r.utilisateurNom,
                utilisateurPrenom: saved?.utilisateurPrenom ?? r.utilisateurPrenom,
                etatSoumission: saved?.etatSoumission ?? 'CORRIGE',
                note: saved?.note ?? note,
                appreciation: saved?.appreciation ?? (d.appreciation.trim() || undefined),
              }
            : r
        )
      );
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setRowErrors((prev) => ({ ...prev, [id]: '' }));
      setJustSaved((prev) => ({ ...prev, [id]: true }));
      const name = `${p.utilisateurPrenom || ''} ${p.utilisateurNom || ''}`.trim();
      notify('success', name ? t('directGrading.savedNamed', { name }) : t('directGrading.saved'));
      onSaved?.();
    } catch (e) {
      setRowErrors((prev) => ({ ...prev, [id]: e instanceof Error && e.message ? e.message : t('directGrading.saveError') }));
    } finally {
      setSaving(null);
    }
  };

  const gradedCount = rows.filter((r) => stateOf(r) === 'graded').length;
  const onlineCount = rows.filter((r) => stateOf(r) === 'online').length;
  const q = query.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    if (onlyPending && stateOf(r) === 'graded') return false;
    if (!q) return true;
    return `${r.utilisateurPrenom || ''} ${r.utilisateurNom || ''}`.toLowerCase().includes(q);
  });
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const chip = (state: RowState) => {
    const cfg =
      state === 'graded'
        ? { tone: tone('green'), icon: 'check-circle', label: t('directGrading.state.graded') }
        : state === 'online'
          ? { tone: tone('orange'), icon: 'file-signature', label: t('directGrading.state.online') }
          : { tone: tone('gray'), icon: 'minus-circle', label: t('directGrading.state.none') };
    return (
      <View style={[styles.chip, { backgroundColor: cfg.tone.bg, borderColor: cfg.tone.bd }]}>
        <FontAwesome5 name={cfg.icon as any} size={9} color={cfg.tone.fg} solid />
        <Text style={[styles.chipText, { color: cfg.tone.fg }]} numberOfLines={1}>
          {cfg.label}
        </Text>
      </View>
    );
  };

  return (
    <View>
      {/* Section header */}
      <View style={styles.intro}>
        <View style={styles.introIcon}>
          <FontAwesome5 name="pen-alt" size={15} color={isDark ? '#A5B4FC' : '#4338CA'} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.introTitle}>{t('directGrading.title')}</Text>
          <Text style={styles.introText}>{t('directGrading.subtitle')}</Text>
          {noQuestions ? (
            <View style={styles.noQuestionTag}>
              <FontAwesome5 name="info-circle" size={10} color={isDark ? '#A5B4FC' : '#4338CA'} />
              <Text style={styles.noQuestionText}>{t('directGrading.noQuestionsHint')}</Text>
            </View>
          ) : null}
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="small" color="#7C3AED" />
          <Text style={styles.muted}>{t('directGrading.loading')}</Text>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <FontAwesome5 name="exclamation-triangle" size={22} color={colors.danger} />
          <Text style={[styles.muted, { textAlign: 'center' }]}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={load} activeOpacity={0.85}>
            <FontAwesome5 name="redo" size={11} color="#FFFFFF" />
            <Text style={styles.retryText}>{t('classDetails.retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : rows.length === 0 ? (
        <View style={styles.center}>
          <FontAwesome5 name="user-graduate" size={30} color={isDark ? '#475569' : '#D1D5DB'} />
          <Text style={[styles.muted, { textAlign: 'center' }]}>{t('directGrading.empty')}</Text>
        </View>
      ) : (
        <>
          {/* Progress + filters */}
          <View style={styles.summary}>
            <View style={styles.progressTop}>
              <Text style={styles.progressText}>{t('directGrading.progress', { done: gradedCount, total: rows.length })}</Text>
              {onlineCount > 0 ? (
                <Text style={[styles.progressSide, { color: tone('orange').fg }]}>{t('directGrading.onlineCount', { count: onlineCount })}</Text>
              ) : null}
            </View>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.round((gradedCount / rows.length) * 100)}%` }]} />
            </View>
            <View style={styles.filterRow}>
              {([false, true] as const).map((pendingOnly) => {
                const on = onlyPending === pendingOnly;
                return (
                  <TouchableOpacity
                    key={String(pendingOnly)}
                    style={[styles.filterPill, on && styles.filterPillOn]}
                    onPress={() => setOnlyPending(pendingOnly)}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.filterText, on && styles.filterTextOn]}>
                      {pendingOnly
                        ? t('directGrading.filterPending', { count: rows.length - gradedCount })
                        : t('directGrading.filterAll', { count: rows.length })}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {rows.length > PAGE_SIZE ? (
              <View style={styles.search}>
                <FontAwesome5 name="search" size={11} color={colors.textLight} />
                <TextInput
                  style={styles.searchInput}
                  value={query}
                  onChangeText={setQuery}
                  placeholder={t('directGrading.searchPlaceholder')}
                  placeholderTextColor={colors.textLight}
                  autoCorrect={false}
                  returnKeyType="search"
                />
              </View>
            ) : null}
            <Text style={styles.scaleHint}>{t('directGrading.scaleHint')}</Text>
          </View>

          {pageRows.length === 0 ? (
            <View style={styles.center}>
              <FontAwesome5 name="check-double" size={24} color={tone('green').fg} />
              <Text style={[styles.muted, { textAlign: 'center' }]}>
                {q ? t('directGrading.noMatch') : t('directGrading.allGraded')}
              </Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {pageRows.map((p) => {
                const id = String(p.utilisateurId);
                const state = stateOf(p);
                const d = draftOf(p);
                const dirty = !!drafts[id] && (d.note.trim() !== (p.note ?? '').trim() || d.appreciation.trim() !== (p.appreciation ?? '').trim());
                const busy = saving === id;
                const done = !!justSaved[id] && !dirty;
                const name = `${p.utilisateurPrenom || ''} ${p.utilisateurNom || ''}`.trim() || t('directGrading.studentFallback');
                return (
                  <View key={id} style={[styles.row, state === 'graded' && { borderColor: tone('green').bd }]}>
                    <View style={styles.rowHead}>
                      <View style={styles.avatar}>
                        <Text style={styles.avatarText}>{initialsOf(p)}</Text>
                      </View>
                      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                        <Text style={styles.name} numberOfLines={1}>
                          {name}
                        </Text>
                        {chip(state)}
                      </View>
                      {state === 'graded' && p.note ? (
                        <View style={[styles.notePill, { backgroundColor: tone('green').bg, borderColor: tone('green').bd }]}>
                          <Text style={[styles.notePillText, { color: tone('green').fg }]}>{p.note}</Text>
                        </View>
                      ) : null}
                    </View>

                    {state === 'online' ? <Text style={styles.onlineHint}>{t('directGrading.onlineHint')}</Text> : null}

                    <View style={styles.inputs}>
                      <View style={styles.noteField}>
                        <Text style={styles.fieldLabel}>
                          {t('directGrading.noteLabel')} <Text style={{ color: colors.danger }}>*</Text>
                        </Text>
                        <TextInput
                          style={[styles.input, rowErrors[id] ? styles.inputError : null]}
                          value={d.note}
                          onChangeText={(v) => setDraft(p, { note: v })}
                          placeholder={t('directGrading.notePlaceholder')}
                          placeholderTextColor={colors.textLight}
                          keyboardType="numbers-and-punctuation"
                          editable={!busy}
                          maxLength={20}
                          accessibilityLabel={`${t('directGrading.noteLabel')} — ${name}`}
                        />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.fieldLabel}>{t('directGrading.appreciationLabel')}</Text>
                        <TextInput
                          style={[styles.input, styles.appreciationInput]}
                          value={d.appreciation}
                          onChangeText={(v) => setDraft(p, { appreciation: v })}
                          placeholder={t('directGrading.appreciationPlaceholder')}
                          placeholderTextColor={colors.textLight}
                          editable={!busy}
                          multiline
                          maxLength={500}
                          accessibilityLabel={`${t('directGrading.appreciationLabel')} — ${name}`}
                        />
                      </View>
                    </View>

                    {rowErrors[id] ? (
                      <View style={styles.rowError}>
                        <FontAwesome5 name="exclamation-circle" size={11} color={colors.dangerText} />
                        <Text style={styles.rowErrorText}>{rowErrors[id]}</Text>
                      </View>
                    ) : null}

                    <TouchableOpacity
                      style={[styles.saveBtn, done && styles.saveBtnDone, (busy || (!!saving && !busy)) && { opacity: 0.6 }]}
                      onPress={() => save(p)}
                      disabled={!!saving}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityLabel={`${t('directGrading.save')} — ${name}`}
                    >
                      {busy ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <FontAwesome5 name={done ? 'check' : 'save'} size={12} color="#FFFFFF" />
                      )}
                      <Text style={styles.saveText}>
                        {done ? t('directGrading.savedShort') : state === 'graded' ? t('directGrading.update') : t('directGrading.save')}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          )}

          {totalPages > 1 ? (
            <View style={styles.pager}>
              <TouchableOpacity
                style={[styles.pagerBtn, safePage === 1 && { opacity: 0.4 }]}
                disabled={safePage === 1}
                onPress={() => setPage(safePage - 1)}
                accessibilityRole="button"
                accessibilityLabel={t('common.previous')}
              >
                <FontAwesome5 name="chevron-left" size={10} color={colors.textMuted} />
                <Text style={styles.pagerBtnText}>{t('common.previous')}</Text>
              </TouchableOpacity>
              <Text style={styles.pagerText}>
                {safePage} / {totalPages}
              </Text>
              <TouchableOpacity
                style={[styles.pagerBtn, safePage === totalPages && { opacity: 0.4 }]}
                disabled={safePage === totalPages}
                onPress={() => setPage(safePage + 1)}
                accessibilityRole="button"
                accessibilityLabel={t('common.next')}
              >
                <Text style={styles.pagerBtnText}>{t('common.next')}</Text>
                <FontAwesome5 name="chevron-right" size={10} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
          ) : null}
        </>
      )}
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useThemeColors>, isDark: boolean) => {
  const card = isDark ? '#1E293B' : '#FFFFFF';
  const soft = isDark ? '#172033' : '#F8FAFF';
  const border = isDark ? '#334155' : '#E8EDF5';
  const input = isDark ? '#0F172A' : '#FFFFFF';
  const inputBorder = isDark ? '#475569' : '#D5DBE6';
  return StyleSheet.create({
    intro: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      padding: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(99,102,241,0.4)' : '#C7D2FE',
      backgroundColor: isDark ? 'rgba(99,102,241,0.14)' : '#EEF2FF',
      marginBottom: 12,
    },
    introIcon: {
      width: 34,
      height: 34,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? 'rgba(99,102,241,0.25)' : '#E0E7FF',
    },
    introTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
    introText: { fontSize: 12, lineHeight: 17, color: colors.textMuted, marginTop: 2 },
    noQuestionTag: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 8 },
    noQuestionText: { flex: 1, fontSize: 12, lineHeight: 16, fontWeight: '600', color: isDark ? '#A5B4FC' : '#4338CA' },

    center: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 28, paddingHorizontal: 12 },
    muted: { fontSize: 13, color: colors.textMuted },
    retryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.primary,
      borderRadius: 10,
      paddingHorizontal: 16,
      paddingVertical: 9,
    },
    retryText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },

    summary: { gap: 8, marginBottom: 12 },
    progressTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    progressText: { fontSize: 13, fontWeight: '700', color: colors.text },
    progressSide: { fontSize: 12, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
    progressTrack: { height: 6, borderRadius: 3, backgroundColor: isDark ? '#334155' : '#E5E7EB', overflow: 'hidden' },
    progressFill: { height: 6, borderRadius: 3, backgroundColor: '#22C55E' },
    filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    filterPill: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: border,
      backgroundColor: card,
    },
    filterPillOn: { backgroundColor: '#4F46E5', borderColor: '#4F46E5' },
    filterText: { fontSize: 12, fontWeight: '700', color: colors.textMuted },
    filterTextOn: { color: '#FFFFFF' },
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      borderWidth: 1,
      borderColor: inputBorder,
      borderRadius: 10,
      backgroundColor: input,
      paddingHorizontal: 12,
    },
    searchInput: { flex: 1, paddingVertical: 8, fontSize: 13, color: colors.text },
    scaleHint: { fontSize: 11, lineHeight: 15, color: colors.textLight },

    row: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: border,
      backgroundColor: card,
      padding: 12,
      gap: 10,
      ...shadow.sm,
      shadowOpacity: isDark ? 0 : 0.06,
    },
    rowHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    avatar: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? 'rgba(37,99,235,0.22)' : '#DBEAFE',
    },
    avatarText: { fontSize: 13, fontWeight: '800', color: isDark ? '#93C5FD' : '#1D4ED8' },
    name: { fontSize: 14, fontWeight: '700', color: colors.text },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 4,
      borderWidth: 1,
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 2,
      maxWidth: '100%',
    },
    chipText: { fontSize: 11, fontWeight: '700', flexShrink: 1 },
    notePill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
    notePillText: { fontSize: 13, fontWeight: '800' },
    onlineHint: { fontSize: 12, lineHeight: 16, color: colors.textMuted },

    inputs: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    noteField: { width: 96 },
    fieldLabel: { fontSize: 11, fontWeight: '700', color: colors.textMuted, marginBottom: 4 },
    input: {
      minHeight: 40,
      borderWidth: 1,
      borderColor: inputBorder,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 8,
      fontSize: 14,
      color: colors.text,
      backgroundColor: input,
    },
    inputError: { borderColor: colors.danger },
    appreciationInput: { textAlignVertical: 'top' },
    rowError: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      padding: 8,
      borderRadius: 8,
      backgroundColor: colors.dangerLight,
    },
    rowErrorText: { flex: 1, fontSize: 12, color: colors.dangerText },
    saveBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight: 40,
      borderRadius: 10,
      backgroundColor: '#4F46E5',
    },
    saveBtnDone: { backgroundColor: '#16A34A' },
    saveText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },

    pager: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      marginTop: 12,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: border,
    },
    pagerBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: border,
      backgroundColor: soft,
    },
    pagerBtnText: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
    pagerText: { fontSize: 12, color: colors.textMuted },
  });
};

export default DirectGradingPanel;
