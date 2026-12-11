import { exerciseProgrammerService, participationService } from '../services/api';
import { ClassEntity, ExerciseProgramme, Participation, Question, Reponse } from '../types';
import type { TranslationKey } from '../i18n';
import { serverDateMs } from './dates';
import { programmeCoursId, programmeCoursTitre } from '../services/api/learningService';

export interface DevoirItem {
  programme: ExerciseProgramme;
  participation: Participation | null;
  etat?: string;
  isSubmitted: boolean;
  isGraded: boolean;
  isPending: boolean;
  overdue: boolean;
  /** Effective snapshot/exercise id for loading questions (respects accepted updates). */
  effectiveExerciseId?: string;
  /** True when the professor published an update for unsubmitted students. */
  hasUpdate: boolean;
  /**
   * Evaluation without any online question (done on paper): nothing to start or hand in — the
   * teacher types the mark directly ("Évaluation notée par votre professeur").
   */
  noQuestions: boolean;
  /** Class the exercise was found in (first one when diffused to several). */
  classeId?: string;
  classeNom?: string;
  /** Course the programmed exercise belongs to (every one has a course; legacy rows without one are ignored). */
  coursId: string | null;
  coursTitre: string | null;
}

/** Route params of the full-screen attempt page (RootNavigator "ExerciseAttempt"). */
export interface ExerciseAttemptParams {
  exerciseProgrammerId: string;
  exerciseId?: string;
  pendingExerciseId?: string;
  title?: string;
  description?: string;
  /** True when a participation record already exists (web: `existingParticipation`) → PUT instead of POST. */
  hasParticipation?: boolean;
  /** Parent answering for a minor child (no account of their own): the child's id + name. */
  learnerId?: string;
  learnerName?: string;
}

/** Route params of the read-only copy/result page (RootNavigator "ExerciseResult"). */
export interface ExerciseResultParams {
  exerciseProgrammerId: string;
  exerciseId?: string;
  title?: string;
  /** Whose copy: the student himself, or the parent's selected child. */
  userId: string;
  etat?: string;
  note?: string;
  appreciation?: string;
  deadline?: string;
  /** Paper evaluation (no online question): only the teacher's mark and appreciation are shown. */
  noQuestions?: boolean;
}

/** An attachment embedded in a question (QuestionReponseResponseDTO.medias), presigned URL included. */
export interface QuestionMedia {
  id?: string;
  fileName?: string;
  filePath?: string;
  contentType?: string;
  mediaType?: string;
  presignedUrl?: string | null;
}

export const questionMedias = (q: Question): QuestionMedia[] => (Array.isArray(q.medias) ? q.medias : []);

export const isImageMedia = (m: QuestionMedia) => m.mediaType === 'IMAGE' || (m.contentType ?? '').startsWith('image/');

/** SOUMIS / EN_ATTENTE_CORRECTION / CORRIGE / VALIDE — EN_COURS (opened, not sent) is still "to do". */
export const isSubmittedEtat = (etat?: string | null) =>
  etat === 'SOUMIS' || etat === 'EN_ATTENTE_CORRECTION' || etat === 'CORRIGE' || etat === 'VALIDE';
export const isGradedEtat = (etat?: string | null) => etat === 'CORRIGE' || etat === 'VALIDE';

const PARTICIPATION_ETATS = ['EN_COURS', 'SOUMIS', 'EN_ATTENTE_CORRECTION', 'CORRIGE', 'VALIDE'];

/**
 * True when the programmed exercise is KNOWN to have no question: the programme carries its
 * question list (`questions`, always sent by /exercises-programmer) or a counter (`nbQuestions`,
 * course endpoint). Unknown (neither field) counts as "has questions".
 */
export const hasNoQuestions = (programme: Pick<ExerciseProgramme, 'questions'> & { nbQuestions?: unknown }): boolean => {
  if (Array.isArray(programme.questions)) return programme.questions.length === 0;
  return typeof programme.nbQuestions === 'number' && programme.nbQuestions === 0;
};

/** Status flags of one learner on one programmed exercise. */
export const buildDevoirItem = (
  programme: ExerciseProgramme,
  participation: Participation | null,
  classe?: { id?: string; nom?: string } | null
): DevoirItem => {
  // The course endpoint may return the learner's status inline (statut / etatSoumission / note).
  const rawInline = (programme.etatSoumission ?? programme.statut) as string | undefined;
  // Only real participation states count (a "to do" status means no participation yet).
  const inlineEtat = rawInline && PARTICIPATION_ETATS.includes(rawInline) ? rawInline : undefined;
  const etat = participation?.etatSoumission ?? inlineEtat ?? undefined;
  const effective: Participation | null =
    participation ?? (inlineEtat ? { etatSoumission: inlineEtat, note: programme.note != null ? String(programme.note) : undefined } : null);
  const isSubmitted = isSubmittedEtat(etat);
  const isGraded = isGradedEtat(etat);
  const isPending = etat === 'EN_ATTENTE_CORRECTION';
  const noQuestions = hasNoQuestions(programme);
  // A paper evaluation has nothing to hand in online: it is never "late" for the learner.
  const overdue =
    !isSubmitted && !noQuestions && !!programme.dateFinExoEffectif && serverDateMs(programme.dateFinExoEffectif, NaN) < Date.now();
  const effectiveExerciseId = effective?.exerciseSnapshotId || programme.exerciseId;
  const hasUpdate =
    !isSubmitted &&
    !overdue &&
    !noQuestions &&
    !!programme.pendingExerciseId &&
    String(effectiveExerciseId || '') !== String(programme.pendingExerciseId);
  return {
    programme,
    participation: effective,
    etat,
    isSubmitted,
    isGraded,
    isPending,
    overdue,
    effectiveExerciseId,
    hasUpdate,
    noQuestions,
    classeId: classe?.id,
    classeNom: classe?.nom,
    coursId: programmeCoursId(programme),
    coursTitre: programmeCoursTitre(programme),
  };
};

/** Not yet submitted first, then by due date ascending. */
export const sortDevoirs = (items: DevoirItem[]) =>
  [...items].sort((a, b) => {
    if (a.isSubmitted !== b.isSubmitted) return a.isSubmitted ? 1 : -1;
    return serverDateMs(a.programme.dateFinExoEffectif, 0) - serverDateMs(b.programme.dateFinExoEffectif, 0);
  });

/**
 * The student's (or a parent-viewed child's) homework list — mirrors web's
 * StudentDevoirsContent.jsx: for each of the user's classes, fetch that
 * class's programmed exercises, keep only `typeAssignation === "DEVOIR"`
 * ones (deduplicated, with an exerciseId), and attach the user's own
 * participation (keyed by exerciseProgrammerId) to compute status, overdue
 * flag and grade. Each item keeps its class and course (for grouping);
 * legacy rows without a course are ignored.
 * `includeExercises` also keeps the auto-corrected EXERCICE ones.
 * Throws when every class request failed (so the screen can offer a retry).
 */
export const loadDevoirs = async (
  userId: string,
  classes: ClassEntity[],
  options: { includeExercises?: boolean } = {}
): Promise<DevoirItem[]> => {
  let failures = 0;
  let lastError: unknown = null;
  const perClass = await Promise.all(
    classes.map((c) =>
      exerciseProgrammerService.getByClasse(c.id).catch((e) => {
        failures += 1;
        lastError = e;
        return [] as ExerciseProgramme[];
      })
    )
  );
  if (classes.length > 0 && failures === classes.length) {
    throw lastError instanceof Error ? lastError : new Error('load failed');
  }
  const seen = new Set<string>();
  const found: { ep: ExerciseProgramme; classe: ClassEntity }[] = [];
  perClass.forEach((list, i) => {
    (list ?? []).forEach((ep) => {
      if (!ep || seen.has(ep.id)) return;
      if (!options.includeExercises && ep.typeAssignation !== 'DEVOIR') return;
      // Every programmed exercise belongs to a course: legacy rows without one are ignored.
      if (!programmeCoursId(ep)) return;
      seen.add(ep.id);
      // Web skips records without exerciseId (questions can't be resolved).
      if (!ep.exerciseId) return;
      found.push({ ep, classe: classes[i] });
    });
  });

  const participations = await participationService.getByUser(userId).catch(() => [] as Participation[]);
  const byProgrammeId = new Map(participations.map((p) => [p.exerciseProgrammerId, p]));

  const items: DevoirItem[] = found.map(({ ep, classe }) => {
    // Own participation: from /participations-exercises/utilisateur, else the one embedded in the programme (web's source).
    const participation = byProgrammeId.get(ep.id) ?? (ep.participations ?? []).find((p) => p.utilisateurId === userId) ?? null;
    return buildDevoirItem(ep, participation, classe);
  });

  return sortDevoirs(items);
};

export const DEVOIR_STATUS_KEY: Record<string, TranslationKey> = {
  EN_COURS: 'devoirs.status.EN_COURS',
  SOUMIS: 'devoirs.status.SOUMIS',
  EN_ATTENTE_CORRECTION: 'devoirs.status.EN_ATTENTE_CORRECTION',
  CORRIGE: 'devoirs.status.CORRIGE',
  VALIDE: 'devoirs.status.VALIDE',
};

export const QUESTION_TYPE_KEY: Record<string, TranslationKey> = {
  QCM: 'devoirs.types.QCM',
  VRAI_FAUX: 'devoirs.types.VRAI_FAUX',
  REPONSE_COURTE: 'devoirs.types.REPONSE_COURTE',
  REPONSE_LONGUE: 'devoirs.types.REPONSE_LONGUE',
  DEVELOPPEMENT: 'devoirs.types.DEVELOPPEMENT',
  TROU: 'devoirs.types.TROU',
  ASSOCIATION: 'devoirs.types.ASSOCIATION',
  CLASSEMENT: 'devoirs.types.CLASSEMENT',
};

/** Choices in display order (web sorts by ordreAffichage). */
export const sortedChoices = (q: Question) =>
  [...(q.choixReponses ?? [])].sort((a, b) => (a.ordreAffichage ?? 0) - (b.ordreAffichage ?? 0));

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Text to show for a stored answer. Choice questions may hold the choice id
 * (older submissions): it is resolved to the choice text, and a technical id
 * that no longer matches any choice is never shown as-is.
 */
export const answerDisplayText = (q: Question, raw?: string | null): string => {
  const value = raw == null ? '' : String(raw);
  if (!value) return '';
  const choice = (q.choixReponses ?? []).find((c) => c.id === value);
  if (choice?.texte) return choice.texte;
  return UUID_RE.test(value.trim()) ? '—' : value;
};

/**
 * Expected answer of a question for the grading screens: the correct choice(s); for gap-fill /
 * ordering / matching questions (no "correct" flag) every expected item in order; else the model answer.
 */
export const expectedAnswerText = (q: Question): string | null => {
  const choices = sortedChoices(q).filter((c) => !!c.texte?.trim());
  const correct = choices.filter((c) => c.estCorrect);
  if (correct.length > 0) return correct.map((c) => c.texte).join(' / ');
  if (choices.length > 0 && ['TROU', 'CLASSEMENT', 'ASSOCIATION'].includes(q.typeQuestion || '')) {
    return choices.map((c) => c.texte).join(q.typeQuestion === 'CLASSEMENT' ? ' → ' : ', ');
  }
  return q.reponse?.trim() ? q.reponse : null;
};

/** Separator of an ordering (CLASSEMENT) answer: the item texts in the learner's order (same format on web). */
export const ORDER_SEPARATOR = ' → ';

export const parseOrderAnswer = (value?: string | null): string[] =>
  value ? value.split(ORDER_SEPARATOR).map((x) => x.trim()).filter(Boolean) : [];

/**
 * Starting order shown to the learner for an ordering question: the items shuffled, never in the
 * correct order when there are at least two (the stored choices ARE the correct order).
 */
export const initialOrderAnswer = (q: Question): string => {
  const correct = sortedChoices(q).map((c) => c.texte).filter((x): x is string => !!x && !!x.trim());
  const items = [...correct];
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  if (items.length > 1 && items.every((x, i) => x === correct[i])) items.push(items.shift() as string);
  return items.join(ORDER_SEPARATOR);
};

/** "14", "14.5" — no trailing zeros. */
export const fmtPoints = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

/**
 * Points earned on one corrected question — same rule as the teacher's
 * grading screen: an explicit numeric note wins, otherwise full points for a
 * correct answer and 0 for an incorrect one; null while not corrected.
 */
export const questionEarned = (q: Question, r?: Reponse | null): number | null => {
  if (!r) return null;
  const max = q.points || 1;
  const raw = r.note != null ? String(r.note).trim() : '';
  if (raw) {
    const n = parseFloat(raw.split('/')[0].replace(',', '.'));
    if (!Number.isNaN(n)) return Math.min(n, max);
  }
  if (r.estCorrecte === true) return max;
  if (r.estCorrecte === false) return 0;
  return null;
};
