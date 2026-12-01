import { apiClient, extractErrorMessage } from './client';
import { AccessRequest, ApiSuccess, AppRole, ClassEntity, ClassUser } from '../../types';
import { useAuthStore } from '../../store/useAuthStore';

/** Profile a class access request is made with (POST /acceder/demandes `profil`). */
export type AccessProfile = 'ELEVE' | 'PARENT' | 'PROFESSEUR';

/**
 * Profile matching the ACTIVE session role (the one shown in the header): a multi-profile account
 * that asks to join a class from its Élève profile becomes a student of that class, from its
 * Professeur profile a professor (publication rights on approval). Other roles have none.
 */
export const accessProfileForRole = (role: AppRole | null | undefined): AccessProfile | undefined => {
  if (role === 'student') return 'ELEVE';
  if (role === 'parent') return 'PARENT';
  if (role === 'professor' || role === 'tutor') return 'PROFESSEUR';
  return undefined;
};

/**
 * Class access-request workflow, ported from scholchat_front's
 * accederService.js. classService.ts already covers the subset the
 * Professor screens use (getClassAccessRequests/approve/reject/getClassUsers);
 * this is the full surface for Admin/class-management-depth screens.
 */
export const accederService = {
  demanderAcces: async (params: {
    utilisateurId: string;
    classeId: string;
    codeActivation: string;
    estParent?: boolean;
    eleveAssocieId?: string;
    /**
     * Profile of the request. Defaults to the active session profile when the request is the
     * logged-in user's own (the server reads the same profile from the JWT); a manager adding
     * someone else must name it explicitly.
     */
    profil?: AccessProfile;
  }): Promise<ApiSuccess> => {
    try {
      const { role, user } = useAuthStore.getState();
      const ownRequest = !!user?.userId && String(user.userId) === String(params.utilisateurId);
      const profil = params.profil ?? (params.estParent ? 'PARENT' : ownRequest ? accessProfileForRole(role) : undefined);
      await apiClient.post('/acceder/demandes', undefined, { params: { ...params, profil } });
      return { success: true };
    } catch (error) {
      throw new Error(extractErrorMessage(error, "Échec de la demande d'accès."));
    }
  },

  getRequestsForClass: async (classeId: string): Promise<AccessRequest[]> => {
    try {
      const { data } = await apiClient.get<AccessRequest[]>(`/acceder/classes/${classeId}/demandes`);
      return data;
    } catch (error) {
      throw new Error(extractErrorMessage(error, "Échec du chargement des demandes d'accès."));
    }
  },

  /** GET /acceder/utilisateurs/{id}/demandes — the user's own access requests (all states). */
  getMyRequests: async (utilisateurId: string): Promise<AccessRequest[]> => {
    try {
      const { data } = await apiClient.get<AccessRequest[]>(`/acceder/utilisateurs/${utilisateurId}/demandes`);
      return data;
    } catch (error) {
      throw new Error(extractErrorMessage(error, "Échec du chargement des demandes d'accès."));
    }
  },

  getRequestsForModerator: async (moderatorId: string): Promise<AccessRequest[]> => {
    try {
      const { data } = await apiClient.get<AccessRequest[]>(`/acceder/moderator/${moderatorId}/demandes`);
      return data;
    } catch (error) {
      throw new Error(extractErrorMessage(error, 'Échec du chargement des demandes.'));
    }
  },

  approveRequest: async (demandeId: string): Promise<ApiSuccess> => {
    try {
      await apiClient.post(`/acceder/demandes/${demandeId}/approve`);
      return { success: true };
    } catch (error) {
      throw new Error(extractErrorMessage(error, "Échec de l'approbation de la demande."));
    }
  },

  rejectRequest: async (demandeId: string, motifRejet: string): Promise<ApiSuccess> => {
    try {
      await apiClient.post(`/acceder/demandes/${demandeId}/reject`, undefined, { params: { motifRejet } });
      return { success: true };
    } catch (error) {
      throw new Error(extractErrorMessage(error, 'Échec du rejet de la demande.'));
    }
  },

  removeAccess: async (utilisateurId: string, classeId: string): Promise<ApiSuccess> => {
    try {
      await apiClient.delete(`/acceder/${utilisateurId}/${classeId}`);
      return { success: true };
    } catch (error) {
      throw new Error(extractErrorMessage(error, "Échec du retrait de l'accès."));
    }
  },

  getUsersWithAccess: async (classeId: string): Promise<ClassUser[]> => {
    try {
      const { data } = await apiClient.get<ClassUser[]>(`/acceder/classes/${classeId}/utilisateurs`);
      return data;
    } catch (error) {
      throw new Error(extractErrorMessage(error, 'Échec du chargement des membres.'));
    }
  },

  getUsersWithAccessForClasses: async (classeIds: string[]): Promise<ClassUser[]> => {
    try {
      const { data } = await apiClient.get<ClassUser[]>('/acceder/classes/utilisateurs', {
        params: { classeIds: classeIds.join(',') },
      });
      return data;
    } catch (error) {
      throw new Error(extractErrorMessage(error, 'Échec du chargement des membres.'));
    }
  },

  getAccessibleClasses: async (userId: string): Promise<ClassEntity[]> => {
    try {
      const { data } = await apiClient.get<ClassEntity[]>(`/acceder/utilisateurs/${userId}/classes`);
      return data;
    } catch (error) {
      throw new Error(extractErrorMessage(error, 'Échec du chargement des classes.'));
    }
  },
};
