import { serverDateMs } from './dates';

/**
 * Status of an event computed from its dates (the server's UTC instants) — same rule as the backend's
 * `EvenementStatut` (returned as `statut`): PLANIFIE before the start, EN_COURS between start and end,
 * PASSE after the end; ANNULE stays ANNULE. An event WITHOUT end date never ends by itself: once
 * started it stays EN_COURS ("En cours"), never PASSE ("Terminé"). Computed here too so a card
 * left on screen (or served from the feed cache) flips to "En cours"/"Terminé" on time. The stored
 * `etat` (always PLANIFIE at creation) is only a last resort when there is no start date.
 */
export const computeEventStatus = (
  e: { etat?: string | null; statut?: string | null; heureDebut?: string | null; heureFin?: string | null },
  now: number = Date.now()
): string | undefined => {
  if (e.etat === 'ANNULE' || e.statut === 'ANNULE') return 'ANNULE';
  const start = serverDateMs(e.heureDebut, NaN);
  if (Number.isNaN(start)) return e.statut || e.etat || undefined;
  if (now < start) return 'PLANIFIE';
  const end = serverDateMs(e.heureFin, NaN);
  if (!Number.isNaN(end) && end >= start) return now > end ? 'PASSE' : 'EN_COURS';
  // No (usable) end date: the event is never "terminé" by itself, it stays running once started.
  return 'EN_COURS';
};
