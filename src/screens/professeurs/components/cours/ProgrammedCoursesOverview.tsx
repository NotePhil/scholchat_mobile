import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { FontAwesome5 } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { BottomSheet, EmptyState } from "../../../../components/ui";
import { CollapsibleHeader, CountPill, SectionState } from "../../../../components/common/LearningUI";
import { gradients, radius, spacing, typography, useThemeColors } from "../../../../styles/theme";
import { useThemeStore } from "../../../../store/useThemeStore";
import { coursProgrammerService, coursService, userService } from "../../../../services/api";
import { SessionMode } from "../../../../services/api/liveSessionService";
import { useUser } from "../../../../context/UserContext";
import { ClassEntity, CoursProgramme } from "../../../../types";
import { formatDate, formatDateTime, formatTime, serverDateMs } from "../../../../utils/dates";
import { useT, translate } from "../../../../i18n";
import type { Cours } from "./DashboardCoursBody";

let LinearGradient: any;
try {
  LinearGradient = require("expo-linear-gradient").LinearGradient;
} catch {
  LinearGradient = ({ children, style, colors: c }: any) => (
    <View style={[style, { backgroundColor: c?.[0] }]}>{children}</View>
  );
}

type FilterId = "all" | "PLANIFIE" | "EN_COURS" | "TERMINE" | "ANNULE";
const FILTERS: FilterId[] = ["all", "PLANIFIE", "EN_COURS", "TERMINE", "ANNULE"];

type ScheduledItem = CoursProgramme & {
  cours: { id?: string; titre?: string; description?: string };
  isOwn: boolean;
  professeurNom?: string;
};

const STATUS_ORDER: Record<string, number> = { EN_COURS: 0, PLANIFIE: 1, ANNULE: 2, TERMINE: 3 };

const STATUS_META: Record<
  string,
  { label: string; bg: string; fg: string; bgDark: string; fgDark: string; icon: string }
> = {
  PLANIFIE: { label: "Planifié", bg: "#DBEAFE", fg: "#1D4ED8", bgDark: "rgba(59,130,246,0.2)", fgDark: "#93C5FD", icon: "clock" },
  EN_COURS: { label: "En cours", bg: "#DCFCE7", fg: "#15803D", bgDark: "rgba(34,197,94,0.2)", fgDark: "#86EFAC", icon: "play-circle" },
  TERMINE: { label: "Terminé", bg: "#F3F4F6", fg: "#4B5563", bgDark: "rgba(148,163,184,0.2)", fgDark: "#CBD5E1", icon: "check-circle" },
  ANNULE: { label: "Annulé", bg: "#FEE2E2", fg: "#B91C1C", bgDark: "rgba(239,68,68,0.2)", fgDark: "#FCA5A5", icon: "times-circle" },
};

const SESSION_MODES: { key: SessionMode; icon: string; label: string; desc: string }[] = [
  { key: "VIDEO", icon: "video", label: "Vidéo", desc: "Caméra + micro + contenu du cours" },
  { key: "AUDIO", icon: "microphone", label: "Audio", desc: "Micro uniquement + contenu du cours" },
  { key: "CONTENT_ONLY", icon: "book-open", label: "Contenu seul", desc: "Partage de contenu sans audio/vidéo" },
];

const className = (c: ClassEntity) => c.nom || (c as any).name || (c as any).titre || `Classe ${c.id}`;

const fmtDate = (d?: string | null) => (d ? formatDate(d) : "");
const fmtTime = (d?: string | null) => (d ? formatTime(d, { hour: "2-digit", minute: "2-digit" }) : "");
const fmtDateTime = (d?: string | null) =>
  d
    ? formatDateTime(d, {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

interface Props {
  classes: ClassEntity[];
  classesLoading: boolean;
  coursList: Cours[];
  /** Open the scheduling form, optionally with a class preselected. */
  onSchedule: (classId?: string) => void;
  /** Open the edit/reprogram form for an existing programmed course. */
  onEditScheduled: (item: CoursProgramme) => void;
  /** Bumped by parent's pull-to-refresh. */
  refreshKey?: number;
  /** Report total programmed courses count to parent for the tab badge. */
  onCountChange?: (count: number) => void;
}

/**
 * Professor "Cours programmés" view inside Gestion des Cours — mirrors
 * ProgrammedExercisesOverview: status filter chips with counts, search,
 * include-past toggle, collapsible class groups, and full session actions
 * (Démarrer / Rejoindre / Terminer / Annuler / Voir / Modifier / Reprogrammer / Supprimer).
 */
const ProgrammedCoursesOverview = ({
  classes,
  classesLoading,
  coursList,
  onSchedule,
  onEditScheduled,
  refreshKey = 0,
  onCountChange,
}: Props) => {
  const { user } = useUser();
  const navigation = useNavigation<any>();
  const colors = useThemeColors();
  const isDark = useThemeStore((s) => s.mode === "dark");
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { t } = useT();

  const [items, setItems] = useState<ScheduledItem[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [filter, setFilter] = useState<FilterId>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [showPast, setShowPast] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detailItem, setDetailItem] = useState<ScheduledItem | null>(null);
  const [launcherItem, setLauncherItem] = useState<ScheduledItem | null>(null);
  const [selectedMode, setSelectedMode] = useState<SessionMode>("VIDEO");

  const seqRef = useRef(0);
  const userId = user?.userId ?? "";

  const loadProgrammed = useCallback(async () => {
    if (!userId) return;
    const seq = ++seqRef.current;
    setStatus((prev) => (prev === "ready" ? "ready" : "loading"));
    setErrorMsg("");
    try {
      const [accRes, ownRes] = await Promise.allSettled([
        coursProgrammerService.getAccessible(userId),
        coursProgrammerService.getByProfessor(userId),
      ]);
      if (seq !== seqRef.current) return;
      if (accRes.status === "rejected" && ownRes.status === "rejected") {
        throw accRes.reason || ownRes.reason;
      }
      const raw = [
        ...(accRes.status === "fulfilled" ? accRes.value || [] : []),
        ...(ownRes.status === "fulfilled" ? ownRes.value || [] : []),
      ];

      // Deduplicate by id
      const uniqueMap = new Map<string, CoursProgramme>();
      raw.forEach((sc) => {
        if (sc?.id) uniqueMap.set(String(sc.id), sc);
      });
      const deduped = Array.from(uniqueMap.values());

      // Course title lookup
      const coursesMap = new Map<string, { id?: string; titre?: string; description?: string }>();
      coursList.forEach((c) => coursesMap.set(String(c.id), c));

      const missingIds = [
        ...new Set(
          deduped
            .filter((sc) => sc.coursId && !coursesMap.has(String(sc.coursId)))
            .map((sc) => String(sc.coursId))
        ),
      ];
      if (missingIds.length > 0) {
        const accessible = await coursService.getAccessible(userId).catch(() => []);
        if (seq !== seqRef.current) return;
        (accessible || []).forEach((c: any) => {
          if (c?.id) coursesMap.set(String(c.id), c);
        });
      }

      // Resolve non-owner professor names
      const nonOwnIds = [
        ...new Set(
          deduped
            .filter((sc) => sc.professeurId && String(sc.professeurId) !== String(userId))
            .map((sc) => String(sc.professeurId))
        ),
      ];
      const profNames: Record<string, string> = {};
      if (nonOwnIds.length > 0) {
        await Promise.allSettled(
          nonOwnIds.map(async (pId) => {
            try {
              const u: any = await userService.getUserById(pId);
              if (u) {
                profNames[pId] = `${u.prenom || ""} ${u.nom || ""}`.trim() || u.email || pId;
              }
            } catch {
              /* ignore */
            }
          })
        );
      }
      if (seq !== seqRef.current) return;

      const enriched: ScheduledItem[] = deduped
        .map((sc) => {
          const isOwn = String(sc.professeurId) === String(userId);
          return {
            ...sc,
            isOwn,
            professeurNom: !isOwn && sc.professeurId ? profNames[String(sc.professeurId)] : undefined,
            cours: (sc.cours as any) ||
              coursesMap.get(String(sc.coursId)) || {
                id: sc.coursId,
                titre: sc.description || "Cours sans titre",
                description: "",
              },
          };
        })
        .sort((a, b) => {
          const oa = STATUS_ORDER[a.etatCoursProgramme ?? ""] ?? 4;
          const ob = STATUS_ORDER[b.etatCoursProgramme ?? ""] ?? 4;
          return oa !== ob
            ? oa - ob
            : serverDateMs(a.dateCoursPrevue ?? 0) - serverDateMs(b.dateCoursPrevue ?? 0);
        });

      setItems(enriched);
      setStatus("ready");
      onCountChange?.(enriched.length);
    } catch (e) {
      if (seq !== seqRef.current) return;
      setStatus("error");
      setErrorMsg(e instanceof Error ? e.message : "Impossible de charger les cours programmés");
    }
  }, [userId, coursList, onCountChange]);

  useEffect(() => {
    loadProgrammed();
  }, [loadProgrammed, refreshKey]);

  const counts = useMemo(() => {
    const out: Record<FilterId, number> = { all: items.length, PLANIFIE: 0, EN_COURS: 0, TERMINE: 0, ANNULE: 0 };
    items.forEach((sc) => {
      const k = sc.etatCoursProgramme as FilterId;
      if (k && k in out) out[k] += 1;
    });
    return out;
  }, [items]);

  const filtered = useMemo(() => {
    const now = Date.now();
    const q = searchTerm.trim().toLowerCase();
    return items.filter((sc) => {
      if (!showPast) {
        const keep =
          sc.etatCoursProgramme === "EN_COURS" ||
          !sc.dateCoursPrevue ||
          serverDateMs(sc.dateCoursPrevue, NaN) >= now;
        if (!keep) return false;
      }
      if (filter !== "all" && sc.etatCoursProgramme !== filter) return false;
      if (q) {
        const hay = `${sc.cours?.titre || ""} ${sc.lieu || ""} ${sc.description || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, showPast, filter, searchTerm]);

  const classIdsOf = (sc: ScheduledItem): string[] => {
    const ids = new Set<string>();
    (sc.classesIds ?? []).forEach((id) => id && ids.add(String(id)));
    if (sc.classeId) ids.add(String(sc.classeId));
    (sc.classes ?? []).forEach((c) => c?.id && ids.add(String(c.id)));
    return Array.from(ids);
  };

  // Lifecycle actions
  const runAction = async (id: string, fn: () => Promise<unknown>, failTitle: string) => {
    setBusyId(id);
    try {
      await fn();
      await loadProgrammed();
    } catch (err) {
      Alert.alert(failTitle, err instanceof Error ? err.message : "Une erreur est survenue.");
    } finally {
      setBusyId(null);
    }
  };

  const handleLaunch = (mode: SessionMode) => {
    if (!launcherItem) return;
    const coursId = launcherItem.cours?.id || launcherItem.coursId;
    if (!coursId) return;
    const target = launcherItem;
    setLauncherItem(null);
    navigation.navigate("LiveSession", {
      coursId,
      isHost: true,
      scheduledId: target.id,
      launchMode: mode,
      coursTitle: target.cours?.titre,
    });
  };

  const handleJoin = (sc: ScheduledItem) => {
    navigation.navigate("LiveSession", {
      coursId: sc.cours?.id || sc.coursId,
      isHost: sc.isOwn,
      scheduledId: sc.id,
      coursTitle: sc.cours?.titre,
    });
  };

  const handleEnd = (sc: ScheduledItem) => {
    Alert.alert("Terminer le cours", `Terminer la session "${sc.cours?.titre || "Cours"}" ?`, [
      { text: "Annuler", style: "cancel" },
      {
        text: "Terminer",
        onPress: () =>
          runAction(
            sc.id,
            () =>
              coursProgrammerService.update(sc.id, {
                etatCoursProgramme: "TERMINE",
                dateFinEffectif: new Date().toISOString(),
              }),
            "Erreur"
          ),
      },
    ]);
  };

  const handleCancel = (sc: ScheduledItem) => {
    Alert.alert(
      "Annuler le cours programmé",
      "Êtes-vous sûr de vouloir annuler cette session ? Cette action est irréversible.",
      [
        { text: "Retour", style: "cancel" },
        {
          text: "Confirmer",
          style: "destructive",
          onPress: () =>
            runAction(
              sc.id,
              () =>
                coursProgrammerService.update(sc.id, {
                  etatCoursProgramme: "ANNULE",
                  description: "Annulé: Annulé par le professeur",
                  dateDebutEffectif: null,
                  dateFinEffectif: null,
                } as any),
              "Erreur"
            ),
        },
      ]
    );
  };

  const handleDelete = (sc: ScheduledItem) => {
    Alert.alert(
      "Supprimer le cours programmé",
      "Cette action est irréversible. Le cours programmé sera définitivement supprimé.",
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Supprimer",
          style: "destructive",
          onPress: () => runAction(sc.id, () => coursProgrammerService.remove(sc.id), "Erreur"),
        },
      ]
    );
  };

  const toggle = (k: string) => setCollapsed((p) => ({ ...p, [k]: !p[k] }));

  if (classesLoading || (status === "loading" && items.length === 0)) {
    return (
      <SectionState
        status="loading"
        loadingLabel={t("learning.prof.courses.loadingProgrammed")}
        errorLabel=""
        onRetry={loadProgrammed}
      />
    );
  }

  if (status === "error" && items.length === 0) {
    return (
      <SectionState
        status="error"
        loadingLabel=""
        errorLabel={t("learning.prof.courses.loadError")}
        message={errorMsg}
        onRetry={loadProgrammed}
      />
    );
  }

  if (classes.length === 0 && items.length === 0) {
    return (
      <EmptyState
        icon="calendar-alt"
        title={t("learning.prof.courses.noClassTitle")}
        message={t("learning.prof.courses.noClass")}
      />
    );
  }

  // Group items by class; also keep any unattached sessions in a final group
  const knownClassIds = new Set(classes.map((c) => String(c.id)));
  const otherItems = filtered.filter((sc) => {
    const ids = classIdsOf(sc);
    return ids.length === 0 || !ids.some((id) => knownClassIds.has(id));
  });

  const renderCard = (sc: ScheduledItem) => {
    const etat = sc.etatCoursProgramme || "PLANIFIE";
    const meta = STATUS_META[etat] || STATUS_META.PLANIFIE;
    const isReprog = etat === "TERMINE" || etat === "ANNULE";
    const canDelete = sc.isOwn && isReprog;
    const isBusy = busyId === sc.id;

    return (
      <View key={sc.id} style={styles.card}>
        {/* Ownership + Status row */}
        <View style={styles.cardTopMeta}>
          <View
            style={[
              styles.ownerBadge,
              {
                backgroundColor: sc.isOwn
                  ? isDark
                    ? "rgba(99,102,241,0.2)"
                    : "#EEF2FF"
                  : isDark
                  ? "rgba(245,158,11,0.18)"
                  : "#FFFBEB",
              },
            ]}
          >
            <FontAwesome5
              name={sc.isOwn ? "user-check" : "users"}
              size={10}
              color={sc.isOwn ? (isDark ? "#A5B4FC" : "#4338CA") : isDark ? "#FCD34D" : "#B45309"}
            />
            <Text
              style={[
                styles.ownerText,
                { color: sc.isOwn ? (isDark ? "#A5B4FC" : "#4338CA") : isDark ? "#FCD34D" : "#B45309" },
              ]}
              numberOfLines={1}
            >
              {sc.isOwn ? "Votre cours" : sc.professeurNom || "Autre professeur"}
            </Text>
          </View>

          <View style={[styles.statusBadge, { backgroundColor: isDark ? meta.bgDark : meta.bg }]}>
            <FontAwesome5 name={meta.icon as any} size={10} color={isDark ? meta.fgDark : meta.fg} />
            <Text style={[styles.statusText, { color: isDark ? meta.fgDark : meta.fg }]}>{meta.label}</Text>
          </View>
        </View>

        {/* Title & details */}
        <Text style={styles.cardTitle} numberOfLines={2}>
          {sc.cours?.titre || "Cours sans titre"}
        </Text>

        <View style={styles.metaStack}>
          {sc.dateCoursPrevue ? (
            <View style={styles.metaRow}>
              <FontAwesome5 name="calendar-alt" size={11} color={colors.textMuted} />
              <Text style={styles.metaText}>
                Prévu : {fmtDate(sc.dateCoursPrevue)} à {fmtTime(sc.dateCoursPrevue)}
              </Text>
            </View>
          ) : null}
          {etat !== "PLANIFIE" && sc.dateDebutEffectif ? (
            <View style={styles.metaRow}>
              <FontAwesome5 name="clock" size={11} color="#16A34A" />
              <Text style={[styles.metaText, { color: "#16A34A" }]}>Début : {fmtTime(sc.dateDebutEffectif)}</Text>
            </View>
          ) : null}
          {etat === "TERMINE" && sc.dateFinEffectif ? (
            <View style={styles.metaRow}>
              <FontAwesome5 name="clock" size={11} color={colors.textMuted} />
              <Text style={styles.metaText}>Fin : {fmtTime(sc.dateFinEffectif)}</Text>
            </View>
          ) : null}
          {sc.lieu ? (
            <View style={styles.metaRow}>
              <FontAwesome5 name="map-marker-alt" size={11} color={colors.textMuted} />
              <Text style={styles.metaText} numberOfLines={1}>
                {sc.lieu}
              </Text>
            </View>
          ) : null}
          {sc.description ? (
            <Text style={styles.cardDesc} numberOfLines={2}>
              {sc.description}
            </Text>
          ) : null}
        </View>

        {/* Actions */}
        <View style={styles.actionsRow}>
          {isBusy ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <>
              {sc.isOwn && etat === "PLANIFIE" ? (
                <TouchableOpacity
                  style={[styles.actBtn, { backgroundColor: isDark ? "rgba(34,197,94,0.2)" : "#DCFCE7", flexGrow: 1 }]}
                  onPress={() => {
                    setSelectedMode("VIDEO");
                    setLauncherItem(sc);
                  }}
                  activeOpacity={0.8}
                >
                  <FontAwesome5 name="play-circle" size={12} color={isDark ? "#86EFAC" : "#15803D"} />
                  <Text style={[styles.actText, { color: isDark ? "#86EFAC" : "#15803D" }]}>Démarrer</Text>
                </TouchableOpacity>
              ) : null}

              {etat === "EN_COURS" ? (
                <>
                  <TouchableOpacity
                    style={[styles.actBtn, { backgroundColor: "#4F46E5", flexGrow: 1 }]}
                    onPress={() => handleJoin(sc)}
                    activeOpacity={0.8}
                  >
                    <FontAwesome5 name="play-circle" size={12} color="#FFFFFF" />
                    <Text style={[styles.actText, { color: "#FFFFFF" }]}>Rejoindre</Text>
                  </TouchableOpacity>
                  {sc.isOwn ? (
                    <TouchableOpacity
                      style={[styles.actBtn, { backgroundColor: isDark ? "rgba(249,115,22,0.2)" : "#FFEDD5" }]}
                      onPress={() => handleEnd(sc)}
                      activeOpacity={0.8}
                    >
                      <FontAwesome5 name="pause-circle" size={12} color={isDark ? "#FDBA74" : "#C2410C"} />
                      <Text style={[styles.actText, { color: isDark ? "#FDBA74" : "#C2410C" }]}>Terminer</Text>
                    </TouchableOpacity>
                  ) : null}
                </>
              ) : null}

              {sc.isOwn && (etat === "PLANIFIE" || etat === "EN_COURS") ? (
                <TouchableOpacity
                  style={[styles.actBtn, { backgroundColor: isDark ? "rgba(239,68,68,0.16)" : "#FEF2F2" }]}
                  onPress={() => handleCancel(sc)}
                  activeOpacity={0.8}
                  accessibilityLabel="Annuler"
                >
                  <FontAwesome5 name="times-circle" size={12} color={isDark ? "#FCA5A5" : "#DC2626"} />
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                style={[styles.actBtn, { backgroundColor: isDark ? "#334155" : "#F1F5F9" }]}
                onPress={() => setDetailItem(sc)}
                activeOpacity={0.8}
              >
                <FontAwesome5 name="eye" size={12} color={isDark ? "#E2E8F0" : "#334155"} />
                <Text style={[styles.actText, { color: isDark ? "#E2E8F0" : "#334155" }]}>Voir</Text>
              </TouchableOpacity>

              {sc.isOwn ? (
                <TouchableOpacity
                  style={[styles.actBtn, { backgroundColor: isDark ? "rgba(99,102,241,0.22)" : "#E0E7FF" }]}
                  onPress={() => onEditScheduled(sc)}
                  activeOpacity={0.8}
                >
                  <FontAwesome5
                    name={isReprog ? "calendar-plus" : "pen"}
                    size={11}
                    color={isDark ? "#A5B4FC" : "#4338CA"}
                  />
                  <Text style={[styles.actText, { color: isDark ? "#A5B4FC" : "#4338CA" }]}>
                    {isReprog ? "Reprogrammer" : "Modifier"}
                  </Text>
                </TouchableOpacity>
              ) : null}

              {canDelete ? (
                <TouchableOpacity
                  style={[styles.actBtn, { backgroundColor: isDark ? "rgba(239,68,68,0.2)" : "#FEE2E2" }]}
                  onPress={() => handleDelete(sc)}
                  activeOpacity={0.8}
                  accessibilityLabel="Supprimer"
                >
                  <FontAwesome5 name="trash-alt" size={12} color={isDark ? "#FCA5A5" : "#B91C1C"} />
                </TouchableOpacity>
              ) : null}
            </>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={{ gap: spacing.md }}>
      {/* Status filter chips (matching ProgrammedExercisesOverview) */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {FILTERS.map((f) => {
          const on = filter === f;
          return (
            <TouchableOpacity key={f} style={[styles.chip, on && styles.chipOn]} onPress={() => setFilter(f)} activeOpacity={0.8}>
              <Text style={[styles.chipText, on && styles.chipTextOn]}>
                {t(`learning.prof.courses.filters.${f}` as any)}
              </Text>
              <View style={[styles.pill, on && styles.pillOn]}>
                <Text style={[styles.pillText, on && styles.chipTextOn]}>{counts[f]}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Search + Past toggle + CTA */}
      <View style={styles.toolbar}>
        <View style={styles.searchBox}>
          <FontAwesome5 name="search" size={12} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Rechercher un cours programmé, lieu..."
            placeholderTextColor={colors.textMuted}
            value={searchTerm}
            onChangeText={setSearchTerm}
          />
          {searchTerm.length > 0 ? (
            <TouchableOpacity
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={translate("a11y.clear")}
              onPress={() => setSearchTerm("")}
            >
              <FontAwesome5 name="times-circle" size={13} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.toolbarBottom}>
          <TouchableOpacity
            style={styles.pastToggle}
            onPress={() => setShowPast((v) => !v)}
            activeOpacity={0.8}
          >
            <View style={[styles.checkbox, showPast && styles.checkboxOn]}>
              {showPast ? <FontAwesome5 name="check" size={8} color="#FFFFFF" /> : null}
            </View>
            <Text style={styles.pastToggleText} numberOfLines={1}>
              Inclure les passés
            </Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={() => onSchedule()} activeOpacity={0.85}>
            <LinearGradient
              colors={gradients.brand}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.ctaBtn}
            >
              <FontAwesome5 name="plus" size={11} color="#FFFFFF" />
              <Text style={styles.ctaText}>Programmer</Text>
            </LinearGradient>
          </TouchableOpacity>
        </View>
      </View>

      {/* Grouped by class */}
      {classes.map((c) => {
        const cid = String(c.id);
        const ck = `c:${cid}`;
        const open = !collapsed[ck];
        const visible = filtered.filter((sc) => classIdsOf(sc).includes(cid));
        const liveCount = visible.filter((sc) => sc.etatCoursProgramme === "EN_COURS").length;

        if (filter !== "all" && visible.length === 0) return null;

        return (
          <View key={cid} style={{ gap: spacing.sm }}>
            <CollapsibleHeader
              title={className(c)}
              icon="graduation-cap"
              open={open}
              onToggle={() => toggle(ck)}
              subtitle={[
                `${visible.length} cours`,
                liveCount > 0 ? `${liveCount} en cours` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              right={<CountPill value={visible.length} />}
            />
            {open ? (
              visible.length === 0 ? (
                <View style={styles.emptyClass}>
                  <Text style={styles.emptyText}>{t("learning.prof.courses.noneInClass")}</Text>
                  <TouchableOpacity onPress={() => onSchedule(cid)}>
                    <Text style={styles.link}>{t("learning.prof.courses.schedule")}</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={{ gap: spacing.sm }}>{visible.map(renderCard)}</View>
              )
            ) : null}
          </View>
        );
      })}

      {/* Any sessions not matching a class in professorClasses */}
      {otherItems.length > 0 ? (
        <View style={{ gap: spacing.sm }}>
          <CollapsibleHeader
            title="Autres sessions"
            icon="calendar-alt"
            open={!collapsed["c:__other__"]}
            onToggle={() => toggle("c:__other__")}
            right={<CountPill value={otherItems.length} />}
          />
          {!collapsed["c:__other__"] ? (
            <View style={{ gap: spacing.sm }}>{otherItems.map(renderCard)}</View>
          ) : null}
        </View>
      ) : null}

      {/* Hint when everything is hidden by !showPast */}
      {filtered.length === 0 && items.length > 0 && !showPast ? (
        <View style={styles.emptyClass}>
          <Text style={styles.emptyText}>Aucun cours à venir ne correspond aux filtres.</Text>
          <TouchableOpacity onPress={() => setShowPast(true)}>
            <Text style={styles.link}>Inclure les cours passés</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Detail BottomSheet */}
      <BottomSheet
        visible={!!detailItem}
        onClose={() => setDetailItem(null)}
        title="Détails du cours programmé"
      >
        {detailItem ? (
          <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
            {[
              ["Cours", detailItem.cours?.titre || "Cours sans titre"],
              ["Statut", (STATUS_META[detailItem.etatCoursProgramme || "PLANIFIE"] || STATUS_META.PLANIFIE).label],
              ["Date prévue", fmtDateTime(detailItem.dateCoursPrevue)],
              ...(detailItem.dateDebutEffectif ? [["Début effectif", fmtDateTime(detailItem.dateDebutEffectif)]] : []),
              ...(detailItem.dateFinEffectif ? [["Fin effective", fmtDateTime(detailItem.dateFinEffectif)]] : []),
              ...(detailItem.lieu ? [["Lieu", detailItem.lieu]] : []),
              ...(!detailItem.isOwn && detailItem.professeurNom
                ? [["Professeur", detailItem.professeurNom]]
                : []),
              ...(detailItem.description ? [["Description", detailItem.description]] : []),
            ].map(([k, v]) => (
              <View key={k} style={styles.detailRow}>
                <Text style={styles.detailLabel}>{k}</Text>
                <Text style={styles.detailValue}>{v}</Text>
              </View>
            ))}
          </ScrollView>
        ) : null}
      </BottomSheet>

      {/* Live Session Launcher BottomSheet */}
      <BottomSheet
        visible={!!launcherItem}
        onClose={() => setLauncherItem(null)}
        title="Démarrer la session"
      >
        {launcherItem ? (
          <View style={{ gap: 10, paddingBottom: 12 }}>
            <Text style={styles.launcherTitle} numberOfLines={1}>
              {launcherItem.cours?.titre || "Cours"}
            </Text>
            <Text style={styles.emptyText}>Choisissez le mode de la session en direct :</Text>
            {SESSION_MODES.map((m) => {
              const active = selectedMode === m.key;
              return (
                <TouchableOpacity
                  key={m.key}
                  style={[styles.modeOption, active && styles.modeOptionActive]}
                  onPress={() => setSelectedMode(m.key)}
                  activeOpacity={0.85}
                >
                  <View style={[styles.modeIcon, { backgroundColor: active ? "#4F46E5" : "#94A3B8" }]}>
                    <FontAwesome5 name={m.icon as any} size={14} color="#FFFFFF" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modeLabel}>{m.label}</Text>
                    <Text style={styles.modeDesc}>{m.desc}</Text>
                  </View>
                  {active ? <FontAwesome5 name="check-circle" size={16} color="#4F46E5" solid /> : null}
                </TouchableOpacity>
              );
            })}
            <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
              <TouchableOpacity
                style={[styles.sheetBtn, { flex: 1, backgroundColor: isDark ? "#334155" : "#F1F5F9" }]}
                onPress={() => setLauncherItem(null)}
              >
                <Text style={[styles.actText, { color: colors.text }]}>Annuler</Text>
              </TouchableOpacity>
              <TouchableOpacity style={{ flex: 2 }} onPress={() => handleLaunch(selectedMode)} activeOpacity={0.85}>
                <LinearGradient
                  colors={gradients.brand}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.sheetBtn}
                >
                  <FontAwesome5 name="play-circle" size={13} color="#FFFFFF" />
                  <Text style={[styles.actText, { color: "#FFFFFF" }]}>Démarrer</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </BottomSheet>
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useThemeColors>, isDark: boolean) =>
  StyleSheet.create({
    filters: { gap: spacing.sm, paddingVertical: 2 },
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: 20,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
    chipText: { ...typography.caption, color: colors.textMuted, fontWeight: "600" },
    chipTextOn: { color: "#FFFFFF" },
    pill: {
      minWidth: 20,
      paddingHorizontal: 5,
      height: 18,
      borderRadius: 9,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.surfaceElevated,
    },
    pillOn: { backgroundColor: "rgba(255,255,255,0.25)" },
    pillText: { ...typography.tiny, color: colors.textMuted },

    toolbar: {
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.sm,
      gap: 8,
    },
    searchBox: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: colors.surfaceElevated,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 10,
      height: 38,
    },
    searchInput: { flex: 1, fontSize: 13, color: colors.text, paddingVertical: 0 },
    toolbarBottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
    pastToggle: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 10,
      height: 36,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceElevated,
    },
    checkbox: {
      width: 15,
      height: 15,
      borderRadius: 4,
      borderWidth: 1.5,
      borderColor: colors.textMuted,
      alignItems: "center",
      justifyContent: "center",
    },
    checkboxOn: { backgroundColor: "#4F46E5", borderColor: "#4F46E5" },
    pastToggleText: { ...typography.caption, color: colors.text, fontWeight: "500" },
    ctaBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 14,
      height: 36,
      borderRadius: radius.sm,
    },
    ctaText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },

    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.md,
      gap: spacing.sm,
    },
    cardTopMeta: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
    ownerBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
      maxWidth: "60%",
    },
    ownerText: { fontSize: 11, fontWeight: "700", flexShrink: 1 },
    statusBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
    },
    statusText: { fontSize: 11, fontWeight: "700" },
    cardTitle: { ...typography.bodyBold, color: colors.text },
    metaStack: { gap: 4 },
    metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    metaText: { ...typography.caption, color: colors.textMuted, flex: 1 },
    cardDesc: { ...typography.caption, color: colors.textMuted, marginTop: 2 },

    actionsRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
      paddingTop: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    actBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: radius.sm,
    },
    actText: { fontSize: 12, fontWeight: "600" },

    emptyClass: { alignItems: "center", gap: 6, paddingVertical: spacing.md },
    emptyText: { ...typography.caption, color: colors.textMuted, textAlign: "center" },
    link: { ...typography.captionBold, color: colors.primary },

    detailRow: {
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    detailLabel: { ...typography.tiny, color: colors.textMuted, textTransform: "uppercase", fontWeight: "700" },
    detailValue: { ...typography.body, color: colors.text, marginTop: 2 },

    launcherTitle: { ...typography.bodyBold, color: colors.text },
    modeOption: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      padding: 12,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceElevated,
    },
    modeOptionActive: { borderColor: "#4F46E5", backgroundColor: isDark ? "rgba(79,70,229,0.16)" : "#EEF2FF" },
    modeIcon: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
    modeLabel: { ...typography.bodyBold, color: colors.text, fontSize: 13 },
    modeDesc: { ...typography.caption, color: colors.textMuted, fontSize: 11 },
    sheetBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      height: 42,
      borderRadius: radius.sm,
    },
  });

export default ProgrammedCoursesOverview;
