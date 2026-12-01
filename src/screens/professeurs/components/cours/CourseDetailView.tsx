import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { Badge, Button } from '../../../../components/ui';
import { radius, spacing, typography, useThemeColors, shadow } from '../../../../styles/theme';
import { Cours } from './DashboardCoursBody';
import { formatDate, formatDateTime } from '../../../../utils/dates';
import { coursService } from '../../../../services/api';
import { Chapitre } from '../../../../types';
import CourseRichContent, { ChapterFile, extractChapterFiles, resolveChapterHtml } from '../../../shared/CourseRichContent';
import { useFileOpener } from '../../../../hooks/useFileOpener';

import { translate, useT } from '../../../../i18n';

/** Plain-text preview of a chapter's rich HTML (tags and entities removed). */
const chapterPreviewText = (html?: string | null): string =>
  String(html ?? '')
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

const chapterKeyOf = (ch: Chapitre, idx: number) => (ch.id ? String(ch.id) : `ch_${idx + 1}`);
export interface CourseDetailViewProps {
  cours: Cours;
  onBack: () => void;
  onEdit: (cours: Cours) => void;
  onDelete: (cours: Cours) => void;
  onProgram: (cours: Cours) => void;
}

/**
 * Full page Course Details View (Page seule et non modale).
 *
 * The "Chapitres" tab is a PREVIEW of the course content for its author: the chapters in order
 * (GET /cours/{id}/complet, the same source as the course reader and the edit form), each with its
 * title, a short text preview and media indicators (images / videos / attached files); a chapter
 * expands to its full rich content, rendered like in the reader.
 */
export const CourseDetailView = ({
  cours,
  onBack,
  onEdit,
  onDelete,
  onProgram,
}: CourseDetailViewProps) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [activeTab, setActiveTab] = useState<'details' | 'chapitres' | 'docs'>('details');
  const { t } = useT();
  const navigation = useNavigation<any>();
  const fileOpener = useFileOpener();

  // ── Chapters (full content) ──
  const [chapters, setChapters] = useState<Chapitre[] | null>(null);
  const [chaptersLoading, setChaptersLoading] = useState(true);
  const [chaptersError, setChaptersError] = useState('');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  /** Chapter HTML made loadable (storage URLs refreshed), resolved when the chapter is first opened. */
  const [resolved, setResolved] = useState<Record<string, string>>({});
  const urlCache = useRef(new Map<string, string>());
  const [redacteurId, setRedacteurId] = useState<string | undefined>(cours.redacteurId || undefined);

  const loadChapters = useCallback(async () => {
    setChaptersLoading(true);
    setChaptersError('');
    try {
      const full = await coursService.getWithChapitres(cours.id);
      const sorted = [...(full.chapitres ?? [])].sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0));
      setChapters(sorted);
      if (full.redacteurId) setRedacteurId(String(full.redacteurId));
    } catch (e) {
      // Titles only (from the list) stay available as a fallback.
      setChapters(null);
      setChaptersError(e instanceof Error && e.message ? e.message : t('courseChapters.loadError'));
    } finally {
      setChaptersLoading(false);
    }
  }, [cours.id, t]);

  useEffect(() => {
    setExpandedKey(null);
    setResolved({});
    urlCache.current = new Map();
    loadChapters();
  }, [loadChapters]);

  /** Chapters shown: the full ones once loaded, else the titles the list already had. */
  const shownChapters: Chapitre[] = useMemo(
    () =>
      chapters ??
      (cours.chapitresDetailles?.length
        ? cours.chapitresDetailles.map((c): Chapitre => ({ titre: c.title, contenu: c.content }))
        : (cours.chapitres ?? []).map((titre): Chapitre => ({ titre }))),
    [chapters, cours.chapitres, cours.chapitresDetailles]
  );
  const chapterCount = shownChapters.length;

  const filesByKey = useMemo(() => {
    const out: Record<string, ChapterFile[]> = {};
    shownChapters.forEach((ch, i) => {
      const key = chapterKeyOf(ch, i);
      out[key] = ch.contenu ? extractChapterFiles(resolved[key] ?? ch.contenu, key) : [];
    });
    return out;
  }, [shownChapters, resolved]);

  const toggleChapter = (ch: Chapitre, idx: number) => {
    const key = chapterKeyOf(ch, idx);
    if (expandedKey === key) {
      setExpandedKey(null);
      return;
    }
    setExpandedKey(key);
    if (ch.contenu && resolved[key] === undefined) {
      resolveChapterHtml(ch.contenu, redacteurId, urlCache.current)
        .then((html) => setResolved((prev) => ({ ...prev, [key]: html })))
        .catch(() => setResolved((prev) => ({ ...prev, [key]: ch.contenu as string })));
    }
  };

  const openChapterLink = (url: string, meta?: { fileName?: string; contentType?: string }) => {
    const known = Object.values(filesByKey)
      .flat()
      .find((f) => f.url === url);
    fileOpener.openLink(url, known ? { fileName: known.fileName } : (meta ?? {}), `link:${url}`);
  };

  /** The course exactly as the students read it (full-screen reader, no progress recorded). */
  const openReader = () => navigation.navigate('CourseViewer', { coursId: cours.id, readOnlyProgress: true });

  const handleShare = async () => {
    try {
      await Share.share({
        message: `Cours : ${cours.titre}\n${cours.description || ''}`,
        title: cours.titre,
      });
    } catch {
      // ignore
    }
  };

  const isPublie = cours.etat === 'PUBLIE';

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity hitSlop={10} accessibilityRole="button" accessibilityLabel={translate('common.back')} onPress={onBack} style={styles.backButton}>
          <FontAwesome5 name="arrow-left" size={18} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerEyebrow}>Détails du cours</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {cours.titre}
          </Text>
        </View>
        <TouchableOpacity hitSlop={10} accessibilityRole="button" accessibilityLabel={translate('a11y.share')} style={styles.headerShareBtn} onPress={handleShare}>
          <FontAwesome5 name="share-alt" size={15} color={colors.text} />
        </TouchableOpacity>
      </View>

      {/* Tabs */}
      <View style={styles.tabsContainer}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'details' && styles.activeTab]}
          onPress={() => setActiveTab('details')}
        >
          <Text style={[styles.tabText, activeTab === 'details' && styles.activeTabText]}>
            Détails
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'chapitres' && styles.activeTab]}
          onPress={() => setActiveTab('chapitres')}
        >
          <Text style={[styles.tabText, activeTab === 'chapitres' && styles.activeTabText]}>
            Chapitres ({chapterCount})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'docs' && styles.activeTab]}
          onPress={() => setActiveTab('docs')}
        >
          <Text style={[styles.tabText, activeTab === 'docs' && styles.activeTabText]}>
            Informations
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.content}
        contentContainerStyle={{ paddingBottom: 100 }}
        showsVerticalScrollIndicator={false}
      >
        {activeTab === 'details' && (
          <>
            <View style={styles.card}>
              <View style={styles.titleRow}>
                <View style={styles.courseIconBox}>
                  <Text style={styles.courseIconText}>
                    {cours.titre.substring(0, 2).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.courseTitle}>{cours.titre}</Text>
                  <View style={styles.badgeRow}>
                    <Badge
                      label={cours.etat}
                      tone={isPublie ? 'success' : 'warning'}
                    />
                    <Badge
                      label={cours.restriction || 'PUBLIC'}
                      tone="neutral"
                    />
                  </View>
                </View>
              </View>

              {cours.description ? (
                <View style={styles.section}>
                  <Text style={styles.sectionLabel}>Description</Text>
                  <Text style={styles.sectionText}>{cours.description}</Text>
                </View>
              ) : null}

              {cours.references ? (
                <View style={styles.section}>
                  <Text style={styles.sectionLabel}>Références & Bibliographie</Text>
                  <Text style={styles.sectionText}>{cours.references}</Text>
                </View>
              ) : null}

              <View style={styles.metaBox}>
                <View style={styles.metaRow}>
                  <FontAwesome5 name="calendar-alt" size={13} color={colors.textMuted} />
                  <Text style={styles.metaText}>
                    Créé le : {formatDate(cours.dateCreation)}
                  </Text>
                </View>
                <View style={styles.metaRow}>
                  <FontAwesome5 name="book" size={13} color={colors.textMuted} />
                  <Text style={styles.metaText}>
                    Chapitres enregistrés : {chapterCount}
                  </Text>
                </View>
              </View>

              {/* Action Buttons */}
              <View style={styles.actionsBar}>
                <Button
                  label="Programmer ce cours"
                  onPress={() => onProgram(cours)}
                  style={{ flex: 1, backgroundColor: colors.primary }}
                />
                <TouchableOpacity hitSlop={10} accessibilityRole="button" accessibilityLabel={translate('common.edit')}
                  style={styles.actionIconButton}
                  onPress={() => onEdit(cours)}
                >
                  <FontAwesome5 name="edit" size={15} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity hitSlop={10} accessibilityRole="button" accessibilityLabel={translate('common.delete')}
                  style={[styles.actionIconButton, { borderColor: colors.danger }]}
                  onPress={() => onDelete(cours)}
                >
                  <FontAwesome5 name="trash-alt" size={15} color={colors.danger} />
                </TouchableOpacity>
              </View>
            </View>
          </>
        )}

        {activeTab === 'chapitres' && (
          <View style={styles.card}>
            <View style={styles.chaptersHead}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.cardTitle, { marginBottom: 2 }]}>{t('courseChapters.title')}</Text>
                <Text style={styles.chaptersSub}>{t('courseChapters.subtitle')}</Text>
              </View>
              {chaptersLoading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
            </View>

            {chaptersError ? (
              <TouchableOpacity style={styles.chaptersError} onPress={loadChapters} activeOpacity={0.8} accessibilityRole="button">
                <FontAwesome5 name="exclamation-circle" size={13} color={colors.dangerText} />
                <Text style={styles.chaptersErrorText}>
                  {chaptersError} {t('common.tapToRetry')}
                </Text>
              </TouchableOpacity>
            ) : null}

            {chapterCount === 0 ? (
              chaptersLoading ? null : (
                <View style={styles.chaptersEmpty}>
                  <FontAwesome5 name="book-open" size={26} color={colors.textLight} />
                  <Text style={styles.emptyText}>{t('courseChapters.empty')}</Text>
                </View>
              )
            ) : (
              shownChapters.map((ch, i) => {
                const key = chapterKeyOf(ch, i);
                const expanded = expandedKey === key;
                const preview = chapterPreviewText(ch.contenu);
                const files = filesByKey[key] ?? [];
                const images = files.filter((f) => f.type === 'image').length;
                const videos = files.filter((f) => f.type === 'video').length;
                const docs = files.length - images - videos;
                const hasContent = !!ch.contenu;
                return (
                  <View key={key} style={[styles.chapterCard, expanded && styles.chapterCardOpen]}>
                    <TouchableOpacity
                      style={styles.chapterRow}
                      onPress={() => toggleChapter(ch, i)}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityState={{ expanded }}
                      accessibilityLabel={`${i + 1}. ${ch.titre || t('courseChapters.untitled', { n: i + 1 })}`}
                    >
                      <View style={[styles.chapterNumBox, expanded && styles.chapterNumBoxOpen]}>
                        <Text style={[styles.chapterNumText, expanded && { color: colors.white }]}>{i + 1}</Text>
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.chapterTitle} numberOfLines={expanded ? undefined : 2}>
                          {ch.titre || t('courseChapters.untitled', { n: i + 1 })}
                        </Text>
                        {!expanded ? (
                          <Text style={[styles.chapterPreview, !preview && styles.chapterPreviewEmpty]} numberOfLines={2}>
                            {preview ||
                              (chapters === null && chaptersLoading
                                ? t('courseChapters.loading')
                                : files.length > 0
                                  ? t('courseChapters.mediaOnly')
                                  : t('courseChapters.noContent'))}
                          </Text>
                        ) : null}
                        {files.length > 0 ? (
                          <View style={styles.mediaRow}>
                            {images > 0 ? <MediaChip icon="image" label={t('courseChapters.images', { count: images })} /> : null}
                            {videos > 0 ? <MediaChip icon="video" label={t('courseChapters.videos', { count: videos })} /> : null}
                            {docs > 0 ? <MediaChip icon="paperclip" label={t('courseChapters.files', { count: docs })} /> : null}
                          </View>
                        ) : null}
                      </View>
                      <FontAwesome5 name={expanded ? 'chevron-up' : 'chevron-down'} size={12} color={colors.textLight} />
                    </TouchableOpacity>

                    {expanded ? (
                      <View style={styles.chapterBody}>
                        {!hasContent ? (
                          <Text style={styles.emptyText}>{t('courseChapters.noContent')}</Text>
                        ) : resolved[key] === undefined ? (
                          <View style={styles.chapterLoading}>
                            <ActivityIndicator size="small" color={colors.primary} />
                            <Text style={styles.chaptersSub}>{t('courseChapters.loading')}</Text>
                          </View>
                        ) : (
                          <CourseRichContent html={resolved[key]} onOpenLink={openChapterLink} />
                        )}
                      </View>
                    ) : null}
                  </View>
                );
              })
            )}

            {chapterCount > 0 ? (
              <TouchableOpacity style={styles.readerBtn} onPress={openReader} activeOpacity={0.85} accessibilityRole="button">
                <FontAwesome5 name="book-reader" size={13} color={colors.primary} />
                <Text style={styles.readerBtnText}>{t('courseChapters.openReader')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}

        {activeTab === 'docs' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Renseignements complémentaires</Text>
            <DetailLine label="Statut" value={cours.etat} />
            <DetailLine label="Visibilité" value={cours.restriction || 'PUBLIC'} />
            <DetailLine label="Date de création" value={formatDateTime(cours.dateCreation)} />
          </View>
        )}

        <View style={{ height: 60 }} />
      </ScrollView>
      {fileOpener.host}
    </View>
  );
};

/** Media indicator of a chapter ("2 images", "1 vidéo", "3 fichiers"). */
const MediaChip = ({ icon, label }: { icon: string; label: string }) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.mediaChip}>
      <FontAwesome5 name={icon as any} size={9} color={colors.primaryText} />
      <Text style={styles.mediaChipText}>{label}</Text>
    </View>
  );
};

const DetailLine = ({ label, value }: { label: string; value: string }) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
  <View style={styles.detailLine}>
    <Text style={styles.detailLabel}>{label}</Text>
    <Text style={styles.detailValue}>{value}</Text>
  </View>
  );
};

const createStyles = (colors: ReturnType<typeof useThemeColors>) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 14,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  backButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerEyebrow: { ...typography.caption, color: colors.textMuted },
  headerTitle: { ...typography.h3, color: colors.text },
  headerShareBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.grayLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabsContainer: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: 16,
  },
  tab: {
    paddingVertical: 12,
    marginRight: 20,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  activeTab: { borderBottomColor: colors.primary },
  tabText: { ...typography.body, color: colors.textMuted },
  activeTabText: { color: colors.primary, fontWeight: '700' },
  content: { flex: 1, padding: 16 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
    ...shadow.card,
  },
  titleRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md },
  courseIconBox: {
    width: 50,
    height: 50,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  courseIconText: { color: colors.white, fontSize: 18, fontWeight: 'bold' },
  courseTitle: { ...typography.h2, color: colors.text, marginBottom: 4 },
  badgeRow: { flexDirection: 'row', gap: spacing.xs },
  section: { marginTop: spacing.md },
  sectionLabel: { ...typography.caption, color: colors.textMuted, fontWeight: '700', marginBottom: 2 },
  sectionText: { ...typography.body, color: colors.text },
  metaBox: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 8,
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaText: { ...typography.caption, color: colors.textMuted },
  actionsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  actionIconButton: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { ...typography.h3, color: colors.text, marginBottom: spacing.md },
  emptyText: { ...typography.caption, color: colors.textMuted, fontStyle: 'italic' },
  chaptersHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginBottom: spacing.md },
  chaptersSub: { ...typography.caption, color: colors.textMuted },
  chaptersError: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.dangerLight,
    marginBottom: spacing.md,
  },
  chaptersErrorText: { ...typography.caption, color: colors.dangerText, flex: 1 },
  chaptersEmpty: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
  chapterCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.background,
    marginBottom: spacing.sm,
    overflow: 'hidden',
  },
  chapterCardOpen: { borderColor: colors.primaryMid, backgroundColor: colors.surface },
  chapterRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    padding: spacing.md,
  },
  chapterNumBoxOpen: { backgroundColor: colors.primary },
  chapterPreview: { ...typography.caption, color: colors.textMuted, marginTop: 2 },
  chapterPreviewEmpty: { fontStyle: 'italic', color: colors.textLight },
  mediaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  mediaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.primaryLight,
  },
  mediaChipText: { ...typography.tiny, color: colors.primaryText },
  chapterBody: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    padding: spacing.md,
  },
  chapterLoading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  readerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
    paddingVertical: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  readerBtnText: { ...typography.bodyBold, color: colors.primary },
  chapterNumBox: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chapterNumText: { color: colors.primary, fontWeight: '700', fontSize: 12 },
  chapterTitle: { ...typography.bodyBold, color: colors.text },
  detailLine: {
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  detailLabel: { ...typography.caption, color: colors.textMuted, fontWeight: '700', fontSize: 10, textTransform: 'uppercase' },
  detailValue: { ...typography.body, color: colors.text, marginTop: 2 },
});

export default CourseDetailView;
