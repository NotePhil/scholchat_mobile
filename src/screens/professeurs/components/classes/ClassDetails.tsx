import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { FontAwesome5 } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { classService } from "../../../../services/classService";
import {
  accederService,
  activityFeedService,
  classAdminService,
  coursProgrammerService,
  establishmentService,
  exerciseProgrammerService,
  parentService,
  professorService,
  publicationRightsService,
  studentService,
} from "../../../../services/api";
import { BottomSheet, Skeleton, EmptyState } from "../../../../components/ui";
import { useThemeColors, gradients, shadow } from "../../../../styles/theme";
import { useThemeStore } from "../../../../store/useThemeStore";
import { useAuthStore } from "../../../../store/useAuthStore";
import { useUiStore } from "../../../../store/useUiStore";
import OffreInfoPanel from "../../../../components/common/OffreInfoPanel";
import { CoursProgramme, ExerciseProgramme } from "../../../../types";
import { parentLinkService, programmeCoursId, programmeCoursTitre } from "../../../../services/api";
import ClassCoursesTab from "./ClassCoursesTab";
import ClassStatsTab from "./ClassStatsTab";
import ParentFollowSection from "./ParentFollowSection";
import { formatDate, formatDateTime } from "../../../../utils/dates";
import { computeEventStatus } from "../../../../utils/eventStatus";
import { TranslationKey, useT, translate } from "../../../../i18n";
import { getClassActionTexts } from "../../../../hooks/useClassActionConfirm";
import KeyboardInsetView from "../../../../components/common/KeyboardInsetView";
import ClassRejectSheet from "../../../../components/common/ClassRejectSheet";

// LinearGradient via expo-linear-gradient (safe fallback to View if unavailable)
let LinearGradient: any;
try {
  LinearGradient = require("expo-linear-gradient").LinearGradient;
} catch {
  LinearGradient = ({ children, style, colors: c }: any) => (
    <View style={[style, { backgroundColor: c?.[0] }]}>{children}</View>
  );
}

/**
 * Mobile port of scholchat_front's ManageClassDetailsView.jsx (the class
 * management page opened from "Gérer une classe" — the web's
 * ManageClassContent "manage-class" tab). Like the web view it loads
 * everything it needs from the class id itself (class details, members,
 * access requests, publication rights, courses, exercises, events), so every
 * caller (professor, admin, establishment) gets the same data and actions.
 *
 * Sections, per the web page at phone width (stats cards are `hidden sm:block`
 * on web, so they're omitted here):
 *   1. Hero header — Retour / admin Supprimer, class identity + état + role
 *      badge, action row (Actualiser, Modérateur, Droits, Historique, admin
 *      Approuver/Rejeter, creator self Approuver/Rejeter). "Modérateur" and
 *      "Droits" are for every class manager: creator / moderator, the
 *      gestionnaire of the class's établissement and the admin.
 *   2. "Actions rapides" card (non-admin)
 *   3. Scrollable tab bar: Aperçu, Professeurs, Élèves, Parents, Utilisateurs,
 *      Demandes, Cours + Exercices (non-admin), Événements
 *   4. Modals: profile, moderator assignment, publication rights, activation
 *      history, access-request rejection, class rejection, confirmations
 */

/** Minimal shape every caller already passes (UIClass is structurally compatible). */
export interface ClassDetailsTarget {
  id: string;
  name?: string;
  level?: string;
}

interface ClassDetailsProps {
  selectedClass: ClassDetailsTarget;
  onBack: () => void;
  activeDetailTab: string;
  setActiveDetailTab: (tab: string) => void;
  /** Called after any mutation so the caller can refresh its own list/snapshot. */
  onRefresh?: () => void | Promise<void>;
  /** Admin's "Gérer une Classe" — hides Cours/Exercices tabs and quick actions, shows delete/approve/reject (web: userRole ADMIN). */
  isAdmin?: boolean;
  /** Optional overrides for web's onNavigateTo* callbacks. Default (professor/tutor): switch dashboard tab. */
  onNavigateToCoursManagement?: (classId: string) => void;
  onNavigateToCourseCreation?: (classId: string) => void;
  onNavigateToExerciseManagement?: (classId: string) => void;
  onNavigateToEvents?: (classId: string) => void;
}

type AnyUser = { id: string; [key: string]: any };
type UserCategory = "professeurs" | "eleves" | "parents" | "utilisateurs";
type ListType = UserCategory | "access-requests";
type TabKey = "overview" | ListType | "parent-follow" | "courses" | "exercises" | "statistics" | "events";

interface UsersState {
  professeurs: AnyUser[];
  eleves: AnyUser[];
  parents: AnyUser[];
  utilisateurs: AnyUser[];
  accessRequests: AnyUser[];
}

type SectionKey = "members" | "requests" | "courses" | "exercises" | "events";
type SectionStatus = "loading" | "ready" | "error";
const SECTION_KEYS: SectionKey[] = ["members", "requests", "courses", "exercises", "events"];
const INITIAL_SECTIONS: Record<SectionKey, SectionStatus> = {
  members: "loading",
  requests: "loading",
  courses: "loading",
  exercises: "loading",
  events: "loading",
};

const EMPTY_USERS: UsersState = { professeurs: [], eleves: [], parents: [], utilisateurs: [], accessRequests: [] };
const PAGE_SIZE = 10;
const HERO_GRADIENT = gradients.navy;

const TYPE_FIX: Record<UserCategory, string> = {
  professeurs: "PROFESSEUR",
  eleves: "ELEVE",
  parents: "PARENT",
  utilisateurs: "UTILISATEUR",
};

/** Same categorization as web's loadUsersWithAccess(). */
const categoryOf = (u: AnyUser): UserCategory => {
  const t = String(u.typeUtilisateur || u.type || u.role || "").toUpperCase();
  if (t === "PROFESSEUR" || t === "PROFESSOR") return "professeurs";
  if (t === "ELEVE" || t === "ÉLÈVE" || t === "STUDENT") return "eleves";
  if (t === "PARENT") return "parents";
  return "utilisateurs";
};

const fullName = (u?: AnyUser | null) => `${u?.prenom || ""} ${u?.nom || ""}`.trim();
/** Child named by a parent's access request (DemandeAccesDto eleveAssociePrenom / eleveAssocieNom), or "". */
const requestChildName = (u?: AnyUser | null) =>
  `${u?.eleveAssociePrenom || ""} ${u?.eleveAssocieNom || ""}`.trim();
const initials = (u?: AnyUser | null) =>
  (((u?.prenom || "").charAt(0) + (u?.nom || "").charAt(0)).toUpperCase() || "?");
const fmtDate = (d?: string | null) => (d ? formatDate(d) : "N/A");
const fmtDateTime = (d?: string | null) => (d ? formatDateTime(d) : "—");
const userDate = (u: AnyUser) => fmtDate(u.creationDate || u.dateCreation || u.dateInscription || u.dateAjout);
const isActiveEtat = (e?: string) => e === "ACTIVE" || e === "ACTIF";
/** Account state known AND inactive — an unknown state (field not returned) is never shown as "Inactif". */
const isInactiveEtat = (e?: string) => !!e && !isActiveEtat(e);

// ─── Tones (light/dark) ──────────────────────────────────────────────────────

const TONES = {
  green: { bg: "#F0FDF4", fg: "#16A34A", bd: "#BBF7D0", bgD: "rgba(34,197,94,0.15)", fgD: "#4ADE80", bdD: "rgba(34,197,94,0.35)" },
  red: { bg: "#FEF2F2", fg: "#DC2626", bd: "#FECACA", bgD: "rgba(239,68,68,0.15)", fgD: "#F87171", bdD: "rgba(239,68,68,0.35)" },
  orange: { bg: "#FFFBEB", fg: "#D97706", bd: "#FDE68A", bgD: "rgba(245,158,11,0.15)", fgD: "#FBBF24", bdD: "rgba(245,158,11,0.35)" },
  blue: { bg: "#EFF6FF", fg: "#2563EB", bd: "#BFDBFE", bgD: "rgba(59,130,246,0.15)", fgD: "#60A5FA", bdD: "rgba(59,130,246,0.35)" },
  purple: { bg: "#F5F3FF", fg: "#7C3AED", bd: "#DDD6FE", bgD: "rgba(139,92,246,0.15)", fgD: "#A78BFA", bdD: "rgba(139,92,246,0.35)" },
  cyan: { bg: "#ECFEFF", fg: "#0891B2", bd: "#A5F3FC", bgD: "rgba(6,182,212,0.15)", fgD: "#22D3EE", bdD: "rgba(6,182,212,0.35)" },
  indigo: { bg: "#EEF2FF", fg: "#4F46E5", bd: "#C7D2FE", bgD: "rgba(99,102,241,0.18)", fgD: "#A5B4FC", bdD: "rgba(99,102,241,0.4)" },
  gold: { bg: "#FFFBEB", fg: "#B45309", bd: "#FCD34D", bgD: "rgba(234,179,8,0.15)", fgD: "#FACC15", bdD: "rgba(234,179,8,0.35)" },
  gray: { bg: "#F8FAFC", fg: "#64748B", bd: "#E2E8F0", bgD: "rgba(148,163,184,0.12)", fgD: "#CBD5E1", bdD: "rgba(148,163,184,0.3)" },
} as const;
type Tone = keyof typeof TONES;

const CLASS_STATUS: Record<string, { tone: Tone; text: string }> = {
  ACTIF: { tone: "green", text: "Actif" },
  ACTIVE: { tone: "green", text: "Actif" },
  INACTIF: { tone: "red", text: "Inactif" },
  INACTIVE: { tone: "red", text: "Inactif" },
  EN_ATTENTE_APPROBATION: { tone: "orange", text: "En attente" },
  PENDING: { tone: "orange", text: "En attente" },
};

const PUBLICATION_RIGHTS: Record<string, { tone: Tone; text: string }> = {
  TOUS: { tone: "green", text: "Tous peuvent publier" },
  MODERATEUR_SEULEMENT: { tone: "blue", text: "Modérateur seulement" },
  PARENTS_ET_MODERATEUR: { tone: "orange", text: "Parents et modérateur" },
  PROFESSEURS_SEULEMENT: { tone: "blue", text: "Professeurs seulement" },
};

const COURSE_STATUS: Record<string, { tone: Tone; text: string }> = {
  EN_COURS: { tone: "green", text: "En cours" },
  PLANIFIE: { tone: "blue", text: "Planifié" },
  ANNULE: { tone: "red", text: "Annulé" },
  TERMINE: { tone: "gray", text: "Terminé" },
};

const EXERCISE_TONE: Record<string, Tone> = {
  ACTIF: "green",
  PUBLIE: "green",
  BROUILLON: "orange",
  EN_ATTENTE_CORRECTION: "blue",
  CORRIGE: "cyan",
  ANNULE: "red",
};

/** Event status computed from the dates (computeEventStatus), shown in French. */
const EVENT_LABEL: Record<string, string> = {
  EN_COURS: "En cours",
  PLANIFIE: "Planifié",
  A_VENIR: "À venir",
  PASSE: "Terminé",
  ANNULE: "Annulé",
};

const EVENT_TONE: Record<string, Tone> = {
  EN_COURS: "green",
  PLANIFIE: "blue",
  A_VENIR: "blue",
  PASSE: "gray",
  ANNULE: "red",
};

const REQUEST_TYPE: Record<string, { tone: Tone; text: string }> = {
  PROFESSEUR: { tone: "blue", text: "Professeur" },
  ELEVE: { tone: "green", text: "Élève" },
  PARENT: { tone: "orange", text: "Parent" },
  UTILISATEUR: { tone: "purple", text: "Utilisateur" },
};

const LIST_TITLES: Record<ListType, string> = {
  professeurs: "Professeurs ayant accès à la classe",
  eleves: "Élèves ayant accès à la classe",
  parents: "Parents ayant accès à la classe",
  utilisateurs: "Utilisateurs ayant accès à la classe",
  "access-requests": "Demandes d'accès en attente d'approbation",
};

const LIST_EMPTY: Record<ListType, string> = {
  professeurs: "Aucun professeur n'a accès à cette classe",
  eleves: "Aucun élève n'a accès à cette classe",
  parents: "Aucun parent n'a accès à cette classe",
  utilisateurs: "Aucun utilisateur n'a accès à cette classe",
  "access-requests": "Aucune demande d'accès en attente",
};

const LIST_LOADING = {
  professeurs: "classDetails.loading.professeurs",
  eleves: "classDetails.loading.eleves",
  parents: "classDetails.loading.parents",
  utilisateurs: "classDetails.loading.utilisateurs",
  "access-requests": "classDetails.loading.requests",
} as const satisfies Record<ListType, TranslationKey>;

const normalizeTab = (tab: string, adminMode: boolean): TabKey => {
  const known: TabKey[] = ["overview", "professeurs", "eleves", "parents", "utilisateurs", "access-requests", "parent-follow", "courses", "exercises", "statistics", "events"];
  if (!known.includes(tab as TabKey)) return "overview"; // "info"/"history" (legacy keys) → Aperçu
  if (adminMode && (tab === "courses" || tab === "exercises" || tab === "statistics")) return "overview";
  return tab as TabKey;
};

// ─── Styles hook ─────────────────────────────────────────────────────────────

const useCDStyles = () => {
  const colors = useThemeColors();
  const isDark = useThemeStore((s) => s.mode === "dark");
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const tone = useCallback(
    (key: Tone) => {
      const t = TONES[key];
      return isDark ? { bg: t.bgD, fg: t.fgD, bd: t.bdD } : { bg: t.bg, fg: t.fg, bd: t.bd };
    },
    [isDark]
  );
  return { styles, colors, isDark, tone };
};

// ─── Small building blocks ───────────────────────────────────────────────────

const Tag = ({ tone: toneKey, label, icon }: { tone: Tone; label: string; icon?: string }) => {
  const { styles, tone } = useCDStyles();
  const t = tone(toneKey);
  return (
    <View style={[styles.tag, { backgroundColor: t.bg, borderColor: t.bd }]}>
      {icon ? <FontAwesome5 name={icon as any} size={9} color={t.fg} solid /> : null}
      <Text style={[styles.tagText, { color: t.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
};

const SectionCard = ({
  icon,
  title,
  right,
  subtitle,
  children,
}: {
  icon: string;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) => {
  const { styles } = useCDStyles();
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.cardHeaderTitleRow}>
            <FontAwesome5 name={icon as any} size={12} color="#4F46E5" solid />
            <Text style={styles.cardHeaderTitle} numberOfLines={2}>
              {title}
            </Text>
          </View>
          {subtitle ? <Text style={styles.cardHeaderSub}>{subtitle}</Text> : null}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
};

const InfoRow = ({ label, children }: { label: string; children: React.ReactNode }) => {
  const { styles } = useCDStyles();
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <View style={styles.infoValueWrap}>
        {typeof children === "string" || typeof children === "number" ? (
          <Text style={styles.infoValue}>{children}</Text>
        ) : (
          children
        )}
      </View>
    </View>
  );
};

const Pager = ({ page, total, onChange, noun }: { page: number; total: number; onChange: (p: number) => void; noun: string }) => {
  const { styles, colors } = useCDStyles();
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (total <= PAGE_SIZE) return null;
  const start = (page - 1) * PAGE_SIZE + 1;
  const end = Math.min(total, page * PAGE_SIZE);
  const items = Array.from({ length: totalPages }, (_, i) => i + 1)
    .filter((p) => p === 1 || p === totalPages || Math.abs(p - page) <= 1)
    .reduce<(number | "…")[]>((acc, p, i, arr) => {
      if (i > 0 && p - (arr[i - 1] as number) > 1) acc.push("…");
      acc.push(p);
      return acc;
    }, []);
  return (
    <View style={styles.pager}>
      <Text style={styles.pageInfo}>
        {start}-{end} sur {total} {noun}
      </Text>
      <View style={styles.pageBtns}>
        <TouchableOpacity hitSlop={10} accessibilityRole="button" accessibilityLabel={translate('common.previous')} style={[styles.pageBtn, page === 1 && styles.disabled]} disabled={page === 1} onPress={() => onChange(page - 1)}>
          <FontAwesome5 name="chevron-left" size={10} color={colors.textMuted} />
        </TouchableOpacity>
        {items.map((it, idx) =>
          it === "…" ? (
            <Text key={`e-${idx}`} style={styles.pageEllipsis}>
              …
            </Text>
          ) : it === page ? (
            <LinearGradient key={it} colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.pageNum}>
              <Text style={[styles.pageNumText, { color: "#FFFFFF" }]}>{it}</Text>
            </LinearGradient>
          ) : (
            <TouchableOpacity key={it} style={[styles.pageNum, styles.pageNumIdle]} onPress={() => onChange(it)}>
              <Text style={styles.pageNumText}>{it}</Text>
            </TouchableOpacity>
          )
        )}
        <TouchableOpacity hitSlop={10} accessibilityRole="button" accessibilityLabel={translate('common.next')}
          style={[styles.pageBtn, page === totalPages && styles.disabled]}
          disabled={page === totalPages}
          onPress={() => onChange(page + 1)}
        >
          <FontAwesome5 name="chevron-right" size={10} color={colors.textMuted} />
        </TouchableOpacity>
      </View>
    </View>
  );
};

/** Compact select pill opening a bottom sheet (web's column filters). */
const SelectPill = ({
  icon,
  value,
  options,
  onChange,
  title,
}: {
  icon: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  title: string;
}) => {
  const { styles, colors } = useCDStyles();
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value) ?? options[0];
  return (
    <>
      <TouchableOpacity style={styles.selectPill} onPress={() => setOpen(true)} activeOpacity={0.8}>
        <FontAwesome5 name={icon as any} size={10} color={colors.textLight} />
        <Text style={styles.selectPillText} numberOfLines={1}>
          {selected?.label}
        </Text>
        <FontAwesome5 name="chevron-down" size={9} color={colors.textLight} />
      </TouchableOpacity>
      <BottomSheet visible={open} onClose={() => setOpen(false)} title={title}>
        {options.map((opt) => (
          <TouchableOpacity
            key={opt.value}
            style={styles.sheetOption}
            onPress={() => {
              onChange(opt.value);
              setOpen(false);
            }}
          >
            <Text style={[styles.sheetOptionText, opt.value === value && styles.sheetOptionTextActive]}>{opt.label}</Text>
            {opt.value === value ? <FontAwesome5 name="check" size={13} color="#4F46E5" /> : null}
          </TouchableOpacity>
        ))}
      </BottomSheet>
    </>
  );
};

const HeroButton = ({
  icon,
  label,
  onPress,
  disabled,
  loading,
  variant = "ghost",
}: {
  icon: string;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: "ghost" | "success" | "danger" | "dangerSoft";
}) => {
  const { styles } = useCDStyles();
  const vStyle =
    variant === "success"
      ? styles.heroBtnSuccess
      : variant === "danger"
        ? styles.heroBtnDanger
        : variant === "dangerSoft"
          ? styles.heroBtnDangerSoft
          : styles.heroBtnGhost;
  const fg = variant === "dangerSoft" ? "#FCA5A5" : "#FFFFFF";
  return (
    <TouchableOpacity
      style={[styles.heroBtn, vStyle, (disabled || loading) && { opacity: 0.45 }]}
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.8}
    >
      {loading ? <ActivityIndicator size="small" color={fg} /> : <FontAwesome5 name={icon as any} size={11} color={fg} />}
      <Text style={[styles.heroBtnText, { color: fg }]}>{label}</Text>
    </TouchableOpacity>
  );
};

const PrimaryBtn = ({
  label,
  icon,
  onPress,
  loading,
  disabled,
  gradient = ["#4F46E5", "#7C3AED"],
}: {
  label: string;
  icon?: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  gradient?: string[];
}) => {
  const { styles } = useCDStyles();
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled || loading} activeOpacity={0.85} style={(disabled || loading) && { opacity: 0.5 }}>
      <LinearGradient colors={gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
        {loading ? <ActivityIndicator size="small" color="#FFFFFF" /> : icon ? <FontAwesome5 name={icon as any} size={12} color="#FFFFFF" /> : null}
        <Text style={styles.primaryText}>{label}</Text>
      </LinearGradient>
    </TouchableOpacity>
  );
};

/** Centered dialog shell (MatieresBody-style). */
const Dialog = ({
  visible,
  onClose,
  title,
  subtitle,
  icon,
  iconTone = "red",
  children,
  footer,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: string;
  iconTone?: Tone;
  children: React.ReactNode;
  footer: React.ReactNode;
}) => {
  const { styles, colors, tone } = useCDStyles();
  const t = tone(iconTone);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {/* RN Modal = separate window: pad by the keyboard height on Android (edge-to-edge). */}
      <KeyboardInsetView>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.dialog}>
          <View style={styles.dialogHeader}>
            {icon ? (
              <View style={[styles.dialogIcon, { backgroundColor: t.bg }]}>
                <FontAwesome5 name={icon as any} size={14} color={t.fg} />
              </View>
            ) : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.dialogTitle}>{title}</Text>
              {subtitle ? (
                <Text style={styles.dialogSub} numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={translate('a11y.close')} onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <FontAwesome5 name="times" size={15} color={colors.textLight} />
            </TouchableOpacity>
          </View>
          <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={styles.dialogBody} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          <View style={styles.dialogFooter}>{footer}</View>
        </View>
      </KeyboardAvoidingView>
      </KeyboardInsetView>
    </Modal>
  );
};

/**
 * Loading / error placeholder of one tab section: a centered spinner with a short label while the
 * request is pending, or the error message with a "Réessayer" button after a failure.
 */
const SectionStatusView = ({
  status,
  loadingLabel,
  errorLabel,
  onRetry,
}: {
  status: "loading" | "error";
  loadingLabel: string;
  errorLabel: string;
  onRetry: () => void;
}) => {
  const { styles, colors } = useCDStyles();
  const { t } = useT();
  if (status === "loading") {
    return (
      <View style={styles.sectionState} accessibilityRole="progressbar" accessibilityLabel={loadingLabel}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.sectionStateText}>{loadingLabel}</Text>
      </View>
    );
  }
  return (
    <View style={styles.sectionState}>
      <FontAwesome5 name="exclamation-triangle" size={24} color={colors.danger} />
      <Text style={styles.sectionStateText}>{errorLabel}</Text>
      <TouchableOpacity style={styles.retryBtn} onPress={onRetry} activeOpacity={0.85}>
        <FontAwesome5 name="redo" size={11} color="#FFFFFF" />
        <Text style={styles.retryText}>{t("classDetails.retry")}</Text>
      </TouchableOpacity>
    </View>
  );
};

/** Header placeholder shown until the class details arrive (same shape as the hero). */
const HeroSkeleton = ({ onBack, label }: { onBack: () => void; label: string }) => {
  const { styles } = useCDStyles();
  const { t } = useT();
  return (
    <LinearGradient colors={HERO_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
      <View style={styles.heroBubble} pointerEvents="none" />
      <View style={styles.heroTopRow}>
        <TouchableOpacity style={styles.heroBack} onPress={onBack} activeOpacity={0.8}>
          <FontAwesome5 name="arrow-left" size={12} color="#FFFFFF" />
          <Text style={styles.heroBackText}>{t("common.back")}</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.heroIdentity}>
        <View style={styles.heroIcon}>
          <FontAwesome5 name="graduation-cap" size={18} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
          <Skeleton width="70%" height={18} style={styles.heroSkel} />
          <View style={{ flexDirection: "row", gap: 6 }}>
            <Skeleton width={60} height={16} borderRadius={8} style={styles.heroSkel} />
            <Skeleton width={80} height={16} borderRadius={8} style={styles.heroSkel} />
          </View>
          <Skeleton width="50%" height={12} style={styles.heroSkel} />
        </View>
      </View>
      <View style={styles.heroLoadingRow}>
        <ActivityIndicator size="small" color="#FFFFFF" />
        <Text style={styles.heroMetaText}>{label}</Text>
      </View>
    </LinearGradient>
  );
};

// ─── Main component ──────────────────────────────────────────────────────────

const ClassDetails = ({
  selectedClass,
  onBack,
  activeDetailTab,
  setActiveDetailTab,
  onRefresh,
  isAdmin: isAdminProp,
  onNavigateToCoursManagement,
  onNavigateToCourseCreation,
  onNavigateToExerciseManagement,
  onNavigateToEvents,
}: ClassDetailsProps) => {
  const { styles, colors, isDark, tone } = useCDStyles();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  const role = useAuthStore((s) => s.role);
  const currentUserId = useAuthStore((s) => s.user?.userId) || "";
  const requestTab = useUiStore((s) => s.requestTab);
  const classId = selectedClass.id;

  const isAdmin = !!isAdminProp || role === "admin";

  // Permissions on THIS class, mirroring the backend AccessControlService:
  // - canManage  = isClassManager (admin, moderator, creator, gestionnaire of the class's
  //   établissement, co-moderator, or publication right with peutModerer=true)
  // - canPublish = manager or holder of a publication right (peutPublier)
  // Access requests, member management and the offer/contract panel are for managers only.
  const [perms, setPerms] = useState<{ canManage: boolean; canPublish: boolean }>({ canManage: false, canPublish: false });
  // Offer's "Élèves max" restriction (null: unknown / not visible)
  const [capacity, setCapacity] = useState<{ elevesMax: number | null; nombreEleves: number; complete: boolean } | null>(null);
  const loadCapacity = useCallback(() => {
    classService.getCapacity(classId).then(setCapacity).catch(() => setCapacity(null));
  }, [classId]);
  const canManageRef = useRef(false);
  const rawTab = normalizeTab(activeDetailTab, isAdmin);
  const activeTab: TabKey = (rawTab === "access-requests" || rawTab === "parent-follow") && !perms.canManage ? "overview" : rawTab;

  // ── Data ──
  const [classDetails, setClassDetails] = useState<AnyUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [users, setUsers] = useState<UsersState>(EMPTY_USERS);
  const [usersWithRights, setUsersWithRights] = useState<AnyUser[]>([]);
  const [courses, setCourses] = useState<AnyUser[]>([]);
  const [exercises, setExercises] = useState<AnyUser[]>([]);
  const [events, setEvents] = useState<AnyUser[]>([]);
  const poolsRef = useRef<{ profs: AnyUser[]; students: AnyUser[]; parents: AnyUser[] }>({ profs: [], students: [], parents: [] });
  // Per-section request status (see loadMembers / loadCourses / …)
  const [sections, setSections] = useState<Record<SectionKey, SectionStatus>>(INITIAL_SECTIONS);
  const sectionsRef = useRef<Record<SectionKey, SectionStatus>>(INITIAL_SECTIONS);
  const markSections = (keys: SectionKey[], status: SectionStatus) => {
    const next = { ...sectionsRef.current };
    keys.forEach((k) => {
      next[k] = status;
    });
    sectionsRef.current = next;
    setSections(next);
  };
  /** Incremented on every loadAll: responses of an older load are ignored. */
  const loadSeqRef = useRef(0);
  /** Bumped on pull-to-refresh: the Cours / Statistiques tabs reload their own data. */
  const [tabsRefreshKey, setTabsRefreshKey] = useState(0);

  // ── Feedback ──
  const [success, setSuccess] = useState("");
  const [error, setError] = useState("");
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  // ── Lists ──
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");

  // ── Modals ──
  const [profileUser, setProfileUser] = useState<AnyUser | null>(null);
  const [confirm, setConfirm] = useState<{
    title: string;
    message: string;
    okLabel: string;
    danger?: boolean;
    /** Emphasised red line under the message (e.g. irreversible warning). */
    warning?: string;
    /**
     * Action run on "OK". When `keepOpenOnError` is set, a throw keeps the dialog open with the
     * error shown inside it; a returned string is the success message, shown once the dialog has
     * closed (so it is never hidden behind it).
     */
    onOk: () => Promise<string | void> | string | void;
    keepOpenOnError?: boolean;
    /** Run in background after a successful action, once the dialog is closed (e.g. list reload). */
    after?: () => Promise<unknown> | void;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState("");
  const confirmBusyRef = useRef(false);
  const { t: tr } = useT();

  const [rejectReqUser, setRejectReqUser] = useState<AnyUser | null>(null);
  const [rejectReqReason, setRejectReqReason] = useState("");
  const [rejectReqError, setRejectReqError] = useState("");

  const [classRejectMode, setClassRejectMode] = useState<"admin" | "self" | null>(null);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<Record<string, any>[]>([]);

  const [moderatorOpen, setModeratorOpen] = useState(false);
  const [modQuery, setModQuery] = useState("");
  const [modResults, setModResults] = useState<AnyUser[]>([]);
  const [modSearched, setModSearched] = useState(false);
  const [modSearching, setModSearching] = useState(false);
  const [selectedModerator, setSelectedModerator] = useState<AnyUser | null>(null);
  const [modError, setModError] = useState("");

  const [rightsOpen, setRightsOpen] = useState(false);
  const [rightsQuery, setRightsQuery] = useState("");
  const [rightsResults, setRightsResults] = useState<AnyUser[]>([]);
  const [rightsSearched, setRightsSearched] = useState(false);
  const [rightsSearching, setRightsSearching] = useState(false);
  const [rightsUser, setRightsUser] = useState<AnyUser | null>(null);
  const [rightsFlags, setRightsFlags] = useState({ peutPublier: true, peutModerer: false });
  const [rightsError, setRightsError] = useState("");
  /** Sheet opened from a member's "Droits" button: that member only, no search. */
  const [rightsPreset, setRightsPreset] = useState(false);

  // Classe Majeure — add student by email (Élèves tab)
  const [majeurQuery, setMajeurQuery] = useState("");
  const [majeurResults, setMajeurResults] = useState<AnyUser[]>([]);
  const [majeurSearching, setMajeurSearching] = useState(false);

  // Auto-clear banners (web's antd message toasts)
  useEffect(() => {
    if (!success) return;
    const t = setTimeout(() => setSuccess(""), 5000);
    return () => clearTimeout(t);
  }, [success]);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(""), 5000);
    return () => clearTimeout(t);
  }, [error]);

  const showSuccess = (msg: string) => {
    setError("");
    setSuccess(msg);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };
  const showError = (msg: string) => {
    setSuccess("");
    setError(msg);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };
  const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

  // ── Loaders (same sequence as web's loadClassDetails) ──

  const buildAccessRequests = (requests: AnyUser[]): AnyUser[] => {
    const { profs, students, parents } = poolsRef.current;
    return (requests || [])
      .filter((r) => r.etat === "EN_ATTENTE")
      .map((request) => {
        let full: AnyUser | undefined = profs.find((p) => p.id === request.utilisateurId);
        let userType: string | null = full ? "PROFESSEUR" : null;
        if (!full) {
          full = students.find((s) => s.id === request.utilisateurId);
          if (full) userType = "ELEVE";
        }
        if (!full) {
          full = parents.find((p) => p.id === request.utilisateurId);
          if (full) userType = "PARENT";
        }
        // Profile of the REQUEST (the requester's active profile, sent by the server), not the global
        // type of the account: a gestionnaire + élève + professeur account asking as a student is "Élève".
        const requestType =
          (request.typeUtilisateur ? String(request.typeUtilisateur).toUpperCase() : null) ||
          (request.estParent ? "PARENT" : null);
        if (requestType && requestType !== userType) {
          const pool = requestType === "PROFESSEUR" ? profs : requestType === "ELEVE" ? students : requestType === "PARENT" ? parents : [];
          const match = pool.find((x) => x.id === request.utilisateurId);
          if (match) full = match;
          userType = requestType;
        }
        return {
          ...request,
          id: request.id,
          utilisateurId: request.utilisateurId,
          nom: full?.nom || request.utilisateurNom || "Non disponible",
          prenom: full?.prenom || request.utilisateurPrenom || "Non disponible",
          email: full?.email || request.utilisateurEmail || "Non disponible",
          telephone: full?.telephone || request.utilisateurTelephone || "Non disponible",
          // requestType when the server sent it, else the account type found in the profile pools.
          typeUtilisateur: userType || "INCONNU",
          dateDemande: request.dateDemande,
          etat: request.etat,
          motifRejet: request.motifRejet,
          dateTraitement: request.dateTraitement,
          ...(userType === "PROFESSEUR" && full ? { nomEtablissement: full.nomEtablissement, matriculeProfesseur: full.matriculeProfesseur } : {}),
          ...(userType === "ELEVE" && full ? { niveau: full.niveau } : {}),
          ...(userType === "PARENT" && full ? { adresse: full.adresse } : {}),
        };
      });
  };

  const loadAccessRequests = useCallback(async () => {
    if (!canManageRef.current) return; // server answers 403 to non-managers
    // The member load fetches the requests too (with the profile pools): don't race it.
    if (sectionsRef.current.members === "loading") return;
    const seq = loadSeqRef.current;
    if (sectionsRef.current.requests !== "ready") markSections(["requests"], "loading");
    try {
      const reqs = (await accederService.getRequestsForClass(classId)) as AnyUser[];
      if (seq !== loadSeqRef.current) return;
      const built = buildAccessRequests(reqs);
      setUsers((prev) => ({ ...prev, accessRequests: built }));
      markSections(["requests"], "ready");
    } catch {
      if (seq !== loadSeqRef.current) return;
      if (sectionsRef.current.requests === "ready") showError("Erreur lors du chargement des demandes d'accès");
      else markSections(["requests"], "error");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId]);

  const resolveClassPermissions = async (details: AnyUser): Promise<{ canManage: boolean; canPublish: boolean }> => {
    if (isAdmin) return { canManage: true, canPublish: true };
    if (!currentUserId || role === "student" || role === "parent") return { canManage: false, canPublish: false };
    const me = currentUserId;
    const etab = details.etablissement;
    if (
      details.moderatorId === me ||
      details.moderator?.id === me ||
      details.creatorId === me ||
      details.createurId === me ||
      (etab && (etab.gestionnaireId === me || etab.gestionnaire?.id === me))
    ) {
      return { canManage: true, canPublish: true };
    }
    // Gestionnaire of the class's établissement. The class DTO does not always carry the
    // établissement's gestionnaire, so the gestionnaire's own établissements are checked too —
    // without it he only saw "Détails" (no rights, no "Droits" / "Retirer l'accès").
    if ((role === "gestionnaire" || role === "establishment") && etab?.id) {
      const mine = await establishmentService.getByGestionnaire(me).catch(() => []);
      if ((mine || []).some((e) => String(e.id) === String(etab.id))) return { canManage: true, canPublish: true };
    }
    const [mods, rights] = await Promise.all([
      classService.getClassModerators(classId).catch(() => [] as AnyUser[]),
      publicationRightsService.getClassesWithRightsDetail(me).catch(() => []),
    ]);
    const myRight = rights.find((d) => d.classe?.id === classId);
    const canManage = (mods || []).some((m: AnyUser) => m?.id === me) || myRight?.peutModerer === true;
    return { canManage, canPublish: canManage || !!myRight?.peutPublier };
  };

  /**
   * Each tab's data is tracked separately (members / access requests / courses / exercises / events)
   * so a tab shows its own loader while its request is pending, its error + retry on failure, and
   * the empty state only after a successful load with no data. A pull-to-refresh keeps the current
   * data on screen (RefreshControl spinner) instead of flashing the loaders.
   */
  const loadMembers = async (canManage: boolean, mode: "initial" | "refresh", seq: number) => {
    if (mode === "initial" || sectionsRef.current.members === "error") markSections(["members"], "loading");
    if (canManage && (mode === "initial" || sectionsRef.current.requests === "error")) markSections(["requests"], "loading");
    // Profile pools used to enrich members & requests (web: scholchatService.getAll*)
    const [profs, students, parents] = await Promise.all([
      professorService.getAll().catch(() => []),
      studentService.getAll().catch(() => []),
      parentService.getAllSummary().catch(() => []),
    ]);
    if (seq !== loadSeqRef.current) return;
    if (!canManage) markSections(["requests"], "ready"); // tab hidden: nothing to load
    poolsRef.current = {
      profs: (profs || []) as AnyUser[],
      students: (students || []) as AnyUser[],
      parents: (parents || []) as AnyUser[],
    };

    // Users with access + access requests + publication rights, in parallel
    const [accessRes, requestsRes, rightsRes] = await Promise.allSettled([
      accederService.getUsersWithAccess(classId),
      canManage ? accederService.getRequestsForClass(classId) : Promise.resolve([]),
      publicationRightsService.getUsersForClass(classId),
    ]);
    if (seq !== loadSeqRef.current) return;

    let accessRequests: AnyUser[] = [];
    if (canManage) {
      if (requestsRes.status === "fulfilled") {
        accessRequests = buildAccessRequests(((requestsRes.value || []) as AnyUser[]));
        markSections(["requests"], "ready");
      } else {
        markSections(["requests"], "error");
      }
    }

    if (accessRes.status === "rejected") {
      markSections(["members"], "error");
      setUsers((prev) => ({ ...prev, accessRequests: canManage && requestsRes.status === "fulfilled" ? accessRequests : prev.accessRequests }));
      return;
    }
    const access = ((accessRes.value || []) as AnyUser[]);
    const cat: Record<UserCategory, AnyUser[]> = { professeurs: [], eleves: [], parents: [], utilisateurs: [] };
    access.forEach((u) => {
      const c = categoryOf(u);
      cat[c].push({ ...u, typeUtilisateur: TYPE_FIX[c] });
    });
    const enrich = (list: AnyUser[], pool: AnyUser[]) => list.map((u) => ({ ...(pool.find((p) => p.id === u.id) || {}), ...u }));
    cat.professeurs = enrich(cat.professeurs, poolsRef.current.profs);
    cat.eleves = enrich(cat.eleves, poolsRef.current.students);
    cat.parents = enrich(cat.parents, poolsRef.current.parents);

    // Publication rights — merged into the member lists like web's loadModeratorsAndRights()
    const rights: AnyUser[] = rightsRes.status === "fulfilled" ? (((rightsRes.value || []) as AnyUser[])) : [];
    const existing = new Set([...cat.professeurs, ...cat.eleves, ...cat.parents, ...cat.utilisateurs].map((u) => u.id));
    rights.forEach((u) => {
      if (existing.has(u.id)) return;
      const t = String(u.typeUtilisateur || u.type || "").toUpperCase();
      const c: UserCategory =
        t === "PROFESSEUR" || t === "PROFESSOR"
          ? "professeurs"
          : t === "ELEVE" || t === "ÉLÈVE" || t === "STUDENT"
            ? "eleves"
            : t === "PARENT"
              ? "parents"
              : "utilisateurs";
      cat[c].push({ ...u, typeUtilisateur: TYPE_FIX[c] });
    });
    setUsersWithRights(rights);
    setUsers((prev) => ({
      ...cat,
      accessRequests: !canManage || requestsRes.status === "fulfilled" ? accessRequests : prev.accessRequests,
    }));
    markSections(["members"], "ready");
  };

  const loadCourses = async (mode: "initial" | "refresh", seq: number) => {
    if (mode === "initial" || sectionsRef.current.courses === "error") markSections(["courses"], "loading");
    try {
      const c = await coursProgrammerService.getByClasse(classId);
      if (seq !== loadSeqRef.current) return;
      const courseOrder: Record<string, number> = { EN_COURS: 0, PLANIFIE: 1, ANNULE: 2, TERMINE: 3 };
      setCourses(
        [...((c || []) as AnyUser[])].sort(
          (a, b) => (courseOrder[a.etatCoursProgramme] ?? 99) - (courseOrder[b.etatCoursProgramme] ?? 99)
        )
      );
      markSections(["courses"], "ready");
    } catch {
      if (seq === loadSeqRef.current) markSections(["courses"], "error");
    }
  };

  const loadExercises = async (mode: "initial" | "refresh", seq: number) => {
    if (mode === "initial" || sectionsRef.current.exercises === "error") markSections(["exercises"], "loading");
    try {
      const e = await exerciseProgrammerService.getByClasse(classId);
      if (seq !== loadSeqRef.current) return;
      const exOrder: Record<string, number> = { ACTIF: 0, PUBLIE: 0, BROUILLON: 1, EN_ATTENTE_CORRECTION: 2, CORRIGE: 3, ANNULE: 4 };
      setExercises(
        // Every programmed exercise belongs to a course: legacy rows without one are ignored.
        ((e || []) as AnyUser[]).filter((x) => programmeCoursId(x)).sort(
          (a, b) => (exOrder[a.etat] ?? exOrder[a.etatExercise] ?? 99) - (exOrder[b.etat] ?? exOrder[b.etatExercise] ?? 99)
        )
      );
      markSections(["exercises"], "ready");
    } catch {
      if (seq === loadSeqRef.current) markSections(["exercises"], "error");
    }
  };

  const loadEvents = async (mode: "initial" | "refresh", seq: number) => {
    if (mode === "initial" || sectionsRef.current.events === "error") markSections(["events"], "loading");
    try {
      const ev = await activityFeedService.getAll();
      if (seq !== loadSeqRef.current) return;
      const evOrder: Record<string, number> = { EN_COURS: 0, PLANIFIE: 1, A_VENIR: 1, PASSE: 2, ANNULE: 3 };
      setEvents(
        ((ev || []) as AnyUser[])
          .filter((x) => Array.isArray(x.classesIds) && x.classesIds.includes(classId))
          // Status from the dates, not the stored etat (always PLANIFIE).
          .map((x) => ({ ...x, etat: computeEventStatus(x as { etat?: string; heureDebut?: string; heureFin?: string }) ?? x.etat }))
          .sort((a, b) => (evOrder[a.etat] ?? 99) - (evOrder[b.etat] ?? 99))
      );
      markSections(["events"], "ready");
    } catch {
      if (seq === loadSeqRef.current) markSections(["events"], "error");
    }
  };

  /** Retry one section from its error state (Réessayer button). */
  const retrySection = (key: SectionKey) => {
    const seq = loadSeqRef.current;
    if (key === "members" || key === "requests") loadMembers(canManageRef.current, "refresh", seq);
    else if (key === "courses") loadCourses("refresh", seq);
    else if (key === "exercises") loadExercises("refresh", seq);
    else loadEvents("refresh", seq);
  };

  const loadAll = useCallback(
    async (mode: "initial" | "refresh") => {
      const seq = ++loadSeqRef.current;
      if (mode === "initial") {
        setLoading(true);
        markSections(SECTION_KEYS, "loading");
      } else {
        setRefreshing(true);
        setTabsRefreshKey((n) => n + 1);
      }
      try {
        let details: AnyUser;
        try {
          details = (await classService.getClassDetails(classId)) as AnyUser;
        } catch {
          if (seq !== loadSeqRef.current) return;
          showError("Erreur lors du chargement des détails de la classe");
          if (mode === "initial") setClassDetails(null);
          return;
        }
        if (seq !== loadSeqRef.current) return;
        const enriched: AnyUser = {
          ...details,
          dateCreation: details.dateCreation || details.date_creation || null,
          // Backend field is `creatorId` (Classes.java). No fallback to the viewer: that made every visitor
          // look like the creator (management tabs shown, then refused by the server).
          createurId: details.creatorId || details.createurId || details.createur_id || details.cree_par || null,
          droitPublication: details.droitPublication || details.droit_publication || "PROFESSEURS_SEULEMENT",
          etablissement: details.etablissement || (details.etablissement_id ? { id: details.etablissement_id } : null),
          moderatorId: details.moderatorId || details.moderator_id || null,
        };
        setClassDetails(enriched);
        // The header is ready: stop the full-page loader, the tabs keep their own loaders.
        if (mode === "initial") setLoading(false);

        const p = await resolveClassPermissions(enriched);
        if (seq !== loadSeqRef.current) return;
        canManageRef.current = p.canManage;
        setPerms(p);
        loadCapacity();

        await Promise.all([
          loadMembers(p.canManage, mode, seq),
          loadCourses(mode, seq),
          loadExercises(mode, seq),
          loadEvents(mode, seq),
        ]);
      } finally {
        if (seq === loadSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [classId, currentUserId]
  );

  useEffect(() => {
    loadAll("initial");
  }, [loadAll]);

  /** Reload after a mutation + let the caller refresh its own snapshot. */
  const reloadAfterMutation = async () => {
    await loadAll("refresh");
    try {
      await onRefresh?.();
    } catch {
      // caller refresh is best-effort
    }
  };

  // ── Role helpers (mirror web) ──

  const moderatorsWithRights = useMemo(() => usersWithRights.filter((u) => u.peutModerer), [usersWithRights]);

  // "isModerator" = class manager (backend isClassManager); publishers only get canPublish.
  const isModerator = perms.canManage;

  // Pending parental follow requests of the class's adult students (decided here by the managers): added to
  // the "Demandes" tab count; ParentFollowSection keeps it in sync after a decision.
  const [followReqCount, setFollowReqCount] = useState(0);
  useEffect(() => {
    if (!isModerator || !classId) {
      setFollowReqCount(0);
      return;
    }
    let alive = true;
    parentLinkService
      .classRequests(classId)
      .then((l) => alive && setFollowReqCount(l.length))
      .catch(() => alive && setFollowReqCount(0));
    return () => {
      alive = false;
    };
  }, [classId, isModerator, tabsRefreshKey]);
  const canPublish = perms.canPublish;

  const isPending = classDetails?.etat === "EN_ATTENTE_APPROBATION" || classDetails?.etat === "PENDING";

  const canSelfApproveReject = (): boolean => {
    if (!classDetails || !currentUserId) return false;
    const hasNoEstablishment = !classDetails.etablissement || !classDetails.etablissement.id;
    const isCreator =
      classDetails.createurId === currentUserId ||
      classDetails.utilisateurId === currentUserId ||
      classDetails.createur_id === currentUserId ||
      classDetails.cree_par === currentUserId ||
      (!classDetails.createurId && !classDetails.etablissement && role === "professor");
    const paymentOk =
      classDetails.paymentStatus === "SUCCESS" ||
      classDetails.paiementEffectue === true ||
      classDetails.etat === "ACTIF" ||
      !classDetails.paymentRequired;
    return hasNoEstablishment && isCreator && paymentOk;
  };
  const canSelfManage = canSelfApproveReject() && isPending;

  const roleBadge = (() => {
    if (!classDetails) return null;
    const isCreator = classDetails.creatorId === currentUserId || classDetails.creator_id === currentUserId;
    const isMod =
      classDetails.moderator?.id === currentUserId || classDetails.moderatorId === currentUserId || (perms.canManage && !isAdmin);
    const hasPubRight = usersWithRights.some((u) => u.id === currentUserId);
    if (isCreator) return { label: tr("profClasses.details.roleCreator"), tone: "indigo" as Tone };
    if (isAdmin) return { label: tr("roles.admin"), tone: "gold" as Tone };
    // Gestionnaire of the class's établissement: manages the class without being its moderator.
    if (perms.canManage && (role === "gestionnaire" || role === "establishment") && classDetails.moderatorId !== currentUserId) {
      return { label: tr("roles.gestionnaire"), tone: "cyan" as Tone };
    }
    if (isMod) return { label: tr("profClasses.details.roleModerator"), tone: "cyan" as Tone };
    if (hasPubRight) return { label: tr("profClasses.details.rolePublication"), tone: "purple" as Tone };
    return { label: tr("profClasses.details.roleMember"), tone: "gray" as Tone };
  })();

  // ── Navigation (web: onNavigateTo* — hidden for admin) ──
  const canDashNav = !isAdmin && (role === "professor" || role === "tutor");
  const navCoursManagement = onNavigateToCoursManagement ?? (canDashNav ? () => requestTab("cours") : undefined);
  const navCourseCreation = onNavigateToCourseCreation ?? (canDashNav ? () => requestTab("cours") : undefined);
  const navExercises = onNavigateToExerciseManagement ?? (canDashNav ? () => requestTab("exercises") : undefined);
  const navEvents = onNavigateToEvents ?? (canDashNav ? () => requestTab("activities") : undefined);
  const showQuickActions = !isAdmin && !!(navCoursManagement || navCourseCreation || navExercises);
  /** Corrections of one programmed exercise (professor dashboard's exercises tab). */
  const openCorrections = canDashNav
    ? (exerciseProgrammerId: string) => {
        useUiStore.getState().requestCorrection(exerciseProgrammerId);
        requestTab("exercises");
      }
    : undefined;
  const distinctCourseCount = new Set(courses.map((c) => c.coursId).filter(Boolean)).size;

  // ── Actions ──

  const handleTabChange = (key: TabKey) => {
    if ((key === "access-requests" || key === "parent-follow") && !isModerator) return;
    setActiveDetailTab(key);
    setPage(1);
    setStatusFilter("all");
    setTypeFilter("all");
    if (key === "access-requests") loadAccessRequests();
  };

  const runConfirm = async () => {
    if (!confirm || confirmBusyRef.current) return;
    const current = confirm;
    confirmBusyRef.current = true;
    setConfirmBusy(true);
    setConfirmError("");
    if (!current.keepOpenOnError) {
      try {
        await current.onOk();
      } finally {
        confirmBusyRef.current = false;
        setConfirmBusy(false);
        setConfirm(null);
      }
      return;
    }
    let message: string | void;
    try {
      message = await current.onOk();
    } catch (e) {
      // Keep the dialog open, with the error inside it.
      confirmBusyRef.current = false;
      setConfirmBusy(false);
      setConfirmError(errMsg(e, tr("common.unknownError")));
      return;
    }
    confirmBusyRef.current = false;
    setConfirmBusy(false);
    setConfirm(null);
    if (message) showSuccess(message);
    if (current.after) Promise.resolve(current.after()).catch(() => undefined);
  };

  const closeConfirm = () => {
    if (confirmBusyRef.current) return;
    setConfirm(null);
    setConfirmError("");
  };

  // Shared class-moderation wording (identical to web, see hooks/useClassActionConfirm).
  const askDeleteClass = () => {
    const texts = getClassActionTexts("delete", classDetails?.nom || selectedClass?.name, tr);
    setConfirm({
      title: texts.title,
      message: texts.message,
      warning: texts.warning,
      okLabel: tr("classConfirm.confirm"),
      danger: true,
      onOk: async () => {
        const isProfessor = role === "professor" || role === "tutor";
        if (isProfessor && !isAdmin && moderatorsWithRights.length === 1 && moderatorsWithRights[0].id === currentUserId) {
          showError(
            "En tant que seul modérateur, vous ne pouvez pas supprimer cette classe. Veuillez d'abord assigner un autre modérateur ou contacter l'administration."
          );
          return;
        }
        setActionLoading("delete");
        try {
          await classAdminService.remove(classId);
          setActionLoading(null);
          showSuccess(texts.success);
          try {
            await onRefresh?.();
          } catch {
            // ignore
          }
          onBack();
        } catch {
          setActionLoading(null);
          showError(texts.error);
        }
      },
    });
  };

  const askApproveClass = () => {
    const texts = getClassActionTexts("approve", classDetails?.nom || selectedClass?.name, tr);
    setConfirm({
      title: texts.title,
      message: texts.message,
      okLabel: tr("classConfirm.confirm"),
      onOk: () => handleApprove(false),
    });
  };

  const handleApprove = async (self: boolean) => {
    setActionLoading(self ? "self-approve" : "approve");
    try {
      await classAdminService.approve(classId);
      showSuccess(self ? "Classe approuvée avec succès ! Vous pouvez maintenant gérer votre classe." : tr("classConfirm.approveSuccess"));
      await reloadAfterMutation();
    } catch {
      showError(tr("classConfirm.approveError"));
    } finally {
      setActionLoading(null);
    }
  };

  const openClassReject = (mode: "admin" | "self") => setClassRejectMode(mode);

  /**
   * `motif` comes from ClassRejectSheet: the LABEL of the chosen motif (never its code), or
   * "Autre : <commentaire>". PATCH /classes/{id}/reject?motif= — the server puts it in the
   * notification sent to the professor. A throw keeps the sheet open with the message inside.
   */
  const confirmClassReject = async (motif: string) => {
    if (actionLoading === "admin-reject" || actionLoading === "self-reject") return;
    const mode = classRejectMode;
    setActionLoading(mode === "admin" ? "admin-reject" : "self-reject");
    try {
      await classAdminService.reject(classId, motif);
    } catch (e) {
      throw new Error(errMsg(e, tr("classConfirm.rejectError")));
    } finally {
      setActionLoading(null);
    }
    setClassRejectMode(null);
    showSuccess(tr("classConfirm.rejectSuccess"));
    await reloadAfterMutation();
  };

  const openHistory = async () => {
    setActionLoading("history");
    try {
      const data = await classAdminService.getHistoActivations(classId);
      setHistory(data || []);
      setHistoryOpen(true);
    } catch {
      showError("Erreur lors du chargement de l'historique");
    } finally {
      setActionLoading(null);
    }
  };

  const shareCode = async () => {
    if (!classDetails?.codeActivation) return;
    try {
      await Share.share({ message: String(classDetails.codeActivation) });
    } catch {
      // user dismissed
    }
  };

  // Moderator modal
  const closeModerator = () => {
    setModeratorOpen(false);
    setModQuery("");
    setModResults([]);
    setModSearched(false);
    setSelectedModerator(null);
    setModError("");
  };

  const searchModerator = async () => {
    const q = modQuery.trim().toLowerCase();
    if (!q) {
      setModError("Veuillez entrer un nom ou email");
      return;
    }
    setModError("");
    setModSearching(true);
    try {
      const all = ((await professorService.getAll()) || []) as AnyUser[];
      setModResults(
        all.filter(
          (p) =>
            p.nom?.toLowerCase().includes(q) ||
            p.prenom?.toLowerCase().includes(q) ||
            p.email?.toLowerCase().includes(q) ||
            p.matriculeProfesseur?.toLowerCase().includes(q)
        )
      );
      setModSearched(true);
    } catch {
      setModError("Erreur lors de la recherche des professeurs");
    } finally {
      setModSearching(false);
    }
  };

  const assignModerator = async () => {
    if (!selectedModerator) {
      setModError("Veuillez sélectionner un modérateur");
      return;
    }
    setActionLoading("moderator");
    try {
      await classService.assignModerator(classId, selectedModerator.id);
      let rightsOk = true;
      try {
        await publicationRightsService.assign(selectedModerator.id, classId, true, true);
      } catch {
        rightsOk = false;
      }
      closeModerator();
      if (rightsOk) showSuccess("Modérateur assigné avec succès avec droits de publication");
      else showError("Modérateur assigné mais l'assignation des droits de publication a échoué");
      await reloadAfterMutation();
    } catch {
      setModError("Erreur lors de l'assignation du modérateur");
    } finally {
      setActionLoading(null);
    }
  };

  const removeModerator = async () => {
    setActionLoading("removeModerator");
    try {
      await classAdminService.removeModerator(classId);
      showSuccess("Modérateur retiré avec succès");
      await reloadAfterMutation();
    } catch {
      showError("Erreur lors du retrait du modérateur");
    } finally {
      setActionLoading(null);
    }
  };

  // Email search across professors/students/parents (web: handleSearchUserByEmail)
  const searchUsersByEmail = async (query: string): Promise<AnyUser[]> => {
    // Each directory is read on its own: a profile that may not list one of them (e.g. the
    // gestionnaire) still searches the others; the search only fails when none could be read.
    const res = await Promise.allSettled([professorService.getAll(), studentService.getAll(), parentService.getAllSummary()]);
    if (res.every((r) => r.status === "rejected")) throw (res[0] as PromiseRejectedResult).reason;
    const all = res.flatMap((r) => (r.status === "fulfilled" ? ((r.value || []) as AnyUser[]) : []));
    const q = query.toLowerCase();
    return all.filter((u) => u.email && String(u.email).toLowerCase().includes(q));
  };

  // ── Effective rights of a member in THIS class ──
  // Source: GET /acceder/classes/{id}/utilisateurs (`peutPublier` / `peutModerer` per member). The
  // class creator and its main moderator publish and moderate by role, without a rights row. A
  // holder of a rights row who is not listed as a member (flags unknown) at least publishes.
  const rightsRowIds = new Set(usersWithRights.map((u) => u.id));
  const memberById = (id: string): AnyUser | undefined =>
    [...users.professeurs, ...users.eleves, ...users.parents, ...users.utilisateurs].find((m) => m.id === id);
  const isClassOwner = (id?: string) =>
    !!id &&
    !!classDetails &&
    (classDetails.moderatorId === id || classDetails.moderator?.id === id || classDetails.createurId === id);
  const effectiveRights = (u: AnyUser): { publish: boolean; moderate: boolean; owner: boolean; hasRow: boolean } => {
    const member = memberById(u.id) ?? u;
    const hasRow = rightsRowIds.has(u.id);
    if (isClassOwner(u.id)) return { publish: true, moderate: true, owner: true, hasRow };
    return {
      publish: typeof member.peutPublier === "boolean" ? member.peutPublier : hasRow,
      moderate: typeof member.peutModerer === "boolean" ? member.peutModerer : false,
      owner: false,
      hasRow: hasRow || member.peutPublier === true || member.peutModerer === true,
    };
  };

  // Publication rights sheet (hero "Droits": search by e-mail; a member's "Droits": that member)
  const closeRights = () => {
    setRightsOpen(false);
    setRightsPreset(false);
    setRightsQuery("");
    setRightsResults([]);
    setRightsSearched(false);
    setRightsUser(null);
    setRightsFlags({ peutPublier: true, peutModerer: false });
    setRightsError("");
  };

  /** Selects the person whose rights are edited, the two switches pre-filled from the effective rights. */
  const selectRightsUser = (u: AnyUser) => {
    const r = effectiveRights(u);
    setRightsUser(u);
    // Someone without any right yet: "Publier" proposed by default (the usual grant).
    setRightsFlags(r.hasRow || r.publish || r.moderate ? { peutPublier: r.publish, peutModerer: r.moderate } : { peutPublier: true, peutModerer: false });
    setRightsError("");
  };

  const openMemberRights = (u: AnyUser) => {
    setRightsQuery("");
    setRightsResults([]);
    setRightsSearched(false);
    setRightsPreset(true);
    selectRightsUser(u);
    setRightsOpen(true);
  };

  const searchRights = async () => {
    if (!rightsQuery.trim()) {
      setRightsError(tr("classRights.emailRequired"));
      return;
    }
    setRightsError("");
    setRightsSearching(true);
    try {
      setRightsResults(await searchUsersByEmail(rightsQuery.trim()));
      setRightsSearched(true);
    } catch {
      setRightsError(tr("classRights.searchError"));
    } finally {
      setRightsSearching(false);
    }
  };

  /**
   * Saves "Publier" and "Modérer" independently: PUT /droits-publication/{user}/{classe} when the
   * member already has a rights row, POST when he has none, DELETE when both are off — so
   * "modérer" alone can be removed while "publier" is kept.
   */
  const saveRights = async () => {
    if (!rightsUser) {
      setRightsError(tr("classRights.selectUser"));
      return;
    }
    const before = effectiveRights(rightsUser);
    setActionLoading("assignPublicationRights");
    try {
      const outcome = await publicationRightsService.save(
        rightsUser.id,
        classId,
        rightsFlags.peutPublier,
        rightsFlags.peutModerer,
        before.hasRow
      );
      const name = fullName(rightsUser) || rightsUser.email || "";
      closeRights();
      showSuccess(
        outcome === "removed" || outcome === "unchanged"
          ? tr("classRights.removed", { name })
          : tr("classRights.saved", { name })
      );
      await reloadAfterMutation();
    } catch (e) {
      setRightsError(errMsg(e, tr("classRights.saveError")));
    } finally {
      setActionLoading(null);
    }
  };

  // "Retirer l'accès": DELETE /acceder/{user}/{classe} also deletes the member's publication
  // rights. The dialog stays open with the server's message on failure; on success the member
  // leaves the lists right away, then members AND rights are re-read.
  const askRemoveAccess = (u: AnyUser) => {
    setConfirmError("");
    setConfirm({
      title: tr("classRights.removeAccessTitle"),
      message: tr("classRights.removeAccessMessage", { name: fullName(u) || tr("classRights.thisUser") }),
      okLabel: tr("classRights.removeAccessOk"),
      danger: true,
      keepOpenOnError: true,
      onOk: async () => {
        try {
          await accederService.removeAccess(u.id, classId);
        } catch (e) {
          throw new Error(errMsg(e, tr("classRights.removeAccessError")));
        }
        setUsers((prev) => ({
          ...prev,
          professeurs: prev.professeurs.filter((m) => m.id !== u.id),
          eleves: prev.eleves.filter((m) => m.id !== u.id),
          parents: prev.parents.filter((m) => m.id !== u.id),
          utilisateurs: prev.utilisateurs.filter((m) => m.id !== u.id),
        }));
        setUsersWithRights((prev) => prev.filter((m) => m.id !== u.id));
        return tr("classRights.removeAccessDone");
      },
      after: reloadAfterMutation,
    });
  };

  const askDeleteUser = (u: AnyUser, type: UserCategory) =>
    setConfirm({
      title: "Supprimer définitivement cet utilisateur ?",
      message: "Cette action supprimera complètement l'utilisateur du système. Cette action est irréversible.",
      okLabel: "Supprimer",
      danger: true,
      onOk: async () => {
        try {
          if (type === "professeurs") {
            await professorService.remove(u.id);
            showSuccess("Professeur supprimé avec succès");
          } else if (type === "eleves") {
            await studentService.remove(u.id);
            showSuccess("Étudiant supprimé avec succès");
          } else if (type === "parents") {
            await parentService.remove(u.id);
            showSuccess("Parent supprimé avec succès");
          } else {
            // web's handleDeleteUser for "utilisateurs" only removes the class access
            await accederService.removeAccess(u.id, classId);
            showSuccess("Utilisateur supprimé de la classe avec succès");
          }
          await reloadAfterMutation();
        } catch (e) {
          showError(errMsg(e, "Erreur lors de la suppression de l'utilisateur"));
        }
      },
    });

  /** "<Parent> pour l'enfant <Enfant>" for a parent's request naming a child, else the requester's name. */
  const requestLabel = (r: AnyUser) => {
    const child = requestChildName(r);
    const name = fullName(r);
    return child ? tr("classDetails.requests.parentForChild", { parent: name || "—", child }) : name;
  };

  // Approving a request (as rejecting it) is confirmed first.
  // The dialog stays open (spinner) until the API answers; on success it closes and only then
  // shows a single success banner; on error it stays open with the message inside.
  const askApproveRequest = (r: AnyUser) => {
    setConfirmError("");
    setConfirm({
      title: tr("classDetails.requests.approveTitle"),
      message: tr("classDetails.requests.approveMessage", { who: requestLabel(r) || "—" }),
      okLabel: tr("classDetails.requests.approve"),
      keepOpenOnError: true,
      onOk: () => approveRequest(r),
      after: reloadAfterMutation,
    });
  };

  const approveRequest = async (r: AnyUser): Promise<string> => {
    setActionLoading(`approve-${r.id}`);
    try {
      await accederService.approveRequest(r.id);
    } catch (e) {
      throw new Error(errMsg(e, tr("classDetails.requests.approveError")));
    } finally {
      setActionLoading(null);
    }
    const name = requestChildName(r) || fullName(r);
    return name ? tr("classDetails.requests.approvedNamed", { name }) : tr("classDetails.requests.approved");
  };

  const rejectReqBusyRef = useRef(false);
  const closeRejectRequest = () => {
    if (rejectReqBusyRef.current) return;
    setRejectReqUser(null);
    setRejectReqReason("");
    setRejectReqError("");
  };

  const confirmRejectRequest = async () => {
    if (rejectReqBusyRef.current) return;
    if (!rejectReqReason.trim()) {
      setRejectReqError(tr("classDetails.requests.reasonRequired"));
      return;
    }
    if (!rejectReqUser) return;
    rejectReqBusyRef.current = true;
    setRejectReqError("");
    setActionLoading("reject-request");
    try {
      await accederService.rejectRequest(rejectReqUser.id, rejectReqReason.trim());
    } catch (e) {
      // Stay open with the error inside the dialog.
      setRejectReqError(errMsg(e, tr("classDetails.requests.rejectError")));
      return;
    } finally {
      rejectReqBusyRef.current = false;
      setActionLoading(null);
    }
    setRejectReqUser(null);
    setRejectReqReason("");
    showSuccess(tr("classDetails.requests.rejected"));
    loadAccessRequests().catch(() => undefined);
    Promise.resolve(onRefresh?.()).catch(() => undefined);
  };

  // Classe Majeure: add student by email
  const searchMajeur = async () => {
    if (!majeurQuery.trim()) {
      showError("Veuillez entrer une adresse email");
      return;
    }
    setMajeurSearching(true);
    try {
      setMajeurResults(await searchUsersByEmail(majeurQuery.trim()));
    } catch {
      showError("Erreur lors de la recherche d'utilisateurs");
    } finally {
      setMajeurSearching(false);
    }
  };

  const addMajeurStudent = async (u: AnyUser) => {
    setActionLoading(`add-${u.id}`);
    try {
      await accederService.demanderAcces({
        utilisateurId: u.id,
        classeId: classId,
        codeActivation: classDetails?.codeActivation,
        // Added by a manager: the member joins as a student, whatever the manager's own profile.
        profil: "ELEVE",
      });
      // demanderAcces doesn't surface the request id on mobile → web's fallback path
      const reqs = ((await accederService.getRequestsForClass(classId)) || []) as AnyUser[];
      const r = reqs.find((x) => x.utilisateurId === u.id && x.etat === "EN_ATTENTE");
      if (r) await accederService.approveRequest(r.id);
      showSuccess(`${fullName(u)} ajouté(e)`);
      setMajeurQuery("");
      setMajeurResults([]);
      await reloadAfterMutation();
    } catch (e) {
      showError(errMsg(e, "Erreur"));
    } finally {
      setActionLoading(null);
    }
  };

  // ── Render: states ──

  if (loading && !classDetails) {
    return (
      <View style={[styles.container, { padding: 16, paddingTop: 12 }]}>
        <HeroSkeleton onBack={onBack} label={tr("classDetails.loading.details")} />
        <View style={[styles.card, { padding: 16, gap: 12 }]}>
          {[0, 1, 2, 3, 4].map((i) => (
            <View key={i} style={{ flexDirection: "row", justifyContent: "space-between", gap: 16 }}>
              <Skeleton width="35%" height={12} />
              <Skeleton width="40%" height={12} />
            </View>
          ))}
        </View>
      </View>
    );
  }

  if (!classDetails) {
    return (
      <View style={[styles.container, { padding: 16, paddingTop: 12 }]}>
        <View style={[styles.banner, styles.bannerError]}>
          <FontAwesome5 name="exclamation-circle" size={14} color="#EF4444" />
          <View style={{ flex: 1 }}>
            <Text style={[styles.bannerText, { color: "#B91C1C", fontWeight: "700" }]}>Classe non trouvée</Text>
            <Text style={[styles.bannerText, { color: "#B91C1C" }]}>
              La classe que vous recherchez n'existe pas ou vous n'avez pas les droits d'accès.
            </Text>
          </View>
        </View>
        <TouchableOpacity style={styles.outlineBtn} onPress={onBack}>
          <FontAwesome5 name="arrow-left" size={12} color={colors.text} />
          <Text style={styles.outlineBtnText}>Retour</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.outlineBtn, { marginTop: 8 }]} onPress={() => loadAll("initial")}>
          <FontAwesome5 name="sync-alt" size={12} color={colors.text} />
          <Text style={styles.outlineBtnText}>Réessayer</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Render: pieces ──

  const etat = classDetails.etat as string | undefined;
  const etatBadge =
    etat === "ACTIF"
      ? { label: "Actif", tone: "green" as Tone }
      : etat === "EN_ATTENTE_APPROBATION"
        ? { label: "En attente", tone: "orange" as Tone }
        : { label: "Inactif", tone: "red" as Tone };
  const canManageModerator = isModerator;

  const renderBanners = () => (
    <>
      {success ? (
        <View style={[styles.banner, styles.bannerSuccess]}>
          <FontAwesome5 name="check-circle" size={14} color="#22C55E" solid />
          <Text style={[styles.bannerText, { color: isDark ? "#4ADE80" : "#15803D" }]}>{success}</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={translate('a11y.dismiss')} onPress={() => setSuccess("")} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <FontAwesome5 name="times" size={12} color="#4ADE80" />
          </TouchableOpacity>
        </View>
      ) : null}
      {error ? (
        <View style={[styles.banner, styles.bannerError]}>
          <FontAwesome5 name="exclamation-circle" size={14} color="#EF4444" />
          <Text style={[styles.bannerText, { color: isDark ? "#F87171" : "#B91C1C" }]}>{error}</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={translate('a11y.dismiss')} onPress={() => setError("")} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <FontAwesome5 name="times" size={12} color="#F87171" />
          </TouchableOpacity>
        </View>
      ) : null}
    </>
  );

  const renderHero = () => (
    <LinearGradient colors={HERO_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
      <View style={styles.heroBubble} pointerEvents="none" />
      {/* Row 1: back + admin delete */}
      <View style={styles.heroTopRow}>
        <TouchableOpacity style={styles.heroBack} onPress={onBack} activeOpacity={0.8}>
          <FontAwesome5 name="arrow-left" size={12} color="#FFFFFF" />
          <Text style={styles.heroBackText}>Retour</Text>
        </TouchableOpacity>
        {isAdmin ? (
          <TouchableOpacity
            style={[styles.heroDelete, actionLoading === "delete" && { opacity: 0.6 }]}
            onPress={askDeleteClass}
            disabled={actionLoading === "delete"}
            activeOpacity={0.85}
          >
            {actionLoading === "delete" ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <FontAwesome5 name="trash-alt" size={11} color="#FFFFFF" />
            )}
            <Text style={styles.heroBackText}>Supprimer</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Row 2: identity */}
      <View style={styles.heroIdentity}>
        <View style={styles.heroIcon}>
          <FontAwesome5 name="graduation-cap" size={18} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.heroTitle}>{classDetails.nom || selectedClass.name}</Text>
          <View style={styles.heroBadges}>
            {etat ? <Tag tone={etatBadge.tone} label={etatBadge.label} /> : null}
            {roleBadge ? <Tag tone={roleBadge.tone} label={roleBadge.label} /> : null}
          </View>
          <View style={styles.heroMeta}>
            {classDetails.niveau ? <Text style={styles.heroMetaText}>{classDetails.niveau}</Text> : null}
            {classDetails.etablissement?.nom ? (
              <View style={styles.heroMetaItem}>
                <FontAwesome5 name="school" size={10} color="#DBEAFE" />
                <Text style={styles.heroMetaText} numberOfLines={1}>
                  {classDetails.etablissement.nom}
                </Text>
              </View>
            ) : null}
            <View style={styles.heroMetaItem}>
              <FontAwesome5 name="user-friends" size={10} color="#DBEAFE" />
              {sections.members === "loading" ? (
                <Skeleton width={70} height={10} style={styles.heroSkel} />
              ) : (
                <Text style={styles.heroMetaText}>{users.eleves.length} participants</Text>
              )}
            </View>
            {capacity?.elevesMax != null ? (
              <View style={styles.heroMetaItem}>
                <FontAwesome5 name="user-graduate" size={10} color={capacity.complete ? "#FDE68A" : "#DBEAFE"} />
                <Text style={[styles.heroMetaText, capacity.complete && { color: "#FDE68A", fontWeight: "700" }]}>
                  {tr("classDetails.capacity.count", { n: capacity.nombreEleves, max: capacity.elevesMax })}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
      </View>

      {/* Row 3: management actions */}
      <View style={styles.heroActions}>
        <HeroButton icon="sync-alt" label="Actualiser" onPress={() => loadAll("refresh")} loading={refreshing} />
        {canManageModerator ? (
          <HeroButton
            icon="user-plus"
            label="Modérateur"
            onPress={() => setModeratorOpen(true)}
            disabled={etat === "EN_ATTENTE_APPROBATION"}
          />
        ) : null}
        {isModerator ? (
          <HeroButton
            icon="shield-alt"
            label={tr("classRights.button")}
            onPress={() => {
              setRightsPreset(false);
              setRightsOpen(true);
            }}
            disabled={etat === "EN_ATTENTE_APPROBATION"}
          />
        ) : null}
        <HeroButton icon="history" label="Historique" onPress={openHistory} loading={actionLoading === "history"} />
        {isAdmin && isPending ? (
          <>
            <HeroButton icon="check" label="Approuver" variant="success" onPress={askApproveClass} loading={actionLoading === "approve"} />
            <HeroButton icon="times" label="Rejeter" variant="danger" onPress={() => openClassReject("admin")} loading={actionLoading === "admin-reject"} />
          </>
        ) : null}
        {canSelfManage ? (
          <>
            <HeroButton icon="check" label="Approuver" variant="success" onPress={() => handleApprove(true)} loading={actionLoading === "self-approve"} />
            <HeroButton icon="times" label="Rejeter" variant="dangerSoft" onPress={() => openClassReject("self")} loading={actionLoading === "self-reject"} />
          </>
        ) : null}
      </View>
    </LinearGradient>
  );

  const renderQuickActions = () => {
    if (!showQuickActions) return null;
    const items: { key: string; label: string; icon: string; gradient: string[]; onPress: () => void }[] = [];
    if (navCoursManagement) items.push({ key: "cm", label: "Gestion des Cours", icon: "book", gradient: ["#0EA5E9", "#4F46E5"], onPress: () => navCoursManagement(classId) });
    if (navCourseCreation) items.push({ key: "cc", label: "Créer un cours", icon: "plus", gradient: [...gradients.brand], onPress: () => navCourseCreation(classId) });
    if (navExercises) items.push({ key: "ex", label: "Exercices Programmer", icon: "file-alt", gradient: [...gradients.accent], onPress: () => navExercises(classId) });
    if (navEvents) items.push({ key: "ev", label: "Événements", icon: "calendar-alt", gradient: ["#D97706", "#B45309"], onPress: () => navEvents(classId) });
    return (
      <View style={[styles.card, styles.quickCard]}>
        <Text style={styles.quickTitle}>ACTIONS RAPIDES</Text>
        <View style={styles.quickGrid}>
          {items.map((it) => (
            <TouchableOpacity key={it.key} style={styles.quickItem} onPress={it.onPress} activeOpacity={0.85}>
              <LinearGradient colors={it.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.quickBtn}>
                <FontAwesome5 name={it.icon as any} size={13} color="#FFFFFF" />
                <Text style={styles.quickBtnText} numberOfLines={1}>
                  {it.label}
                </Text>
              </LinearGradient>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    );
  };

  /** Section feeding each tab (overview has none). */
  const sectionOf = (key: TabKey): SectionKey | null =>
    key === "overview"
      ? null
      : key === "access-requests" || key === "parent-follow"
        ? "requests"
        : key === "courses" || key === "exercises" || key === "events"
          ? key
          : "members";
  /** "Élèves (3)" once loaded; just "Élèves" while pending or failed (the chip shows a spinner). */
  const tabLabel = (label: string, key: TabKey, count: number) => {
    const sec = sectionOf(key);
    return sec && sections[sec] !== "ready" ? label : `${label} (${count})`;
  };

  const tabs: { key: TabKey; label: string; icon: string }[] = [
    { key: "overview", label: "Aperçu", icon: "book" },
    { key: "professeurs", label: tabLabel("Professeurs", "professeurs", users.professeurs.length), icon: "user" },
    { key: "eleves", label: tabLabel("Élèves", "eleves", users.eleves.length), icon: "user-friends" },
    { key: "parents", label: tabLabel("Parents", "parents", users.parents.length), icon: "user-friends" },
    { key: "utilisateurs", label: tabLabel("Utilisateurs", "utilisateurs", users.utilisateurs.length), icon: "user" },
    ...(isModerator
      ? ([
          { key: "access-requests", label: tabLabel("Demandes", "access-requests", users.accessRequests.length), icon: "clock" },
          // Parents asking to follow an adult student: their own tab, apart from the access requests.
          { key: "parent-follow", label: tabLabel("Suivi parental", "parent-follow", followReqCount), icon: "user-friends" },
        ] as {
          key: TabKey;
          label: string;
          icon: string;
        }[])
      : []),
    ...(!isAdmin
      ? ([
          { key: "courses", label: tabLabel("Cours", "courses", distinctCourseCount), icon: "book" },
          { key: "exercises", label: tabLabel("Exercices", "exercises", exercises.length), icon: "file-alt" },
          { key: "statistics", label: tr("learning.stats.tab"), icon: "chart-bar" },
        ] as { key: TabKey; label: string; icon: string }[])
      : []),
    { key: "events", label: tabLabel("Événements", "events", events.length), icon: "calendar-alt" },
  ];

  const renderTabBar = () => (
    <View style={styles.tabBar}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabBarContent}>
        {tabs.map((t) => {
          const active = activeTab === t.key;
          const sec = sectionOf(t.key);
          const tabColor = active ? (isDark ? "#A5B4FC" : "#4338CA") : colors.textMuted;
          return (
            <TouchableOpacity key={t.key} style={[styles.tab, active && styles.tabActive]} onPress={() => handleTabChange(t.key)} activeOpacity={0.8}>
              {sec && sections[sec] === "loading" ? (
                <ActivityIndicator size={14} color={tabColor} />
              ) : (
                <FontAwesome5 name={t.icon as any} size={11} color={tabColor} solid />
              )}
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );

  const renderModeratorInfo = () => {
    const current = classDetails.moderator || (moderatorsWithRights.length > 0 ? moderatorsWithRights[0] : null);
    if (!current && sections.members === "loading") {
      return (
        <View style={styles.inlineLoading}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={styles.mutedText}>{tr("classDetails.loading.moderator")}</Text>
        </View>
      );
    }
    if (!current) return <Text style={styles.mutedText}>Aucun modérateur assigné</Text>;
    return (
      <View>
        <View style={styles.modRow}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.avatar}>
            <Text style={styles.avatarText}>{initials(current)}</Text>
          </LinearGradient>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.userName}>{fullName(current)}</Text>
            {current.email ? <Text style={styles.userSub}>{current.email}</Text> : null}
          </View>
        </View>
        <View style={styles.linkRow}>
          <TouchableOpacity style={styles.linkBtn} onPress={() => setProfileUser(current)}>
            <FontAwesome5 name="user" size={11} color="#4F46E5" />
            <Text style={[styles.linkText, { color: "#4F46E5" }]}>Voir le profil</Text>
          </TouchableOpacity>
          {moderatorsWithRights.length > 0 ? (
            <TouchableOpacity style={styles.linkBtn} onPress={removeModerator} disabled={actionLoading === "removeModerator"}>
              {actionLoading === "removeModerator" ? (
                <ActivityIndicator size="small" color="#DC2626" />
              ) : (
                <FontAwesome5 name="user-times" size={11} color="#DC2626" />
              )}
              <Text style={[styles.linkText, { color: "#DC2626" }]}>Retirer</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    );
  };

  const renderOverview = () => {
    const status = classDetails.expireParOffre
      ? { tone: "red" as Tone, text: "Offre expirée" }
      : CLASS_STATUS[etat || ""] || { tone: "gray" as Tone, text: etat || "—" };
    const pub = PUBLICATION_RIGHTS[classDetails.droitPublication] || { tone: "gray" as Tone, text: classDetails.droitPublication || "—" };
    return (
      <>
        <SectionCard icon="book" title="INFORMATIONS DE LA CLASSE">
          <View style={styles.cardBody}>
            <InfoRow label="Nom">{classDetails.nom || "—"}</InfoRow>
            <InfoRow label="Niveau">{classDetails.niveau || "—"}</InfoRow>
            <InfoRow label="Date de création">
              {classDetails.dateCreation ? formatDate(classDetails.dateCreation) : "—"}
            </InfoRow>
            <InfoRow label="Établissement">{classDetails.etablissement?.nom || "Classe indépendante"}</InfoRow>
            <InfoRow label="Code d'activation">
              <View style={styles.codeRow}>
                <Text style={styles.code} selectable>
                  {classDetails.codeActivation || "—"}
                </Text>
                {classDetails.codeActivation ? (
                  <TouchableOpacity onPress={shareCode} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Partager le code">
                    <FontAwesome5 name="copy" size={12} color={colors.textLight} />
                  </TouchableOpacity>
                ) : null}
              </View>
            </InfoRow>
            <InfoRow label="Statut">
              <Tag tone={status.tone} label={status.text} />
            </InfoRow>
            <InfoRow label="Droits de publication">
              <Tag tone={pub.tone} label={pub.text} />
            </InfoRow>
            <InfoRow label="Accès majeur">
              {classDetails.accesMajeur ? (
                <Tag tone="purple" icon="certificate" label="Classe Majeure — email" />
              ) : (
                <Tag tone="gray" label="Accès standard" />
              )}
            </InfoRow>
          </View>
        </SectionCard>

        {isModerator && capacity?.complete ? (
          <View style={styles.capacityWarning}>
            <FontAwesome5 name="exclamation-triangle" size={13} color="#B45309" />
            <Text style={styles.capacityWarningText}>
              {tr("classDetails.capacity.full", { max: capacity.elevesMax ?? 0 })}
            </Text>
          </View>
        ) : null}

        {isModerator ? (
          <View style={{ marginBottom: 14 }}>
            <OffreInfoPanel type="CLASSE" entityId={classId} onContratChange={loadCapacity} />
          </View>
        ) : null}

        <SectionCard icon="crown" title="MODÉRATEUR">
          <View style={styles.cardBody}>{renderModeratorInfo()}</View>
        </SectionCard>
      </>
    );
  };

  /** "Peut publier" / "Peut modérer", or "Lecture seule" when neither. */
  const renderRightsChips = (u: AnyUser) => {
    const r = effectiveRights(u);
    return (
      <View style={styles.rightsChips}>
        {r.publish ? <Tag tone="green" icon="bullhorn" label={tr("classRights.canPublish")} /> : null}
        {r.moderate ? <Tag tone="indigo" icon="shield-alt" label={tr("classRights.canModerate")} /> : null}
        {!r.publish && !r.moderate ? <Tag tone="gray" icon="eye" label={tr("classRights.readOnly")} /> : null}
      </View>
    );
  };

  const renderUserCard = (u: AnyUser, type: ListType) => {
    const isSelf = !!currentUserId && u.id === currentUserId;
    const typeTone: Record<ListType, string[]> = {
      professeurs: ["#3B82F6", "#4F46E5"],
      eleves: ["#10B981", "#059669"],
      parents: ["#F59E0B", "#D97706"],
      utilisateurs: ["#8B5CF6", "#7C3AED"],
      "access-requests": ["#6366F1", "#9333EA"],
    };
    const reqType = REQUEST_TYPE[u.typeUtilisateur] || { tone: "purple" as Tone, text: u.typeUtilisateur || "—" };
    return (
      <View key={u.id} style={styles.userCard}>
        <View style={styles.userHead}>
          <LinearGradient colors={typeTone[type]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.avatar}>
            <Text style={styles.avatarText}>{initials(u)}</Text>
          </LinearGradient>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.userName} numberOfLines={type === "access-requests" ? 2 : 1}>
              {(type === "access-requests" ? requestLabel(u) : fullName(u)) || "Non renseigné"}
              {isSelf ? <Text style={styles.youText}>  (vous)</Text> : null}
            </Text>
            <Text style={styles.userSub} numberOfLines={1}>
              {u.email || "—"}
            </Text>
          </View>
          {type !== "access-requests" && u.etat ? (
            <Tag tone={isActiveEtat(u.etat) ? "green" : "red"} label={isActiveEtat(u.etat) ? "Actif" : "Inactif"} />
          ) : null}
        </View>

        <View style={styles.userGrid}>
          <InfoRow label="Téléphone">{u.telephone || "—"}</InfoRow>
          {type === "professeurs" ? (
            <>
              <InfoRow label="Établissement">{u.nomEtablissement || "—"}</InfoRow>
              <InfoRow label="Matricule">{u.matriculeProfesseur || "—"}</InfoRow>
              <InfoRow label="Date de création">{userDate(u)}</InfoRow>
            </>
          ) : null}
          {type === "eleves" ? (
            <>
              <InfoRow label="Niveau">{u.niveau || "—"}</InfoRow>
              <InfoRow label="Date de création">{userDate(u)}</InfoRow>
            </>
          ) : null}
          {type === "parents" ? (
            <>
              <InfoRow label="Adresse">{u.adresse || "—"}</InfoRow>
              <InfoRow label="Date de création">{userDate(u)}</InfoRow>
            </>
          ) : null}
          {type === "utilisateurs" ? (
            <>
              <InfoRow label="Adresse">{u.adresse || "—"}</InfoRow>
              <InfoRow label="Type">
                <Tag tone="purple" label={reqType.text} />
              </InfoRow>
              {typeof u.admin === "boolean" ? (
                <InfoRow label="Admin">
                  <Tag tone={u.admin ? "gold" : "gray"} label={u.admin ? "Oui" : "Non"} />
                </InfoRow>
              ) : null}
              <InfoRow label="Date de création">{userDate(u)}</InfoRow>
            </>
          ) : null}
          {type === "access-requests" ? (
            <>
              <InfoRow label="Date demande">{fmtDate(u.dateDemande)}</InfoRow>
              <InfoRow label="Type">
                <Tag tone={reqType.tone} label={reqType.text} />
              </InfoRow>
              <InfoRow label="Statut demande">
                <Tag tone={u.etat === "EN_ATTENTE" ? "orange" : "gray"} label={u.etat === "EN_ATTENTE" ? "En attente" : u.etat || "—"} />
              </InfoRow>
            </>
          ) : null}
        </View>

        {/* Effective rights in THIS class, for every class manager (creator / moderator, gestionnaire, admin). */}
        {type === "professeurs" && isModerator ? (
          <View style={styles.rightsRow}>
            <Text style={styles.rightsLabel}>{tr("classRights.inClass")}</Text>
            {renderRightsChips(u)}
            {isClassOwner(u.id) ? (
              <Text style={styles.switchHint}>{tr("classRights.ownerHint")}</Text>
            ) : isSelf ? (
              <Text style={styles.switchHint}>{tr("classRights.selfHint")}</Text>
            ) : null}
          </View>
        ) : null}

        <View style={styles.userActions}>
          <TouchableOpacity style={styles.actBtn} onPress={() => setProfileUser(u)}>
            <FontAwesome5 name="eye" size={11} color={colors.textMuted} />
            <Text style={styles.actText}>Détails</Text>
          </TouchableOpacity>
          {type === "access-requests" ? (
            isModerator ? (
              <>
                <TouchableOpacity
                  style={[styles.actBtn, styles.actPrimary, actionLoading === `approve-${u.id}` && { opacity: 0.6 }]}
                  onPress={() => askApproveRequest(u)}
                  disabled={actionLoading === `approve-${u.id}`}
                >
                  {actionLoading === `approve-${u.id}` ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <FontAwesome5 name="check" size={11} color="#FFFFFF" />
                  )}
                  <Text style={[styles.actText, { color: "#FFFFFF" }]}>Approuver</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.actBtn, styles.actDanger, actionLoading === `approve-${u.id}` && { opacity: 0.5 }]}
                  disabled={actionLoading === `approve-${u.id}`}
                  onPress={() => {
                    setRejectReqUser(u);
                    setRejectReqReason("");
                    setRejectReqError("");
                  }}
                >
                  <FontAwesome5 name="times" size={11} color="#DC2626" />
                  <Text style={[styles.actText, { color: "#DC2626" }]}>Rejeter</Text>
                </TouchableOpacity>
              </>
            ) : null
          ) : (
            <>
              {type === "professeurs" && isModerator && !isSelf && !isClassOwner(u.id) ? (
                <TouchableOpacity
                  style={[styles.actBtn, styles.actIndigo, etat === "EN_ATTENTE_APPROBATION" && { opacity: 0.45 }]}
                  onPress={() => openMemberRights(u)}
                  disabled={etat === "EN_ATTENTE_APPROBATION"}
                  accessibilityRole="button"
                  accessibilityLabel={tr("classRights.manageFor", { name: fullName(u) || tr("classRights.thisUser") })}
                >
                  <FontAwesome5 name="shield-alt" size={11} color={isDark ? "#A5B4FC" : "#4F46E5"} />
                  <Text style={[styles.actText, { color: isDark ? "#A5B4FC" : "#4F46E5" }]}>{tr("classRights.button")}</Text>
                </TouchableOpacity>
              ) : null}
              {isModerator && !isSelf ? (
                <TouchableOpacity style={[styles.actBtn, styles.actDanger]} onPress={() => askRemoveAccess(u)}>
                  <FontAwesome5 name="user-times" size={11} color="#DC2626" />
                  <Text style={[styles.actText, { color: "#DC2626" }]}>Retirer l'accès</Text>
                </TouchableOpacity>
              ) : null}
              {isAdmin ? (
                <TouchableOpacity style={[styles.actBtn, styles.actDangerSolid]} onPress={() => askDeleteUser(u, type as UserCategory)}>
                  <FontAwesome5 name="trash-alt" size={11} color="#FFFFFF" />
                  <Text style={[styles.actText, { color: "#FFFFFF" }]}>Supprimer</Text>
                </TouchableOpacity>
              ) : null}
            </>
          )}
        </View>
      </View>
    );
  };

  const renderUserList = (type: ListType) => {
    const source = type === "access-requests" ? users.accessRequests : users[type];
    const filtered = source.filter((u) => {
      if (type === "access-requests") return typeFilter === "all" || u.typeUtilisateur === typeFilter;
      if (statusFilter === "all") return true;
      return statusFilter === "ACTIVE" ? isActiveEtat(u.etat) : isInactiveEtat(u.etat);
    });
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
    const isReq = type === "access-requests";
    const listSection: SectionKey = isReq ? "requests" : "members";
    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={[styles.listTitle, { flex: 1 }]}>{LIST_TITLES[type]}</Text>
          {sections[listSection] === "ready" ? (
            <Tag tone="blue" label={`${source.length} ${isReq ? "demande(s)" : "utilisateur(s)"}`} />
          ) : null}
        </View>
        <View style={styles.filterRow}>
          {isReq ? (
            <SelectPill
              icon="filter"
              title="Type"
              value={typeFilter}
              onChange={(v) => {
                setTypeFilter(v);
                setPage(1);
              }}
              options={[
                { value: "all", label: "Tous les types" },
                { value: "PROFESSEUR", label: "Professeur" },
                { value: "ELEVE", label: "Élève" },
                { value: "PARENT", label: "Parent" },
                { value: "UTILISATEUR", label: "Utilisateur" },
              ]}
            />
          ) : (
            <SelectPill
              icon="filter"
              title="Statut"
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(v);
                setPage(1);
              }}
              options={[
                { value: "all", label: "Tous les statuts" },
                { value: "ACTIVE", label: "Actif" },
                { value: "INACTIVE", label: "Inactif" },
              ]}
            />
          )}
        </View>
        <View style={styles.cardBody}>
          {sections[listSection] !== "ready" ? (
            <SectionStatusView
              status={sections[listSection] as "loading" | "error"}
              loadingLabel={tr(LIST_LOADING[type])}
              errorLabel={tr(isReq ? "classDetails.error.requests" : "classDetails.error.members")}
              onRetry={() => retrySection(listSection)}
            />
          ) : pageItems.length === 0 ? (
            <View style={styles.empty}>
              <FontAwesome5 name={isReq ? "inbox" : "users"} size={26} color={colors.textLight} />
              <Text style={styles.emptyText}>{LIST_EMPTY[type]}</Text>
            </View>
          ) : (
            pageItems.map((u) => renderUserCard(u, type))
          )}
          <Pager page={safePage} total={filtered.length} onChange={setPage} noun={isReq ? "demandes" : "utilisateurs"} />
        </View>
      </View>
    );
  };

  const renderMajeurBox = () => {
    if (!classDetails.accesMajeur || !isModerator) return null;
    const t = tone("blue");
    return (
      <View style={[styles.majeurBox, { backgroundColor: t.bg, borderColor: t.bd }]}>
        <View style={styles.majeurTitleRow}>
          <FontAwesome5 name="key" size={12} color={t.fg} />
          <Text style={[styles.majeurTitle, { color: t.fg }]}>Classe Majeure — Ajouter un élève par email</Text>
        </View>
        <View style={styles.searchRow}>
          <View style={styles.searchInputWrap}>
            <FontAwesome5 name="search" size={11} color={colors.textLight} />
            <TextInput
              style={styles.searchInput}
              placeholder="Email de l'élève..."
              placeholderTextColor={colors.textLight}
              value={majeurQuery}
              onChangeText={setMajeurQuery}
              onSubmitEditing={searchMajeur}
              autoCapitalize="none"
              keyboardType="email-address"
              returnKeyType="search"
            />
          </View>
          <PrimaryBtn label="Rechercher" icon="search" onPress={searchMajeur} loading={majeurSearching} />
        </View>
        {majeurResults.map((u) => (
          <View key={u.id} style={styles.resultRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.userName} numberOfLines={1}>
                {fullName(u)}
              </Text>
              <Text style={styles.userSub} numberOfLines={1}>
                {u.email}
              </Text>
            </View>
            <TouchableOpacity
              style={[styles.actBtn, styles.actPrimary]}
              onPress={() => addMajeurStudent(u)}
              disabled={actionLoading === `add-${u.id}`}
            >
              {actionLoading === `add-${u.id}` ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
              <Text style={[styles.actText, { color: "#FFFFFF" }]}>Ajouter</Text>
            </TouchableOpacity>
          </View>
        ))}
      </View>
    );
  };

  const renderModuleList = (kind: "courses" | "exercises" | "events") => {
    const conf = {
      courses: {
        title: "Cours programmés",
        subtitle: "Cours de la classe (visibles par tous les membres)",
        count: `${courses.length} cours`,
        countTone: "blue" as Tone,
        empty: "Aucun cours programmé pour cette classe",
        data: courses,
        icon: "book",
      },
      exercises: {
        title: "Exercices programmés",
        subtitle: "Liste des exercices pour cette classe",
        count: `${exercises.length} exercices`,
        countTone: "purple" as Tone,
        empty: "Aucun exercice programmé pour cette classe",
        data: exercises,
        icon: "file-alt",
      },
      events: {
        title: "Événements de la classe",
        subtitle: "Actualités et événements à venir",
        count: `${events.length} événements`,
        countTone: "orange" as Tone,
        empty: "Aucun événement pour cette classe",
        data: events,
        icon: "calendar-alt",
      },
    }[kind];
    const totalPages = Math.max(1, Math.ceil(conf.data.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const items = conf.data.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.listTitle}>{conf.title}</Text>
            <Text style={styles.cardHeaderSub}>{conf.subtitle}</Text>
          </View>
        </View>
        <View style={styles.moduleToolbar}>
          {sections[kind] === "ready" ? <Tag tone={conf.countTone} label={conf.count} /> : <View />}
          <View style={styles.moduleBtns}>
            {kind === "courses" && navCoursManagement ? (
              <TouchableOpacity style={styles.smallOutline} onPress={() => navCoursManagement(classId)}>
                <FontAwesome5 name="book" size={10} color={colors.text} />
                <Text style={styles.smallOutlineText}>Voir tout</Text>
              </TouchableOpacity>
            ) : null}
            {kind === "courses" && canPublish && navCourseCreation ? (
              <TouchableOpacity style={[styles.smallSolid, { backgroundColor: "#4F46E5" }]} onPress={() => navCourseCreation(classId)}>
                <FontAwesome5 name="plus" size={10} color="#FFFFFF" />
                <Text style={styles.smallSolidText}>Programmer</Text>
              </TouchableOpacity>
            ) : null}
            {kind === "exercises" && canPublish && navExercises ? (
              <TouchableOpacity style={[styles.smallSolid, { backgroundColor: "#9333EA" }]} onPress={() => navExercises(classId)}>
                <FontAwesome5 name="plus" size={10} color="#FFFFFF" />
                <Text style={styles.smallSolidText}>Programmer</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
        <View style={styles.cardBody}>
          {sections[kind] !== "ready" ? (
            <SectionStatusView
              status={sections[kind] as "loading" | "error"}
              loadingLabel={tr(`classDetails.loading.${kind}`)}
              errorLabel={tr(`classDetails.error.${kind}`)}
              onRetry={() => retrySection(kind)}
            />
          ) : items.length === 0 ? (
            <View style={styles.empty}>
              <FontAwesome5 name={conf.icon as any} size={26} color={colors.textLight} />
              <Text style={styles.emptyText}>{conf.empty}</Text>
            </View>
          ) : (
            items.map((it) => {
              if (kind === "courses") {
                const st = COURSE_STATUS[it.etatCoursProgramme] || { tone: "gray" as Tone, text: it.etatCoursProgramme || "—" };
                return (
                  <View key={it.id} style={styles.moduleItem}>
                    <View style={styles.moduleHead}>
                      <View style={[styles.moduleIcon, { backgroundColor: tone("indigo").bg }]}>
                        <FontAwesome5 name="book-open" size={13} color={tone("indigo").fg} />
                      </View>
                      <Text style={styles.moduleTitle} numberOfLines={2}>
                        {it.cours?.titre || it.description || "—"}
                      </Text>
                      <Tag tone={st.tone} label={st.text} />
                    </View>
                    <View style={styles.moduleMeta}>
                      <View style={styles.metaItem}>
                        <FontAwesome5 name="clock" size={10} color={colors.textLight} />
                        <Text style={styles.metaText}>{fmtDateTime(it.dateCoursPrevue)}</Text>
                      </View>
                      <View style={styles.metaItem}>
                        <FontAwesome5 name="map-marker-alt" size={10} color={colors.textLight} />
                        <Text style={styles.metaText}>{it.lieu || "—"}</Text>
                      </View>
                    </View>
                  </View>
                );
              }
              if (kind === "exercises") {
                return (
                  <View key={it.id} style={styles.moduleItem}>
                    <View style={styles.moduleHead}>
                      <View style={[styles.moduleIcon, { backgroundColor: tone("purple").bg }]}>
                        <FontAwesome5 name="file-alt" size={13} color={tone("purple").fg} />
                      </View>
                      <Text style={styles.moduleTitle} numberOfLines={2}>
                        {it.nom || it.exercise?.nom || it.exerciseNom || "—"}
                      </Text>
                      <Tag tone={EXERCISE_TONE[it.etat] || "gray"} label={it.etat || "—"} />
                    </View>
                    <View style={styles.moduleMeta}>
                      <View style={styles.metaItem}>
                        <FontAwesome5 name="book" size={10} color={colors.textLight} />
                        <Text style={styles.metaText} numberOfLines={1}>
                          {programmeCoursTitre(it) || tr("learning.course")}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.moduleMeta}>
                      <View style={styles.metaItem}>
                        <FontAwesome5 name="clock" size={10} color={colors.textLight} />
                        <Text style={styles.metaText}>{fmtDateTime(it.dateExoPrevue)}</Text>
                      </View>
                      {navExercises ? (
                        <TouchableOpacity onPress={() => navExercises(classId)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                          <Text style={[styles.linkText, { color: "#4F46E5" }]}>Détails</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                );
              }
              return (
                <View key={it.id} style={styles.moduleItem}>
                  <View style={styles.moduleHead}>
                    <View style={[styles.moduleIcon, { backgroundColor: tone("orange").bg }]}>
                      <FontAwesome5 name="calendar-alt" size={13} color={tone("orange").fg} />
                    </View>
                    <Text style={styles.moduleTitle} numberOfLines={2}>
                      {it.titre || "—"}
                    </Text>
                    <Tag tone={EVENT_TONE[it.etat] || "gray"} label={EVENT_LABEL[it.etat] || it.etat || "—"} />
                  </View>
                  <View style={styles.moduleMeta}>
                    <View style={styles.metaItem}>
                      <FontAwesome5 name="clock" size={10} color={colors.textLight} />
                      <Text style={styles.metaText}>{fmtDateTime(it.heureDebut)}</Text>
                    </View>
                    <View style={styles.metaItem}>
                      <FontAwesome5 name="map-marker-alt" size={10} color={colors.textLight} />
                      <Text style={styles.metaText}>{it.lieu || "—"}</Text>
                    </View>
                  </View>
                </View>
              );
            })
          )}
          <Pager page={safePage} total={conf.data.length} onChange={setPage} noun="éléments" />
        </View>
      </View>
    );
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case "overview":
        return renderOverview();
      case "professeurs":
      case "parents":
      case "utilisateurs":
        return renderUserList(activeTab);
      case "access-requests":
        return renderUserList("access-requests");
      case "parent-follow":
        return (
          <>
            <ParentFollowSection
              classId={classId}
              mode="requests"
              refreshKey={tabsRefreshKey}
              onCount={setFollowReqCount}
              onSuccess={showSuccess}
            />
            {followReqCount === 0 ? (
              <EmptyState
                icon="user-friends"
                title="Aucune demande de suivi"
                message="Aucun parent ne demande à suivre un élève majeur de cette classe pour le moment."
              />
            ) : null}
          </>
        );
      case "eleves":
        return (
          <>
            {renderMajeurBox()}
            {isModerator ? (
              <ParentFollowSection classId={classId} mode="follows" refreshKey={tabsRefreshKey} onSuccess={showSuccess} />
            ) : null}
            {renderUserList("eleves")}
          </>
        );
      case "courses":
        return (
          <ClassCoursesTab
            classId={classId}
            sessions={courses as CoursProgramme[]}
            programmes={exercises as ExerciseProgramme[]}
            programmesReady={sections.exercises === "ready"}
            effectif={sections.members === "ready" ? users.eleves.length : null}
            canPublish={canPublish}
            onScheduleCourse={navCourseCreation ? () => navCourseCreation(classId) : undefined}
            onScheduleExercise={navExercises ? () => navExercises(classId) : undefined}
            onOpenCorrections={openCorrections}
            refreshKey={tabsRefreshKey}
          />
        );
      case "statistics":
        return <ClassStatsTab classId={classId} onOpenCorrections={openCorrections} refreshKey={tabsRefreshKey} />;
      case "exercises":
      case "events":
        return renderModuleList(activeTab);
      default:
        return null;
    }
  };

  // ── Modals ──

  const renderProfileSheet = () => {
    const u = profileUser;
    const t = u ? String(u.typeUtilisateur || u.type || u.role || "").toUpperCase() : "";
    // Role INSIDE the class (profile of the access / of the request), not the account's global type.
    const typeLabel =
      t === "PROFESSEUR" || t === "PROFESSOR"
        ? "Professeur"
        : t === "ELEVE" || t === "ÉLÈVE" || t === "STUDENT"
          ? "Élève"
          : t === "PARENT"
            ? "Parent"
            : t === "REPETITEUR"
              ? "Répétiteur"
              : "Utilisateur";
    const isRequest = !!u?.dateDemande;
    return (
      <BottomSheet visible={!!u} onClose={() => setProfileUser(null)} title="Détails de l'utilisateur">
        {u ? (
          <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
            <View style={styles.profileHead}>
              <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.avatarLg}>
                <Text style={styles.avatarLgText}>{initials(u)}</Text>
              </LinearGradient>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.profileName}>{fullName(u) || "Non renseigné"}</Text>
                <View style={{ flexDirection: "row", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                  <Tag tone="indigo" label={typeLabel} />
                  {u.etat && !u.dateDemande ? (
                    <Tag tone={isActiveEtat(u.etat) ? "green" : "red"} label={isActiveEtat(u.etat) ? "Actif" : "Inactif"} />
                  ) : null}
                </View>
              </View>
            </View>
            {/* Effective rights in this class — visible to every class manager, also in the details. */}
            {isModerator && !isRequest ? (
              <View style={styles.profileRights}>
                <Text style={styles.rightsLabel}>{tr("classRights.inClass")}</Text>
                {renderRightsChips(u)}
                {isClassOwner(u.id) ? <Text style={styles.switchHint}>{tr("classRights.ownerHint")}</Text> : null}
              </View>
            ) : null}
            <View style={styles.profileBody}>
              <InfoRow label={tr("classRights.roleInClass")}>{typeLabel}</InfoRow>
              <InfoRow label="Email">{u.email || "—"}</InfoRow>
              <InfoRow label="Téléphone">{u.telephone || "—"}</InfoRow>
              {u.niveau ? <InfoRow label="Niveau">{u.niveau}</InfoRow> : null}
              {u.nomEtablissement ? <InfoRow label="Établissement">{u.nomEtablissement}</InfoRow> : null}
              {u.matriculeProfesseur ? <InfoRow label="Matricule">{u.matriculeProfesseur}</InfoRow> : null}
              {u.adresse ? <InfoRow label="Adresse">{u.adresse}</InfoRow> : null}
              {requestChildName(u) ? <InfoRow label={tr("classDetails.requests.child")}>{requestChildName(u)}</InfoRow> : null}
              {u.dateDemande ? <InfoRow label="Date de la demande">{fmtDate(u.dateDemande)}</InfoRow> : <InfoRow label="Date de création">{userDate(u)}</InfoRow>}
            </View>
          </ScrollView>
        ) : null}
      </BottomSheet>
    );
  };

  const renderSearchBox = (
    value: string,
    onChange: (v: string) => void,
    onSubmit: () => void,
    placeholder: string,
    searching: boolean
  ) => (
    <View style={styles.searchRow}>
      <View style={styles.searchInputWrap}>
        <FontAwesome5 name="search" size={11} color={colors.textLight} />
        <TextInput
          style={styles.searchInput}
          placeholder={placeholder}
          placeholderTextColor={colors.textLight}
          value={value}
          onChangeText={onChange}
          onSubmitEditing={onSubmit}
          autoCapitalize="none"
          returnKeyType="search"
        />
      </View>
      <PrimaryBtn label="Rechercher" icon="search" onPress={onSubmit} loading={searching} />
    </View>
  );

  const renderModeratorSheet = () => (
    <BottomSheet visible={moderatorOpen} onClose={closeModerator} title="Assigner un modérateur">
      <ScrollView style={{ maxHeight: 520 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text style={styles.fieldLabel}>Rechercher un professeur par nom ou email :</Text>
        {renderSearchBox(modQuery, setModQuery, searchModerator, "Nom ou email du professeur", modSearching)}
        {modError ? <Text style={styles.inlineError}>{modError}</Text> : null}
        {modSearched && modResults.length === 0 ? <Text style={styles.mutedText}>Aucun professeur trouvé avec ces critères</Text> : null}
        {modResults.length > 0 ? <Text style={[styles.fieldLabel, { marginTop: 10 }]}>Professeurs trouvés :</Text> : null}
        {modResults.map((p) => {
          const sel = selectedModerator?.id === p.id;
          return (
            <TouchableOpacity key={p.id} style={[styles.resultRow, sel && styles.resultRowSelected]} onPress={() => setSelectedModerator(p)} activeOpacity={0.8}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.userName} numberOfLines={1}>
                  {`${p.nom || ""} ${p.prenom || ""}`.trim()}
                </Text>
                <Text style={styles.userSub} numberOfLines={1}>
                  {p.email}
                </Text>
                {p.nomEtablissement ? <Text style={styles.userSub}>Établissement : {p.nomEtablissement}</Text> : null}
                {p.matriculeProfesseur ? <Text style={styles.userSub}>Matricule : {p.matriculeProfesseur}</Text> : null}
              </View>
              <Text style={[styles.linkText, { color: sel ? colors.textLight : "#4F46E5" }]}>{sel ? "Sélectionné" : "Sélectionner"}</Text>
            </TouchableOpacity>
          );
        })}
        {selectedModerator ? (
          <View style={styles.selectedBox}>
            <Text style={styles.userName}>
              Modérateur sélectionné : {selectedModerator.nom} {selectedModerator.prenom}
            </Text>
            <Text style={styles.userSub}>Email : {selectedModerator.email}</Text>
            {selectedModerator.nomEtablissement ? <Text style={styles.userSub}>Établissement : {selectedModerator.nomEtablissement}</Text> : null}
            <View style={styles.sheetFooter}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => {
                  setSelectedModerator(null);
                  setModQuery("");
                  setModResults([]);
                  setModSearched(false);
                }}
              >
                <Text style={styles.cancelText}>Annuler la sélection</Text>
              </TouchableOpacity>
              <PrimaryBtn label="Assigner" icon="user-plus" onPress={assignModerator} loading={actionLoading === "moderator"} />
            </View>
          </View>
        ) : null}
      </ScrollView>
    </BottomSheet>
  );

  const renderRightSwitch = (key: "peutPublier" | "peutModerer", icon: string, title: string, sub: string, busy: boolean) => (
    <View style={styles.rightSwitchRow}>
      <View style={[styles.rightSwitchIcon, { backgroundColor: tone(key === "peutPublier" ? "green" : "indigo").bg }]}>
        <FontAwesome5 name={icon as any} size={13} color={tone(key === "peutPublier" ? "green" : "indigo").fg} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.switchLabel}>{title}</Text>
        <Text style={styles.switchHint}>{sub}</Text>
      </View>
      <Switch
        value={rightsFlags[key]}
        disabled={busy}
        onValueChange={(v) => {
          setRightsFlags((f) => ({ ...f, [key]: v }));
          if (rightsError) setRightsError("");
        }}
        trackColor={{ false: colors.border, true: "#818CF8" }}
        thumbColor={rightsFlags[key] ? "#4F46E5" : "#F8FAFC"}
        accessibilityLabel={title}
      />
    </View>
  );

  const renderRightsSheet = () => {
    const busy = actionLoading === "assignPublicationRights";
    const before = rightsUser ? effectiveRights(rightsUser) : null;
    const bothOff = !rightsFlags.peutPublier && !rightsFlags.peutModerer;
    return (
      <BottomSheet visible={rightsOpen} onClose={() => !busy && closeRights()} title={tr("classRights.sheetTitle")}>
        <ScrollView style={{ maxHeight: 540 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {!rightsPreset ? (
            <>
              <Text style={styles.fieldLabel}>{tr("classRights.searchLabel")}</Text>
              {renderSearchBox(rightsQuery, setRightsQuery, searchRights, tr("classRights.searchPlaceholder"), rightsSearching)}
              {rightsError && !rightsUser ? <Text style={styles.inlineError}>{rightsError}</Text> : null}
              {rightsSearched && rightsResults.length === 0 ? <Text style={[styles.mutedText, { marginTop: 8 }]}>{tr("classRights.noResult")}</Text> : null}
              {rightsResults.length > 0 ? <Text style={[styles.fieldLabel, { marginTop: 10 }]}>{tr("classRights.results")}</Text> : null}
              {rightsResults.map((u) => {
                const sel = rightsUser?.id === u.id;
                return (
                  <TouchableOpacity key={u.id} style={[styles.resultRow, sel && styles.resultRowSelected]} onPress={() => selectRightsUser(u)} activeOpacity={0.8}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.userName} numberOfLines={1}>
                        {fullName(u) || "—"}
                      </Text>
                      <Text style={styles.userSub} numberOfLines={1}>
                        {u.email}
                      </Text>
                    </View>
                    <Text style={[styles.linkText, { color: sel ? colors.textLight : "#4F46E5" }]}>
                      {sel ? tr("classRights.selected") : tr("common.select")}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </>
          ) : null}

          {rightsUser && before ? (
            <View style={rightsPreset ? styles.rightsBox : styles.selectedBox}>
              <View style={styles.modRow}>
                <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.avatar}>
                  <Text style={styles.avatarText}>{initials(rightsUser)}</Text>
                </LinearGradient>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.userName} numberOfLines={1}>
                    {fullName(rightsUser) || "—"}
                  </Text>
                  {rightsUser.email ? (
                    <Text style={styles.userSub} numberOfLines={1}>
                      {rightsUser.email}
                    </Text>
                  ) : null}
                </View>
              </View>
              <View style={styles.rightsCurrent}>
                <Text style={styles.rightsLabel}>{tr("classRights.current")}</Text>
                {renderRightsChips(rightsUser)}
              </View>
              {before.owner ? <Text style={styles.switchHint}>{tr("classRights.ownerHint")}</Text> : null}

              <Text style={[styles.fieldLabel, { marginTop: 12, marginBottom: 2 }]}>{tr("classRights.editTitle")}</Text>
              {renderRightSwitch("peutPublier", "bullhorn", tr("classRights.publish"), tr("classRights.publishSub"), busy)}
              {renderRightSwitch("peutModerer", "shield-alt", tr("classRights.moderate"), tr("classRights.moderateSub"), busy)}

              {bothOff ? (
                <View style={styles.rightsWarn}>
                  <FontAwesome5 name="info-circle" size={12} color={tone("orange").fg} />
                  <Text style={[styles.rightsWarnText, { color: tone("orange").fg }]}>{tr("classRights.bothOff")}</Text>
                </View>
              ) : null}
              {rightsError ? <Text style={styles.inlineError}>{rightsError}</Text> : null}

              <View style={styles.sheetFooter}>
                <TouchableOpacity style={styles.cancelBtn} onPress={closeRights} disabled={busy}>
                  <Text style={styles.cancelText}>{tr("classConfirm.cancel")}</Text>
                </TouchableOpacity>
                <PrimaryBtn label={tr("common.save")} icon="save" onPress={saveRights} loading={busy} />
              </View>
            </View>
          ) : null}
        </ScrollView>
      </BottomSheet>
    );
  };

  const renderHistorySheet = () => (
    <BottomSheet visible={historyOpen} onClose={() => setHistoryOpen(false)} title="Historique d'activation">
      <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
        {history.length === 0 ? (
          <View style={styles.empty}>
            <FontAwesome5 name="history" size={26} color={colors.textLight} />
            <Text style={styles.emptyText}>Aucun historique disponible</Text>
          </View>
        ) : (
          history.map((item, idx) => (
            <View key={item.id ?? idx} style={styles.historyItem}>
              <View style={styles.historyHead}>
                <Text style={styles.historyTitle}>
                  {item.active ? "Activation" : "Désactivation"} - {item.etatClasse}
                </Text>
                <Tag tone={item.active ? "green" : "red"} label={item.active ? "Actif" : "Inactif"} />
              </View>
              <Text style={styles.userSub}>{fmtDateTime(item.dateActivation)}</Text>
              {item.dateDesactivation ? (
                <Text style={styles.historyLine}>Date de désactivation : {fmtDateTime(item.dateDesactivation)}</Text>
              ) : null}
              {item.motifDesactivation ? <Text style={styles.historyLine}>Motif : {item.motifDesactivation}</Text> : null}
            </View>
          ))
        )}
      </ScrollView>
    </BottomSheet>
  );

  const renderRejectRequestDialog = () => (
    <Dialog
      visible={!!rejectReqUser}
      onClose={closeRejectRequest}
      title={tr("classDetails.requests.rejectTitle")}
      icon="times"
      footer={
        <>
          <TouchableOpacity style={styles.cancelBtn} onPress={closeRejectRequest} disabled={actionLoading === "reject-request"}>
            <Text style={styles.cancelText}>{tr("classConfirm.cancel")}</Text>
          </TouchableOpacity>
          <PrimaryBtn label={tr("classDetails.requests.reject")} icon="times" onPress={confirmRejectRequest} loading={actionLoading === "reject-request"} gradient={["#EF4444", "#DC2626"]} />
        </>
      }
    >
      <Text style={styles.confirmText}>
        {rejectReqUser ? tr("classDetails.requests.rejectMessage", { who: requestLabel(rejectReqUser) || "—" }) : ""}
      </Text>
      <TextInput
        style={[styles.input, styles.textarea]}
        multiline
        value={rejectReqReason}
        onChangeText={(v) => {
          setRejectReqReason(v);
          if (rejectReqError) setRejectReqError("");
        }}
        editable={actionLoading !== "reject-request"}
        placeholder={tr("classDetails.requests.reasonPlaceholder")}
        placeholderTextColor={colors.textLight}
      />
      {rejectReqError ? <Text style={styles.inlineError}>{rejectReqError}</Text> : null}
    </Dialog>
  );

  // Admin / gestionnaire rejection and the creator's own rejection share one sheet: motif LABELS
  // only (never the code), plus "Autre" with a mandatory comment.
  const renderClassRejectDialog = () => (
    <ClassRejectSheet
      visible={!!classRejectMode}
      title={tr("classConfirm.rejectTitle")}
      description={getClassActionTexts("reject", classDetails?.nom || selectedClass?.name, tr).message}
      onCancel={() => setClassRejectMode(null)}
      onSubmit={confirmClassReject}
    />
  );

  const renderConfirmDialog = () => (
    <Dialog
      visible={!!confirm}
      onClose={closeConfirm}
      title={confirm?.title || ""}
      icon="exclamation-circle"
      iconTone={confirm?.danger ? "red" : "indigo"}
      footer={
        <>
          <TouchableOpacity style={styles.cancelBtn} onPress={closeConfirm} disabled={confirmBusy}>
            <Text style={styles.cancelText}>{tr("classConfirm.cancel")}</Text>
          </TouchableOpacity>
          <PrimaryBtn
            label={confirm?.okLabel || "OK"}
            icon={confirm?.danger ? "trash-alt" : "check"}
            onPress={runConfirm}
            loading={confirmBusy}
            gradient={confirm?.danger ? ["#EF4444", "#DC2626"] : ["#4F46E5", "#7C3AED"]}
          />
        </>
      }
    >
      <Text style={styles.confirmText}>{confirm?.message}</Text>
      {confirm?.warning ? <Text style={[styles.confirmText, { color: "#DC2626", fontWeight: "700" }]}>{confirm.warning}</Text> : null}
      {confirmError ? <Text style={styles.inlineError}>{confirmError}</Text> : null}
    </Dialog>
  );

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: 12, paddingBottom: insets.bottom + 150 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadAll("refresh")} tintColor="#4F46E5" colors={["#4F46E5"]} />}
      >
        <View style={styles.gutter}>
          {renderBanners()}
          {renderHero()}
          {renderQuickActions()}
        </View>
        {renderTabBar()}
        <View style={[styles.gutter, { paddingTop: 14 }]}>{renderTabContent()}</View>
      </ScrollView>

      {renderProfileSheet()}
      {renderModeratorSheet()}
      {renderRightsSheet()}
      {renderHistorySheet()}
      {renderRejectRequestDialog()}
      {renderClassRejectDialog()}
      {renderConfirmDialog()}
    </View>
  );
};

// ─── Styles ──────────────────────────────────────────────────────────────────

const createStyles = (c: ReturnType<typeof useThemeColors>, isDark: boolean) => {
  const card = c.surface;
  const cardAlt = isDark ? "#172033" : "#F8FAFF";
  const input = isDark ? "#0F172A" : "#F8FAFC";
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    gutter: { paddingHorizontal: 16 },
    disabled: { opacity: 0.4 },

    // Banners
    banner: { flexDirection: "row", alignItems: "flex-start", gap: 8, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 12 },
    bannerText: { flex: 1, fontSize: 12 },
    bannerSuccess: { backgroundColor: isDark ? "rgba(34,197,94,0.12)" : "#F0FDF4", borderColor: isDark ? "rgba(34,197,94,0.35)" : "#BBF7D0" },
    bannerError: { backgroundColor: isDark ? "rgba(239,68,68,0.12)" : "#FEF2F2", borderColor: isDark ? "rgba(239,68,68,0.35)" : "#FECACA" },

    // Hero
    hero: { borderRadius: 18, padding: 14, overflow: "hidden", marginBottom: 12 },
    heroBubble: { position: "absolute", top: -32, right: -32, width: 128, height: 128, borderRadius: 64, backgroundColor: "#FFFFFF", opacity: 0.1 },
    heroTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 12 },
    heroBack: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 10,
      backgroundColor: "rgba(255,255,255,0.15)",
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.3)",
    },
    heroBackText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
    heroDelete: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 10,
      backgroundColor: "#DC2626",
      borderWidth: 2,
      borderColor: "#B91C1C",
    },
    heroIdentity: { flexDirection: "row", alignItems: "flex-start", gap: 12, marginBottom: 12 },
    heroIcon: {
      width: 42,
      height: 42,
      borderRadius: 14,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "rgba(255,255,255,0.2)",
      borderWidth: 2,
      borderColor: "rgba(255,255,255,0.35)",
    },
    heroTitle: { color: "#FFFFFF", fontSize: 17, fontWeight: "800", lineHeight: 22 },
    heroBadges: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
    heroMeta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 4, marginTop: 8 },
    heroMetaItem: { flexDirection: "row", alignItems: "center", gap: 4, maxWidth: "100%" },
    heroMetaText: { color: "#DBEAFE", fontSize: 12 },
    capacityWarning: {
      flexDirection: "row", alignItems: "flex-start", gap: 8, marginBottom: 14, padding: 12,
      borderRadius: 12, backgroundColor: "#FEF3C7", borderWidth: 1, borderColor: "#FCD34D",
    },
    capacityWarningText: { flex: 1, color: "#92400E", fontSize: 12, lineHeight: 17 },
    heroActions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 },
    heroBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 10, borderWidth: 1 },
    heroBtnGhost: { backgroundColor: "rgba(255,255,255,0.12)", borderColor: "rgba(255,255,255,0.25)" },
    heroBtnSuccess: { backgroundColor: "#16A34A", borderColor: "#15803D" },
    heroBtnDanger: { backgroundColor: "#DC2626", borderColor: "#B91C1C" },
    heroBtnDangerSoft: { backgroundColor: "rgba(239,68,68,0.2)", borderColor: "rgba(239,68,68,0.35)" },
    heroBtnText: { fontSize: 12, fontWeight: "700" },

    // Tags
    tag: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, alignSelf: "flex-start", maxWidth: "100%" },
    tagText: { fontSize: 11, fontWeight: "700", flexShrink: 1 },

    // Cards
    card: {
      backgroundColor: card,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 16,
      marginBottom: 14,
      overflow: "hidden",
      shadowColor: "#000",
      shadowOpacity: isDark ? 0 : 0.04,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 2 },
      elevation: isDark ? 0 : 1,
    },
    cardHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
      backgroundColor: cardAlt,
    },
    cardHeaderTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    cardHeaderTitle: { fontSize: 11, fontWeight: "800", color: c.textMuted, letterSpacing: 0.6, flexShrink: 1 },
    cardHeaderSub: { fontSize: 11, color: c.textLight, marginTop: 2 },
    cardBody: { paddingHorizontal: 14, paddingVertical: 12 },
    listTitle: { fontSize: 14, fontWeight: "800", color: c.text },

    infoRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10, paddingVertical: 5 },
    infoLabel: { fontSize: 12, color: c.textLight, fontWeight: "500", flexShrink: 0, maxWidth: "45%" },
    infoValueWrap: { flex: 1, alignItems: "flex-end" },
    infoValue: { fontSize: 13, color: c.text, fontWeight: "500", textAlign: "right" },
    codeRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    code: {
      fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
      fontSize: 13,
      fontWeight: "800",
      color: isDark ? "#A5B4FC" : "#4338CA",
      backgroundColor: isDark ? "rgba(99,102,241,0.18)" : "#EEF2FF",
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 6,
      overflow: "hidden",
    },
    mutedText: { fontSize: 13, color: c.textLight },

    // Moderator
    modRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    linkRow: { flexDirection: "row", gap: 18, marginTop: 12 },
    linkBtn: { flexDirection: "row", alignItems: "center", gap: 6 },
    linkText: { fontSize: 13, fontWeight: "700" },

    // Quick actions
    quickCard: { padding: 14 },
    quickTitle: { fontSize: 11, fontWeight: "800", color: c.textMuted, letterSpacing: 0.8, marginBottom: 10 },
    quickGrid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -4 },
    quickItem: { width: "50%", padding: 4 },
    quickBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 11, paddingHorizontal: 8, borderRadius: 12 },
    quickBtnText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700", flexShrink: 1 },

    // Tab bar
    tabBar: { backgroundColor: card, borderTopWidth: 1, borderBottomWidth: 1, borderColor: c.border },
    tabBarContent: { paddingHorizontal: 12 },
    tab: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 12, paddingHorizontal: 12, borderBottomWidth: 2, borderBottomColor: "transparent" },
    tabActive: { borderBottomColor: "#4F46E5" },
    tabText: { fontSize: 13, fontWeight: "600", color: c.textMuted },
    tabTextActive: { color: isDark ? "#A5B4FC" : "#4338CA" },

    // Lists
    filterRow: { flexDirection: "row", paddingHorizontal: 14, paddingTop: 10 },
    selectPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: input,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    selectPillText: { fontSize: 12, color: c.text, fontWeight: "600" },
    sheetOption: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: c.border },
    sheetOptionText: { fontSize: 14, color: c.text },
    sheetOptionTextActive: { color: "#4F46E5", fontWeight: "700" },

    userCard: { borderWidth: 1, borderColor: c.border, borderRadius: 14, padding: 12, marginBottom: 10, backgroundColor: isDark ? "#1A2436" : "#FFFFFF" },
    userHead: { flexDirection: "row", alignItems: "center", gap: 10 },
    avatar: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
    avatarText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
    userName: { fontSize: 14, fontWeight: "700", color: c.text },
    youText: { fontSize: 11, fontWeight: "600", color: c.textLight },
    userSub: { fontSize: 12, color: c.textMuted, marginTop: 1 },
    userGrid: { marginTop: 8, paddingTop: 6, borderTopWidth: 1, borderTopColor: c.border },
    switchRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: c.border },
    // Effective rights (chips) on a member card / in the details / in the rights sheet
    rightsRow: { marginTop: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: c.border, gap: 6 },
    rightsLabel: { fontSize: 11, fontWeight: "800", color: c.textMuted, letterSpacing: 0.4, textTransform: "uppercase" },
    rightsChips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    rightsCurrent: { marginTop: 12, gap: 6 },
    rightsBox: { gap: 4 },
    rightSwitchRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      backgroundColor: cardAlt,
      paddingHorizontal: 12,
      paddingVertical: 10,
      marginTop: 8,
    },
    rightSwitchIcon: { width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center" },
    rightsWarn: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      marginTop: 10,
      padding: 10,
      borderRadius: 10,
      backgroundColor: isDark ? "rgba(245,158,11,0.15)" : "#FFFBEB",
      borderWidth: 1,
      borderColor: isDark ? "rgba(245,158,11,0.35)" : "#FDE68A",
    },
    rightsWarnText: { flex: 1, fontSize: 12, lineHeight: 17 },
    profileRights: { paddingTop: 12, gap: 6 },
    actIndigo: { backgroundColor: isDark ? "rgba(99,102,241,0.18)" : "#EEF2FF", borderColor: isDark ? "rgba(99,102,241,0.4)" : "#C7D2FE" },
    switchLabel: { fontSize: 13, fontWeight: "600", color: c.text },
    switchHint: { fontSize: 11, color: c.textLight, marginTop: 2 },
    userActions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
    actBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: 9,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: input,
    },
    actPrimary: { backgroundColor: "#4F46E5", borderColor: "#4F46E5" },
    actDanger: { backgroundColor: isDark ? "rgba(239,68,68,0.12)" : "#FEF2F2", borderColor: isDark ? "rgba(239,68,68,0.35)" : "#FECACA" },
    actDangerSolid: { backgroundColor: "#DC2626", borderColor: "#DC2626" },
    actText: { fontSize: 12, fontWeight: "700", color: c.textMuted },
    empty: { alignItems: "center", paddingVertical: 28, gap: 10 },
    emptyText: { fontSize: 13, color: c.textLight, textAlign: "center" },

    pager: { marginTop: 6, gap: 8, alignItems: "center" },
    pageInfo: { fontSize: 12, color: c.textMuted },
    pageBtns: { flexDirection: "row", alignItems: "center", gap: 4 },
    pageBtn: { width: 28, height: 28, borderRadius: 8, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
    pageNum: { width: 28, height: 28, borderRadius: 8, alignItems: "center", justifyContent: "center" },
    pageNumIdle: { borderWidth: 1, borderColor: c.border },
    pageNumText: { fontSize: 12, fontWeight: "600", color: c.text },
    pageEllipsis: { paddingHorizontal: 2, fontSize: 12, color: c.textMuted },

    // Majeur box
    majeurBox: { borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 14 },
    majeurTitleRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 },
    majeurTitle: { fontSize: 13, fontWeight: "700", flex: 1 },

    // Search
    searchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    searchInputWrap: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: input,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingHorizontal: 12,
    },
    searchInput: { flex: 1, paddingVertical: Platform.OS === "ios" ? 11 : 8, fontSize: 14, color: c.text },
    resultRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      padding: 10,
      marginTop: 8,
      backgroundColor: card,
    },
    resultRowSelected: { borderColor: "#818CF8", backgroundColor: isDark ? "rgba(99,102,241,0.15)" : "#EEF2FF" },
    selectedBox: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.border, gap: 4 },
    sheetFooter: { flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: 8, marginTop: 14 },
    fieldLabel: { fontSize: 13, fontWeight: "700", color: c.text, marginBottom: 8 },
    inlineError: { fontSize: 12, color: "#EF4444", marginTop: 8 },
    inlineLoading: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
    sectionState: { alignItems: "center", justifyContent: "center", paddingVertical: 28, paddingHorizontal: 16, gap: 10 },
    sectionStateText: { fontSize: 13, color: c.textMuted, textAlign: "center" },
    retryBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: c.primary,
      borderRadius: 10,
      paddingHorizontal: 16,
      paddingVertical: 9,
      marginTop: 4,
    },
    retryText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
    heroSkel: { backgroundColor: "rgba(255,255,255,0.28)" },
    heroLoadingRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14 },

    // History
    historyItem: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.border },
    historyHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
    historyTitle: { fontSize: 14, fontWeight: "700", color: c.text, flex: 1 },
    historyLine: { fontSize: 13, color: c.text, marginTop: 6 },

    // Modules
    moduleToolbar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, paddingHorizontal: 14, paddingTop: 10 },
    moduleBtns: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
    smallOutline: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: c.border },
    smallOutlineText: { fontSize: 12, fontWeight: "600", color: c.text },
    smallSolid: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
    smallSolidText: { fontSize: 12, fontWeight: "700", color: "#FFFFFF" },
    moduleItem: { borderWidth: 1, borderColor: c.border, borderRadius: 14, padding: 12, marginBottom: 10 },
    moduleHead: { flexDirection: "row", alignItems: "center", gap: 10 },
    moduleIcon: { width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center" },
    moduleTitle: { flex: 1, fontSize: 14, fontWeight: "700", color: c.text },
    moduleMeta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 8 },
    metaItem: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
    metaText: { fontSize: 12, color: c.textMuted, flexShrink: 1 },

    // Profile sheet
    profileHead: { flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: c.border },
    avatarLg: { width: 54, height: 54, borderRadius: 27, alignItems: "center", justifyContent: "center" },
    avatarLgText: { color: "#FFFFFF", fontSize: 18, fontWeight: "800" },
    profileName: { fontSize: 17, fontWeight: "800", color: c.text },
    profileBody: { paddingTop: 8 },

    // Dialogs
    overlay: { flex: 1, backgroundColor: "rgba(15,23,42,0.55)", justifyContent: "center", padding: 16 },
    dialog: { backgroundColor: card, borderRadius: 18, overflow: "hidden", maxHeight: "90%", ...shadow.hero },
    dialogHeader: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: c.border },
    dialogIcon: { width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center" },
    dialogTitle: { fontSize: 15, fontWeight: "800", color: c.text },
    dialogSub: { fontSize: 12, color: c.textMuted, marginTop: 1 },
    dialogBody: { padding: 16 },
    dialogFooter: {
      flexDirection: "row",
      justifyContent: "flex-end",
      flexWrap: "wrap",
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderTopWidth: 1,
      borderTopColor: c.border,
      backgroundColor: cardAlt,
    },
    confirmText: { fontSize: 14, color: c.text, lineHeight: 20, marginBottom: 10 },
    input: {
      backgroundColor: input,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 14,
      color: c.text,
    },
    textarea: { height: 96, textAlignVertical: "top" },
    cancelBtn: { paddingHorizontal: 16, paddingVertical: 11, borderRadius: 12, borderWidth: 1, borderColor: c.border, justifyContent: "center" },
    cancelText: { fontSize: 13, color: c.text, fontWeight: "600" },
    primaryBtn: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 12 },
    primaryText: { color: "#FFFFFF", fontWeight: "700", fontSize: 13 },
    outlineBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingVertical: 11,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: card,
    },
    outlineBtnText: { fontSize: 14, fontWeight: "600", color: c.text },
  });
};

export default ClassDetails;
