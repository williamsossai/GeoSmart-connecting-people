import React, { useState } from 'react';
import { useAuth } from './AuthContext.tsx';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { collectUserWallMediaPathsFs, deleteUserAccountFs, getFamilyStoriesFs } from '../lib/firestore-repo.ts';
import { auth } from '../lib/firebase.ts';
import { clearOfflineUserData } from '../lib/offline-vault.ts';
import { useTranslation } from '../i18n/LanguageContext.tsx';

interface DeleteAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DeleteAccountModal: React.FC<DeleteAccountModalProps> = ({ isOpen, onClose }) => {
  const { currentUser, idToken, signOut } = useAuth();
  const { t } = useTranslation();
  const [confirmWord, setConfirmWord] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [statusStep, setStatusStep] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleDelete = async () => {
    if (confirmWord !== 'DELETE' || !currentUser?.uid) return;
    setDeleting(true);
    setErrorMsg(null);

    try {
      setStatusStep('Removing uploaded photos, voice notes, and profile picture…');
      const token = (await auth.currentUser?.getIdToken().catch(() => null)) || idToken;
      const [ownedStories, wallStoragePaths] = await Promise.all([
        getFamilyStoriesFs(currentUser.uid).catch(() => []),
        collectUserWallMediaPathsFs(currentUser.uid).catch(() => [] as string[]),
      ]);
      const storagePaths = Array.from(
        new Set([
          ...ownedStories.filter((s) => s.isOwner && s.storagePath).map((s) => s.storagePath!),
          ...wallStoragePaths,
        ]),
      );

      if (token && navigator.onLine) {
        await fetch('/api/account/media', {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ storagePaths }),
        }).catch(() => undefined);
      }

      setStatusStep('Erasing your family tree, places, stories, and shared links…');
      await deleteUserAccountFs(currentUser.uid);
      await clearOfflineUserData(currentUser.uid).catch(() => undefined);

      setStatusStep('Removing your sign-in account…');
      if (auth.currentUser) {
        await auth.currentUser.delete().catch(() => undefined);
      }
      await signOut();
      onClose();
    } catch (err) {
      console.error('Account deletion failed:', err);
      setErrorMsg('Could not finish deleting your account. Please try again.');
    } finally {
      setDeleting(false);
      setStatusStep(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-gs-text/45 flex items-center justify-center p-3 sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !deleting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-account-modal-title"
        className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl"
      >
        <div className="shrink-0 bg-gs-error-fg px-5 sm:px-6 py-4 text-gs-surface flex items-center space-x-2">
          <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <h3 id="delete-account-modal-title" className="font-bold text-base">
            {t('deleteAccount.title')}
          </h3>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          <p className="text-sm text-gs-text leading-relaxed">
            {t('deleteAccount.intro')}
          </p>

          <ul className="divide-y divide-gs-border border border-gs-border rounded-2xl bg-gs-bg text-xs text-gs-muted">
            <li className="px-3.5 py-2.5">
              <strong className="text-gs-text">Profile &amp; sign-in account:</strong> Your name, bio, traits, private catalog suggestions, origin summary, profile picture, and GeoSmart login.
            </li>
            <li className="px-3.5 py-2.5">
              <strong className="text-gs-text">Family tree &amp; relatives:</strong> Every person, date, note, and family relationship you recorded.
            </li>
            <li className="px-3.5 py-2.5">
              <strong className="text-gs-text">Stories, photos &amp; voice notes:</strong> All written stories plus every uploaded photo, voice recording, and video file.
            </li>
            <li className="px-3.5 py-2.5">
              <strong className="text-gs-text">Places, communities &amp; family groups:</strong> All place and community links, groups you created, and memberships in groups you joined.
            </li>
            <li className="px-3.5 py-2.5">
              <strong className="text-gs-text">Shared branches &amp; invitations:</strong> All active branch shares, granted permissions, pending invitation links, and shared memories stop working immediately.
            </li>
          </ul>

          <div className="p-3.5 bg-gs-error-bg border border-gs-error-fg/20 rounded-xl text-xs text-gs-error-fg leading-relaxed">
            <strong>This cannot be undone.</strong> If you want a copy of your records, download your data from <em>Account settings</em> first. Relatives you previously invited keep their own separate accounts, without access to your shared branches or stories.
          </div>

          {statusStep && (
            <p role="status" className="text-xs text-gs-muted font-medium">
              {statusStep}
            </p>
          )}

          {errorMsg && (
            <p role="alert" className="text-xs text-gs-error-fg font-medium">
              {errorMsg}
            </p>
          )}

          <div>
            <label
              htmlFor="delete-account-confirm-input"
              className="block text-xs font-semibold text-gs-text mb-1.5"
            >
              Type <span className="font-mono font-bold text-gs-error-fg">DELETE</span> to permanently erase your account
            </label>
            <input
              id="delete-account-confirm-input"
              type="text"
              value={confirmWord}
              disabled={deleting}
              onChange={(e) => setConfirmWord(e.target.value)}
              placeholder="DELETE"
              className="w-full min-h-11 px-3.5 py-2 text-sm bg-gs-field border border-gs-border rounded-xl text-gs-text focus:ring-2 focus:ring-gs-error-fg focus:outline-none font-mono"
            />
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={deleting}
              onClick={onClose}
              className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-sm text-gs-text hover:bg-gs-field font-semibold disabled:opacity-50"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              disabled={confirmWord !== 'DELETE' || deleting}
              onClick={handleDelete}
              className="inline-flex min-h-11 items-center space-x-2 px-5 py-2 rounded-full bg-gs-error-fg hover:opacity-95 text-gs-surface text-sm font-bold transition disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>{deleting ? t('common.deleting') : t('deleteAccount.button')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
