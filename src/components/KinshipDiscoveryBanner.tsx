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
  onClaimed: (feedbackMessage?: string) => void;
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

  const handleClaim = async (match: KinshipDiscoveryMatch) => {
    if (!currentUser?.uid) return;
    setBusyId(match.invitationId);
    setErrorNotice(null);

    try {
      await claimDiscoveredPersonFs(currentUser.uid, match.invitationId);
      const msg = `Connected! You now have ${formatPermissionLabel(match.permissionLevel)} access to "${match.branchLabel || 'Whole Family Tree'}" shared by ${match.discoveredByName}.`;
      setSuccessNotice(msg);
      await fetchDiscovery();
      onClaimed(msg);
      setTimeout(() => setSuccessNotice(null), 6000);
    } catch (err: any) {
      console.error('Failed to accept kinship invitation:', err);
      setErrorNotice("We couldn't accept that invitation right now. Check your connection and try again.");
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
      const msg = `Declined invitation from ${match.discoveredByName}.`;
      setSuccessNotice(msg);
      await fetchDiscovery();
      onClaimed(msg);
      setTimeout(() => setSuccessNotice(null), 4000);
    } catch (err: any) {
      console.error('Failed to decline kinship invitation:', err);
      setErrorNotice("We couldn't decline that invitation right now. Check your connection and try again.");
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
        <div role="status" className="p-3.5 rounded-xl bg-gs-success-bg border border-gs-border text-gs-success-fg text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-gs-success-fg shrink-0" aria-hidden="true" />
            <span className="font-medium">{successNotice}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={() => setSuccessNotice(null)}
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full text-gs-success-fg hover:bg-gs-surface/60 transition shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      {errorNotice && (
        <div role="alert" className="p-3.5 rounded-xl bg-gs-error-bg border border-gs-border text-gs-error-fg text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-gs-error-fg shrink-0" aria-hidden="true" />
            <span>{errorNotice}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setErrorNotice(null)}
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full text-gs-error-fg hover:bg-gs-surface/60 transition shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      {matches.map((match) => (
        <div
          key={match.invitationId}
          className="p-4 rounded-2xl bg-gs-green-tint border border-gs-border flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gs-green text-gs-surface flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-semibold text-gs-green">
                Branch Invitation · {match.branchLabel || 'Whole Family Tree'} · Permission: {formatPermissionLabel(match.permissionLevel)}
              </p>
              <h4 className="text-sm font-bold text-gs-text">
                {match.discoveredByName} invited you to join
              </h4>
              <p className="text-xs text-gs-muted max-w-xl">
                {describePermissionLevel(match.permissionLevel || 'view')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:self-center">
            <button
              type="button"
              onClick={() => handleDecline(match)}
              disabled={busyId === match.invitationId}
              className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field text-gs-text text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Decline</span>
            </button>
            <button
              type="button"
              onClick={() => handleClaim(match)}
              disabled={busyId === match.invitationId}
              className="min-h-11 px-4 py-2 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60 whitespace-nowrap"
            >
              <span>{busyId === match.invitationId ? 'Connecting...' : 'Accept & connect'}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
