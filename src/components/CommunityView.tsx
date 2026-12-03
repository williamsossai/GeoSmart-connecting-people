import React, { useState, useEffect } from 'react';
import { useAuth } from './AuthContext.tsx';
import {
  Compass,
  Plus,
  Pencil,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Tag,
} from 'lucide-react';
import { OverflowMenu } from './OverflowMenu.tsx';
import type {
  CommunityConnectionType,
  CommunityType,
  CommunityWithConnection,
} from '../types.ts';
import {
  addCommunityConnectionFs,
  getUserCommunitiesFs,
  removeCommunityConnectionFs,
  updateCommunityConnectionFs,
} from '../lib/firestore-repo.ts';
import {
  clearFormDraft,
  enqueueOfflineMutation,
  isLikelyNetworkFailure,
  loadFormDraft,
  OFFLINE_SYNC_COMPLETE_EVENT,
  saveFormDraft,
} from '../lib/offline-sync.ts';
import { useTranslation } from '../i18n/LanguageContext.tsx';

interface CommunityDraftData {
  name: string;
  communityType: CommunityType;
  connectionType: CommunityConnectionType;
  humanLabel: string;
  description: string;
  notes: string;
}

const COMMUNITY_DRAFT_KEY = 'add-community';

export const CommunityView: React.FC = () => {
  const { currentUser, refreshOverview } = useAuth();
  const { t } = useTranslation();
  const [communities, setCommunities] = useState<CommunityWithConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingCommunity, setEditingCommunity] = useState<CommunityWithConnection | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);

  // In-app Disconnect Confirmation Modal
  const [disconnectTarget, setDisconnectTarget] = useState<{ id: number; name: string } | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);

  // Form states
  const [name, setName] = useState('');
  const [communityType, setCommunityType] = useState<CommunityType>('hometown');
  const [connectionType, setConnectionType] = useState<CommunityConnectionType>('member');
  const [humanLabel, setHumanLabel] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const resetForm = () => {
    setEditingCommunity(null);
    setName('');
    setCommunityType('hometown');
    setConnectionType('member');
    setHumanLabel('');
    setDescription('');
    setNotes('');
    setErrorMsg(null);
    setDraftRestored(false);
  };

  const openAddModal = () => {
    resetForm();
    if (currentUser?.uid) {
      const saved = loadFormDraft<CommunityDraftData>(currentUser.uid, COMMUNITY_DRAFT_KEY);
      if (saved?.data) {
        setName(saved.data.name || '');
        setCommunityType(saved.data.communityType || 'hometown');
        setConnectionType(saved.data.connectionType || 'member');
        setHumanLabel(saved.data.humanLabel || '');
        setDescription(saved.data.description || '');
        setNotes(saved.data.notes || '');
        setDraftRestored(true);
      }
    }
    setShowAddModal(true);
  };

  const openEditModal = (community: CommunityWithConnection) => {
    setEditingCommunity(community);
    setName(community.name || '');
    setCommunityType(community.communityType || 'hometown');
    setConnectionType(community.connectionType || 'member');
    setHumanLabel(community.humanLabel || '');
    setDescription(community.description || '');
    setNotes(community.notes || '');
    setErrorMsg(null);
    setDraftRestored(false);
    setShowAddModal(true);
  };

  const fetchCommunities = async () => {
    if (!currentUser?.uid) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await getUserCommunitiesFs(currentUser.uid);
      setCommunities(data);
    } catch (err: any) {
      console.error('Failed to load communities:', err);
      setLoadError(err?.message || 'Could not load your communities right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCommunities();
  }, [currentUser?.uid]);

  useEffect(() => {
    const onSyncComplete = () => {
      void fetchCommunities();
      void refreshOverview();
    };
    window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSyncComplete);
    return () => window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSyncComplete);
  }, [currentUser?.uid]);

  useEffect(() => {
    if (!showAddModal || editingCommunity || !currentUser?.uid) return;
    const hasContent = Boolean(name.trim() || humanLabel.trim() || description.trim() || notes.trim());
    if (!hasContent) return;
    const timer = window.setTimeout(() => {
      saveFormDraft<CommunityDraftData>(currentUser.uid, COMMUNITY_DRAFT_KEY, {
        name,
        communityType,
        connectionType,
        humanLabel,
        description,
        notes,
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [showAddModal, editingCommunity, currentUser?.uid, name, communityType, connectionType, humanLabel, description, notes]);

  const handleSaveCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const payload = {
      name: name.trim(),
      communityType,
      connectionType,
      humanLabel: humanLabel.trim() || undefined,
      description: description.trim() || undefined,
      notes: notes.trim() || undefined,
    };

    if (!editingCommunity && typeof navigator !== 'undefined' && navigator.onLine === false) {
      try {
        await enqueueOfflineMutation(currentUser.uid, {
          kind: 'add_community',
          label: payload.name,
          data: payload,
        });
        clearFormDraft(currentUser.uid, COMMUNITY_DRAFT_KEY);
        setShowAddModal(false);
        resetForm();
        setSuccessMsg(t('community.savedOffline', { name: payload.name }));
        setTimeout(() => setSuccessMsg(null), 5000);
      } catch (queueErr: any) {
        setErrorMsg(queueErr?.message || 'Could not save community offline.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    try {
      if (editingCommunity) {
        await updateCommunityConnectionFs(currentUser.uid, editingCommunity.connectionId, payload);
      } else {
        await addCommunityConnectionFs(currentUser.uid, payload);
        clearFormDraft(currentUser.uid, COMMUNITY_DRAFT_KEY);
      }

      await fetchCommunities();
      await refreshOverview();
      setShowAddModal(false);
      setSuccessMsg(editingCommunity ? 'Community updated.' : 'Community connected.');
      resetForm();
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      console.error('Error saving community:', err);
      if (!editingCommunity && isLikelyNetworkFailure(err)) {
        await enqueueOfflineMutation(currentUser.uid, {
          kind: 'add_community',
          label: payload.name,
          data: payload,
        });
        clearFormDraft(currentUser.uid, COMMUNITY_DRAFT_KEY);
        setShowAddModal(false);
        resetForm();
        setSuccessMsg(t('community.savedOffline', { name: payload.name }));
        setTimeout(() => setSuccessMsg(null), 5000);
      } else {
        setErrorMsg(err?.message || `Failed to ${editingCommunity ? 'update' : 'add'} community connection.`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const executeRemove = async (connectionId: number, communityName: string) => {
    if (!currentUser?.uid) return;

    try {
      await removeCommunityConnectionFs(currentUser.uid, connectionId);
      await fetchCommunities();
      await refreshOverview();
      setSuccessMsg(`Disconnected from "${communityName}".`);
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      console.error('Error removing community:', err);
      setErrorMsg(err.message || 'Failed to remove community.');
      setTimeout(() => setErrorMsg(null), 4000);
    }
  };

  const handleRemove = (connectionId: number, communityName: string) => {
    setDisconnectTarget({ id: connectionId, name: communityName });
  };

  const formatType = (t: string) => {
    return t.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  };

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-10 space-y-4 sm:space-y-8">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 sm:items-center">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-3xl font-bold text-[#05224C] tracking-tight">
            {t('community.title')}
          </h1>
          <p className="hidden sm:block text-sm text-slate-500 mt-1">
            {t('community.subtitle')}
          </p>
        </div>

        <button
          onClick={openAddModal}
          className="inline-flex min-h-10 shrink-0 items-center space-x-1.5 px-3 sm:px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs sm:text-sm font-medium transition shadow-xs whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span className="sm:hidden">{t('community.addShort')}</span>
          <span className="hidden sm:inline">{t('community.addFull')}</span>
        </button>
      </div>

      {successMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center space-x-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && !showAddModal && !loadError && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-8 space-y-5 sm:space-y-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">{t('community.cardHeading')}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t('community.cardSubheading')}
            </p>
          </div>
          <span className="shrink-0 text-xs font-medium text-slate-500 tabular-nums">
            {communities.length} {communities.length === 1 ? 'community' : 'communities'}
          </span>
        </div>

        {loading ? (
          <div className="py-12 text-center text-slate-400 text-sm">{t('community.loading')}</div>
        ) : loadError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-center space-y-3">
            <AlertCircle className="w-7 h-7 text-red-600 mx-auto" />
            <p className="text-sm font-semibold text-red-900">{loadError}</p>
            <button
              type="button"
              onClick={() => void fetchCommunities()}
              className="min-h-10 rounded-lg bg-[#05224C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#07306b]"
            >
              {t('common.tryAgain')}
            </button>
          </div>
        ) : communities.length === 0 ? (
          <div className="py-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
              <Compass className="w-6 h-6" />
            </div>
            <p className="text-sm font-medium text-slate-700">{t('community.emptyTitle')}</p>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {t('community.emptyBody')}
            </p>
            <button
              onClick={openAddModal}
              className="inline-flex min-h-10 items-center space-x-2 px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#05224C] text-xs font-semibold transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('community.emptyCta')}</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {communities.map((c) => {
              const commName = c.name || (c as any).community?.name || 'Community';
              const commType = c.communityType || (c as any).community?.communityType || 'hometown';
              const commDesc = c.description || (c as any).community?.description;

              return (
                <div
                  key={c.connectionId}
                  className="p-5 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition flex flex-col justify-between space-y-4 shadow-2xs"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center space-x-2 min-w-0">
                        <div className="p-2 rounded-lg bg-sky-50 text-[#05224C] shrink-0">
                          <Compass className="w-4 h-4 text-sky-700" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-slate-900 leading-snug">
                            {commName}
                          </h3>
                          <span className="text-[11px] font-medium text-slate-500">
                            {formatType(commType)}
                          </span>
                        </div>
                      </div>
                      <OverflowMenu
                        label={`Options for ${commName}`}
                        items={[
                          {
                            id: 'edit-community',
                            label: 'Edit community',
                            icon: <Pencil className="w-4 h-4" />,
                            onClick: () => openEditModal(c),
                          },
                          {
                            id: 'delete-community',
                            label: 'Delete community',
                            icon: <Trash2 className="w-4 h-4" />,
                            destructive: true,
                            dividerBefore: true,
                            onClick: () => handleRemove(c.connectionId, commName),
                          },
                        ]}
                      />
                    </div>

                    {commDesc && (
                      <p className="text-xs text-slate-600 mt-3 leading-relaxed">
                        {commDesc}
                      </p>
                    )}

                    {c.notes && (
                      <p className="text-xs text-slate-500 italic mt-2 border-l-2 border-slate-200 pl-2">
                        "{c.notes}"
                      </p>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                    <div className="flex items-center space-x-1.5">
                      <Tag className="w-3 h-3 text-slate-400" />
                      <span className="capitalize font-medium text-[#05224C]">
                        {c.humanLabel || formatType(c.connectionType)}
                      </span>
                    </div>
                    <span className="text-slate-500">Private</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Community Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[90dvh]">
            <div className="bg-[#05224C] px-6 py-4 text-white flex items-center justify-between shrink-0">
              <h3 className="font-bold text-base">
                {editingCommunity ? t('community.modalEditTitle') : t('community.modalAddTitle')}
              </h3>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => {
                  setShowAddModal(false);
                  resetForm();
                }}
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 text-lg font-bold transition"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveCommunity} className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
              {draftRestored && !editingCommunity && (
                <div role="status" className="flex items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
                  <span>{t('connectivity.draftRestored')}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (currentUser?.uid) clearFormDraft(currentUser.uid, COMMUNITY_DRAFT_KEY);
                      resetForm();
                    }}
                    className="shrink-0 font-semibold text-[#05224C] underline"
                  >
                    Clear
                  </button>
                </div>
              )}
              {errorMsg && (
                <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  {t('community.nameLabel')}
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('community.namePlaceholder')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Community Type
                  </label>
                  <select
                    value={communityType}
                    onChange={(e) => setCommunityType(e.target.value as CommunityType)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none bg-white"
                  >
                    <option value="hometown">Hometown Community</option>
                    <option value="diaspora">Diaspora Community</option>
                    <option value="village">Village Community</option>
                    <option value="town">Town Community</option>
                    <option value="local">Local Community</option>
                    <option value="cultural_association">Cultural Association</option>
                    <option value="other">Other</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Your Connection
                  </label>
                  <select
                    value={connectionType}
                    onChange={(e) => setConnectionType(e.target.value as CommunityConnectionType)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none bg-white"
                  >
                    <option value="member">Member</option>
                    <option value="resident">Resident</option>
                    <option value="origin">Community of origin</option>
                    <option value="ancestral_connection">Ancestral connection</option>
                    <option value="family_connection">Family connection</option>
                    <option value="marriage_connection">Marriage connection</option>
                    <option value="professional">Professional</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  {t('community.customLabel')}
                </label>
                <input
                  type="text"
                  value={humanLabel}
                  onChange={(e) => setHumanLabel(e.target.value)}
                  placeholder={t('community.customPlaceholder')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  {t('community.descLabel')}
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t('community.descPlaceholder')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  {t('community.notesLabel')}
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={600}
                  placeholder={t('community.notesPlaceholder')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                />
                <p className="mt-1 text-[10px] text-slate-500">{t('community.notesPrivateHint')}</p>
              </div>

              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                {t('community.privacyNotice')}
              </p>

              <div className="pt-2 flex items-center justify-end space-x-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    resetForm();
                  }}
                  className="min-h-10 px-4 py-2 text-sm text-slate-600 hover:text-slate-900 font-medium"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-10 px-5 py-2 rounded-lg bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-medium transition disabled:opacity-60"
                >
                  {submitting
                    ? t('common.saving')
                    : editingCommunity
                    ? t('community.saveEdit')
                    : t('community.saveAdd')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* In-App Confirmation Modal for Disconnecting Community */}
      {disconnectTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-white rounded-2xl p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1.5">
              <h3 className="font-bold text-slate-900 text-base">{t('community.disconnectTitle')}</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {t('community.disconnectBody', { name: disconnectTarget.name })}
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={disconnecting}
                onClick={() => setDisconnectTarget(null)}
                className="flex-1 min-h-11 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={disconnecting}
                onClick={async () => {
                  setDisconnecting(true);
                  try {
                    await executeRemove(disconnectTarget.id, disconnectTarget.name);
                    setDisconnectTarget(null);
                  } finally {
                    setDisconnecting(false);
                  }
                }}
                className="flex-1 min-h-11 px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl transition disabled:opacity-50"
              >
                {disconnecting ? t('common.disconnecting') : t('common.disconnect')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
