import { useCallback, useEffect, useMemo, useState } from 'react';
import { messageService } from '../services/messageService';
import { useAuthStore } from '../store/useAuthStore';
import { useSelectedChildStore } from '../store/useSelectedChildStore';
import { MessageContactClass } from '../types';

/**
 * Parent messaging follows the child selected in the header, like activities and courses:
 * only that child's classes are offered, and class conversations of the other children are hidden.
 * `classIds` is null when no scoping applies (not a parent, no child selected, or the server does
 * not say which child is in which class).
 */
export const useChildClassScope = () => {
  const isParent = useAuthStore((s) => s.role) === 'parent';
  const childId = useSelectedChildStore((s) => s.selectedChildId);
  const [classes, setClasses] = useState<MessageContactClass[] | null>(null);

  useEffect(() => {
    if (!isParent) return;
    let cancelled = false;
    messageService
      .getContactClasses()
      .then((list) => !cancelled && setClasses(list))
      .catch(() => !cancelled && setClasses(null));
    return () => {
      cancelled = true;
    };
  }, [isParent, childId]);

  const classIds = useMemo<Set<string> | null>(() => {
    if (!isParent || !childId || !classes) return null;
    if (!classes.some((c) => Array.isArray(c.eleveIds) && c.eleveIds.length > 0)) return null;
    return new Set(classes.filter((c) => (c.eleveIds ?? []).includes(childId)).map((c) => String(c.id)));
  }, [isParent, childId, classes]);

  /** Keeps the classes of the selected child. */
  const scopeClasses = useCallback(
    <T extends { id: string }>(list: T[]): T[] => (classIds ? list.filter((c) => classIds.has(String(c.id))) : list),
    [classIds]
  );

  /** Individual conversations always stay; class ones only when they concern the selected child's classes. */
  const inScope = useCallback(
    (c: { classeId?: string | null; classeIds?: string[] | null }): boolean => {
      if (!classIds) return true;
      const ids = c.classeIds && c.classeIds.length > 0 ? c.classeIds : c.classeId ? [c.classeId] : [];
      return ids.length === 0 || ids.some((id) => classIds.has(String(id)));
    },
    [classIds]
  );

  return { classIds, scopeClasses, inScope };
};
