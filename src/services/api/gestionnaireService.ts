import { apiClient, extractErrorMessage } from './client';
import { Gestionnaire } from '../../types';

export interface ExistingAccount {
  existe: boolean;
  id?: string;
  prenom?: string | null;
  nom?: string | null;
  email?: string | null;
  telephone?: string | null;
  adresse?: string | null;
  roles?: string[];
  dejaGestionnaire?: boolean;
}

/** /gestionnaires, ported from scholchat_front's GestionnaireService.js. */
export const gestionnaireService = {
  getAll: async (): Promise<Gestionnaire[]> => {
    try {
      const { data } = await apiClient.get<Gestionnaire[]>('/gestionnaires');
      return data;
    } catch (error) {
      throw new Error(extractErrorMessage(error, 'Échec du chargement des gestionnaires.'));
    }
  },

  getById: async (id: string): Promise<Gestionnaire> => {
    try {
      const { data } = await apiClient.get<Gestionnaire>(`/gestionnaires/${id}`);
      return data;
    } catch (error) {
      throw new Error(extractErrorMessage(error, 'Échec du chargement du gestionnaire.'));
    }
  },

  /**
   * Same two calls as web's GestionnairesManagement.jsx handleCreate:
   * 1. POST /utilisateurs { type: "gestionnaire", nom, prenom, email, telephone, adresse, etat: "ACTIVE" }
   * 2. best-effort POST /auth/registerPassword { email, passeAccess } (failure is ignored, like on web).
   */
  create: async (
    payload: { nom: string; prenom: string; email: string; telephone: string; adresse: string },
    password: string,
    /** The e-mail belongs to an existing account (confirmed by the admin): the role is added to it. */
    existing = false
  ): Promise<Record<string, unknown>> => {
    let created: Record<string, unknown>;
    try {
      const { data } = await apiClient.post('/utilisateurs', {
        type: 'gestionnaire',
        nom: payload.nom.trim(),
        prenom: payload.prenom.trim(),
        email: payload.email.trim(),
        // An existing account keeps its own phone number as stored.
        telephone: payload.telephone.trim() ? (existing ? payload.telephone.trim() : `+237${payload.telephone.trim()}`) : null,
        adresse: payload.adresse.trim() || null,
        etat: 'ACTIVE',
      });
      created = data;
    } catch (error) {
      throw new Error(extractErrorMessage(error, 'Erreur lors de la creation'));
    }
    // Never for an existing account: it would overwrite that person's password.
    if (existing) return created;
    try {
      await apiClient.post('/auth/registerPassword', { email: payload.email.trim(), passeAccess: password });
    } catch (pwErr) {
      console.warn('Could not set password:', pwErr);
    }
    return created;
  },

  /**
   * GET /utilisateurs/par-email (admin): is there already an account with this e-mail?
   * Returns null when the lookup is unavailable (older server, network) — creation then goes on as before.
   */
  findByEmail: async (email: string): Promise<ExistingAccount | null> => {
    try {
      const { data } = await apiClient.get('/utilisateurs/par-email', { params: { email: email.trim() } });
      if (!data || typeof data !== 'object') return null;
      return data as ExistingAccount;
    } catch {
      return null;
    }
  },

  remove: async (id: string): Promise<void> => {
    try {
      await apiClient.delete(`/utilisateurs/${id}`);
    } catch (error) {
      throw new Error(extractErrorMessage(error, 'Échec de la suppression du gestionnaire.'));
    }
  },
};

