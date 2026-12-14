import React, { useEffect, useState } from 'react';
import { useAuth } from './AuthContext.tsx';
import { PersonMemoriesPanel } from './PersonMemoriesPanel.tsx';
import type { FamilyMemberWithPerson } from '../types.ts';
import { getUserFamilyFs } from '../lib/firestore-repo.ts';

interface FamilyStoriesViewProps {
  members?: FamilyMemberWithPerson[];
  headerAction?: React.ReactNode;
}

export const FamilyStoriesView: React.FC<FamilyStoriesViewProps> = ({
  members: propMembers,
  headerAction,
}) => {
  const { currentUser, userOverview } = useAuth();
  const [loadedMembers, setLoadedMembers] = useState<FamilyMemberWithPerson[]>(propMembers || []);

  useEffect(() => {
    if (propMembers) {
      setLoadedMembers(propMembers);
      return;
    }
    if (!currentUser?.uid) return;
    let cancelled = false;
    getUserFamilyFs(currentUser.uid)
      .then((list) => {
        if (!cancelled) setLoadedMembers(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentUser?.uid, propMembers]);

  const selfDisplayName =
    userOverview?.person
      ? `${userOverview.person.firstName} ${userOverview.person.lastName}`.trim() || 'You'
      : 'You';

  return (
    <div className="mx-auto max-w-5xl px-3 py-3 sm:px-6 sm:py-8">
      <PersonMemoriesPanel
        variant="page"
        showPrompts
        members={loadedMembers}
        selfDisplayName={selfDisplayName}
        selfTreePersonId={userOverview?.person?.id}
        headerAction={headerAction}
      />
    </div>
  );
};
