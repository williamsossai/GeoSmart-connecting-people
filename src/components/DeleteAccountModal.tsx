import React, { useState } from 'react';
import { useAuth } from './AuthContext.tsx';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { deleteUserAccountFs } from '../lib/firestore-repo.ts';
import { auth } from '../lib/firebase.ts';

interface DeleteAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DeleteAccountModal: React.FC<DeleteAccountModalProps> = ({ isOpen, onClose }) => {
  const { currentUser, idToken, signOut } = useAuth();
  const [confirmWord, setConfirmWord] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleDelete = async () => {
    if (confirmWord !== 'DELETE' || !currentUser?.uid) return;
    setDeleting(true);
    setErrorMsg(null);

    try {
      const token = (await auth.currentUser?.getIdToken().catch(() => null)) || idToken;
      if (token && navigator.onLine) {
        await fetch('/api/profile/avatar', {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => undefined);
      }
      await deleteUserAccountFs(currentUser.uid);
      if (auth.currentUser) {
        await auth.currentUser.delete().catch(() => undefined);
      }
      await signOut();
      onClose();
    } catch (err) {
      console.error('Account deletion failed:', err);
      setErrorMsg('Failed to complete account deletion. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !deleting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-account-modal-title"
        className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-red-200 bg-white shadow-xl"
      >
        <div className="shrink-0 bg-red-600 px-5 sm:px-6 py-4 text-white flex items-center space-x-2">
          <AlertTriangle className="w-5 h-5 flex-shrink-0" />
          <h3 id="delete-account-modal-title" className="font-bold text-base">Permanently Delete Account</h3>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          <p className="text-sm text-slate-700 leading-relaxed">
            This will permanently remove your user profile, personal information, place
            connections, community ties, and family relationships from the database.
          </p>

          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
            <strong>Warning:</strong> This action cannot be reversed. You will immediately be signed out.
          </div>

          {errorMsg && (
            <p className="text-xs text-red-600 font-medium">{errorMsg}</p>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
              Type <span className="font-mono font-bold text-red-600">DELETE</span> to confirm:
            </label>
            <input
              type="text"
              value={confirmWord}
              onChange={(e) => setConfirmWord(e.target.value)}
              placeholder="DELETE"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:outline-none font-mono"
            />
          </div>

          <div className="pt-2 flex items-center justify-end space-x-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm text-slate-600 hover:text-slate-900 font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={confirmWord !== 'DELETE' || deleting}
              onClick={handleDelete}
              className="inline-flex items-center space-x-2 px-5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-semibold transition disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
              <span>{deleting ? 'Deleting...' : 'Permanently Delete'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
