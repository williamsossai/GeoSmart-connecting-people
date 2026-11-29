import React, { useState, useEffect } from 'react';
import { Sparkles, CheckCircle2, ArrowRight, AlertCircle, X } from 'lucide-react';
import type { KinshipDiscoveryMatch } from '../types.ts';
import { useAuth } from './AuthContext.tsx';
import {
  claimDiscoveredPersonFs,
  declineFamilyInvitationFs,
  getKinshipDiscoverySuggestionsFs,
} from '../lib/firestore-repo.ts';
import { describePermissionLevel, formatPermissionLabel } from '../lib/branch-sharing.ts';

interface KinshipDiscoveryBannerProps {
  idToken: string | null;
  onClaimed: () => void;
}

export const KinshipDiscoveryBanner: React.FC<KinshipDiscoveryBannerProps> = ({
  onClaimed,
}) => {
  const { currentUser } = useAuth();
  const [matches, setMatches] = useState<KinshipDiscoveryMatch[]>([]);
  const [, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const fetchDiscovery = async () => {
    if (!currentUser?.uid) return;
    setLoading(true);
    try {
      const data = await getKinshipDiscoverySuggestionsFs(currentUser.uid);
      setMatches(data.suggestions);
    } catch (err) {
      console.error('Error fetching discovery matches:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDiscovery();
  }, [currentUser?.uid]);

  const handleClaim = async (invitationId: number, relativeName: string) => {
    if (!currentUser?.uid) return;
    setBusyId(invitationId);
    setErrorNotice(null);

    try {
      await claimDiscoveredPersonFs(currentUser.uid, invitationId);
      setSuccessNotice(`Accepted! You are now connected to ${relativeName}'s family branch.`);
      await fetchDiscovery();
      onClaimed();
      setTimeout(() => setSuccessNotice(null), 5000);
    } catch (err: any) {
      setErrorNotice(err.message || 'Failed to accept invitation.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDecline = async (match: KinshipDiscoveryMatch) => {
    if (!currentUser?.uid) return;
    setBusyId(match.invitationId);
    setErrorNotice(null);
    try {
      await declineFamilyInvitationFs(currentUser.uid, {
        inviteId: match.inviteId,
        invitationNumericId: match.invitationId,
      });
      setSuccessNotice(`Declined invitation from ${match.discoveredByName}.`);
      await fetchDiscovery();
      onClaimed();
      setTimeout(() => setSuccessNotice(null), 4000);
    } catch (err: any) {
      setErrorNotice(err.message || 'Failed to decline invitation.');
    } finally {
      setBusyId(null);
    }
  };

  if (matches.length === 0 && !successNotice && !errorNotice) {
    return null;
  }

  return (
    <div className="space-y-3">
      {successNotice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            <span className="font-medium">{successNotice}</span>
          </div>
          <button type="button" onClick={() => setSuccessNotice(null)} className="text-emerald-700 hover:text-emerald-900 p-1">
            ✕
          </button>
        </div>
      )}

      {errorNotice && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0" />
            <span>{errorNotice}</span>
          </div>
          <button type="button" onClick={() => setErrorNotice(null)} className="text-red-700 hover:text-red-900 p-1">
            ✕
          </button>
        </div>
      )}

      {matches.map((match) => (
        <div
          key={match.invitationId}
          className="p-4 rounded-2xl bg-gradient-to-r from-sky-50 via-indigo-50 to-white border border-sky-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start space-x-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#05224C] text-white flex items-center justify-center flex-shrink-0 shadow-xs">
              <Sparkles className="w-5 h-5 text-amber-300" />
            </div>
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-[#05224C]">
                Branch Invitation · {match.branchLabel || 'Whole Family Tree'} · Permission: {formatPermissionLabel(match.permissionLevel)}
              </p>
              <h4 className="text-sm font-bold text-slate-900">
                {match.discoveredByName} invited you to join
              </h4>
              <p className="text-xs text-slate-600 max-w-xl">
                {describePermissionLevel(match.permissionLevel || 'view')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:self-center">
            <button
              type="button"
              onClick={() => handleDecline(match)}
              disabled={busyId === match.invitationId}
              className="min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60"
            >
              <X className="w-3.5 h-3.5" />
              <span>Decline</span>
            </button>
            <button
              type="button"
              onClick={() => handleClaim(match.invitationId, match.discoveredByName)}
              disabled={busyId === match.invitationId}
              className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold inline-flex items-center justify-center space-x-1.5 transition shadow-xs disabled:opacity-60 whitespace-nowrap"
            >
              <span>{busyId === match.invitationId ? 'Connecting...' : 'Accept & connect'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
