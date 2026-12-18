import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Users, X } from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import {
  cancelConnectionRequestFs,
  ignoreConnectionRequestFs,
  listMyConnectionLabelsFs,
  listMyConnectionRequestsFs,
  respondToConnectionRequestFs,
} from '../lib/firestore-repo.ts';
import { formatConnectionLabel } from '../lib/connection-labels.ts';
import type { ConnectionLabelType, ConnectionRequestRecord } from '../types.ts';
import type { PersonProfileTarget } from './PersonProfileView.tsx';

interface ConnectionRequestsViewProps {
  onOpenPerson?: (target: PersonProfileTarget) => void;
  onOpenDiscoverPeople?: () => void;
  onConnectionsChanged?: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'GM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const ConnectionRequestsView: React.FC<ConnectionRequestsViewProps> = ({
  onOpenPerson,
  onOpenDiscoverPeople,
  onConnectionsChanged,
}) => {
  const { currentUser } = useAuth();
  const [activeTab, setActiveTab] = useState<'received' | 'sent'>('received');
  const [incoming, setIncoming] = useState<ConnectionRequestRecord[]>([]);
  const [outgoing, setOutgoing] = useState<ConnectionRequestRecord[]>([]);
  const [labelsMap, setLabelsMap] = useState<Record<string, ConnectionLabelType>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );

  const loadRequests = useCallback(async () => {
    if (!currentUser?.uid) return;
    setLoading(true);
    try {
      const [reqs, labels] = await Promise.all([
        listMyConnectionRequestsFs(currentUser.uid),
        listMyConnectionLabelsFs(currentUser.uid),
      ]);
      setIncoming(reqs.incoming);
      setOutgoing(reqs.outgoing);
      setLabelsMap(labels);
    } catch {
      setFeedback({
        kind: 'error',
        text: "We couldn't load connection requests right now. Check your connection and try again.",
      });
    } finally {
      setLoading(false);
    }
  }, [currentUser?.uid]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const pendingIncoming = useMemo(
    () => incoming.filter((r) => r.status === 'pending'),
    [incoming],
  );
  const pendingOutgoing = useMemo(
    () => outgoing.filter((r) => r.status === 'pending'),
    [outgoing],
  );

  const handleAccept = async (req: ConnectionRequestRecord) => {
    if (!currentUser?.uid || busyId) return;
    setBusyId(req.id);
    setFeedback(null);
    try {
      await respondToConnectionRequestFs(currentUser.uid, req.id, 'accept');
      await loadRequests();
      onConnectionsChanged?.();
      setFeedback({ kind: 'success', text: `Connected with ${req.fromName}` });
    } catch {
      setFeedback({
        kind: 'error',
        text: "We couldn't accept that request right now. Check your connection and try again.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleIgnore = async (req: ConnectionRequestRecord) => {
    if (!currentUser?.uid || busyId) return;
    setBusyId(req.id);
    setFeedback(null);
    try {
      // Silent ignore: writes only to recipient's private ignoredConnectionRequests subcollection
      await ignoreConnectionRequestFs(currentUser.uid, req.id, req.fromUid);
      await loadRequests();
      onConnectionsChanged?.();
      setFeedback({ kind: 'success', text: 'Request ignored' });
    } catch {
      setFeedback({
        kind: 'error',
        text: "We couldn't ignore that request right now. Check your connection and try again.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelSent = async (req: ConnectionRequestRecord) => {
    if (!currentUser?.uid || busyId) return;
    setBusyId(req.id);
    setFeedback(null);
    try {
      await cancelConnectionRequestFs(currentUser.uid, req.id);
      await loadRequests();
      onConnectionsChanged?.();
      setFeedback({ kind: 'success', text: `Cancelled request to ${req.toName}` });
    } catch {
      setFeedback({
        kind: 'error',
        text: "We couldn't cancel that request right now. Check your connection and try again.",
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-4 py-3 pb-8">
      {/* Received / Sent segmented control */}
      <div
        role="tablist"
        aria-label="Connection requests"
        className="flex h-11 w-full gap-1 rounded-[22px] bg-gs-field p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'received'}
          aria-pressed={activeTab === 'received'}
          onClick={() => setActiveTab('received')}
          className={`flex-1 rounded-[18px] text-[14px] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
            activeTab === 'received'
              ? 'border border-gs-border bg-gs-surface font-bold text-gs-text'
              : 'bg-transparent font-medium text-gs-muted hover:text-gs-text'
          }`}
        >
          Received{pendingIncoming.length > 0 ? ` (${pendingIncoming.length})` : ''}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'sent'}
          aria-pressed={activeTab === 'sent'}
          onClick={() => setActiveTab('sent')}
          className={`flex-1 rounded-[18px] text-[14px] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
            activeTab === 'sent'
              ? 'border border-gs-border bg-gs-surface font-bold text-gs-text'
              : 'bg-transparent font-medium text-gs-muted hover:text-gs-text'
          }`}
        >
          Sent{pendingOutgoing.length > 0 ? ` (${pendingOutgoing.length})` : ''}
        </button>
      </div>

      {feedback && (
        <div
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[13px] font-medium ${
            feedback.kind === 'success'
              ? 'bg-gs-success-bg text-gs-success-fg'
              : 'bg-gs-error-bg text-gs-error-fg'
          }`}
        >
          {feedback.kind === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span className="min-w-0 flex-1">{feedback.text}</span>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => setFeedback(null)}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          <div className="h-28 w-full animate-pulse rounded-2xl border border-gs-border bg-gs-surface" />
          <div className="h-28 w-full animate-pulse rounded-2xl border border-gs-border bg-gs-surface" />
        </div>
      ) : activeTab === 'received' ? (
        <>
          {pendingIncoming.length > 0 ? (
            <div className="space-y-3">
              {pendingIncoming.map((req) => {
                const busy = busyId === req.id;
                return (
                  <article
                    key={req.id}
                    className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-3"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onOpenPerson?.({
                          uid: req.fromUid,
                          displayName: req.fromName,
                          suggestionReasons: req.reason ? [req.reason] : undefined,
                        })
                      }
                      className="flex min-h-12 w-full items-center gap-3 rounded-xl text-left transition hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                    >
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[16px] font-bold text-gs-green">
                        {getInitials(req.fromName)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-bold text-gs-text">
                          {req.fromName}
                        </p>
                        <p className="truncate text-[13px] text-gs-muted">{req.reason}</p>
                      </div>
                    </button>

                    {req.message && (
                      <p className="rounded-xl bg-gs-bg px-3 py-2 text-[13px] leading-relaxed text-gs-text break-words">
                        “{req.message}”
                      </p>
                    )}

                    <div className="flex gap-2.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAccept(req)}
                        className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-4 text-[15px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-60"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleIgnore(req)}
                        className="min-h-11 flex-1 rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[15px] font-bold text-gs-green transition hover:bg-gs-green-tint disabled:opacity-60"
                      >
                        Ignore
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <section className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-3">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                <Users className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-[14px] leading-relaxed text-gs-muted">
                No connection requests waiting right now.
              </p>
              {onOpenDiscoverPeople && (
                <button
                  type="button"
                  onClick={onOpenDiscoverPeople}
                  className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-gs-surface hover:opacity-95"
                >
                  Find people
                </button>
              )}
            </section>
          )}

          <p className="text-[13px] leading-relaxed text-gs-muted">
            People you ignore are not told.
          </p>
        </>
      ) : pendingOutgoing.length > 0 ? (
        <div className="space-y-3">
          {pendingOutgoing.map((req) => {
            const busy = busyId === req.id;
            const myLabel = formatConnectionLabel(labelsMap[req.toUid]);
            return (
              <article
                key={req.id}
                className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-3"
              >
                <button
                  type="button"
                  onClick={() =>
                    onOpenPerson?.({
                      uid: req.toUid,
                      displayName: req.toName,
                      suggestionReasons: req.reason ? [req.reason] : undefined,
                    })
                  }
                  className="flex min-h-12 w-full items-center gap-3 rounded-xl text-left transition hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gs-field text-gs-muted">
                    <Clock className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-bold text-gs-text">{req.toName}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      {myLabel && (
                        <span className="inline-block rounded-xl bg-gs-field px-2 py-0.5 text-[11px] font-bold text-gs-text">
                          {myLabel}
                        </span>
                      )}
                      <span className="truncate text-[13px] text-gs-muted">
                        Requested · {req.reason}
                      </span>
                    </div>
                  </div>
                </button>

                {req.message && (
                  <p className="rounded-xl bg-gs-bg px-3 py-2 text-[13px] leading-relaxed text-gs-muted break-words">
                    Your message: “{req.message}”
                  </p>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCancelSent(req)}
                  className="min-h-11 w-full rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-text transition hover:bg-gs-bg disabled:opacity-60"
                >
                  {busy ? 'Cancelling…' : 'Cancel request'}
                </button>
              </article>
            );
          })}
        </div>
      ) : (
        <section className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <Users className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-[14px] leading-relaxed text-gs-muted">
            You have no waiting sent requests.
          </p>
          {onOpenDiscoverPeople && (
            <button
              type="button"
              onClick={onOpenDiscoverPeople}
              className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-gs-surface hover:opacity-95"
            >
              Find people
            </button>
          )}
        </section>
      )}
    </div>
  );
};
