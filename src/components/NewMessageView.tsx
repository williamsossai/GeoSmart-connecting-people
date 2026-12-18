import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Search, Users, X } from 'lucide-react';
import { ConversationAvatar } from './MessagingShared.tsx';
import { listMessageablePeopleFs } from '../lib/messaging-repo.ts';
import type { MessageablePerson, OpenChatTarget } from '../types.ts';

interface NewMessageViewProps {
  myUid: string;
  onStartNewGroup: () => void;
  onSelectPerson: (target: OpenChatTarget) => void;
  onOpenConnections?: () => void;
}

export const NewMessageView: React.FC<NewMessageViewProps> = ({
  myUid,
  onStartNewGroup,
  onSelectPerson,
  onOpenConnections,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [connections, setConnections] = useState<MessageablePerson[]>([]);
  const [family, setFamily] = useState<MessageablePerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    listMessageablePeopleFs(myUid)
      .then((res) => {
        if (cancelled) return;
        setConnections(res.connections);
        setFamily(res.family);
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMsg('Could not load your connections and family right now.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [myUid]);

  const q = searchQuery.trim().toLowerCase();

  const filteredConnections = useMemo(() => {
    if (!q) return connections;
    return connections.filter(
      (p) =>
        p.displayName.toLowerCase().includes(q) ||
        p.badgeLabel.toLowerCase().includes(q) ||
        p.placeName.toLowerCase().includes(q),
    );
  }, [connections, q]);

  const filteredFamily = useMemo(() => {
    if (!q) return family;
    return family.filter(
      (p) =>
        p.displayName.toLowerCase().includes(q) ||
        p.badgeLabel.toLowerCase().includes(q) ||
        p.placeName.toLowerCase().includes(q),
    );
  }, [family, q]);

  const totalPeople = connections.length + family.length;

  const handleOpenPerson = (person: MessageablePerson) => {
    onSelectPerson({
      kind: 'direct',
      uid: person.uid,
      displayName: person.displayName,
      avatarUrl: person.avatarUrl,
      subtitle: person.badgeLabel,
    });
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-4 pb-10">
      {/* Search bar */}
      <div className="relative mb-4">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gs-muted"
        />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search connections and family"
          aria-label="Search connections and family"
          className="h-11 w-full rounded-xl border border-gs-border bg-gs-field pl-10 pr-10 text-[15px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:bg-gs-surface focus:outline-none"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
            className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-gs-muted hover:text-gs-text"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* New group row */}
      <button
        type="button"
        onClick={onStartNewGroup}
        className="mb-5 flex min-h-[64px] w-full items-center gap-3 rounded-xl border border-gs-border bg-gs-surface px-4 py-3 text-left transition-colors hover:bg-gs-field"
      >
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gs-green-tint text-gs-green">
          <Users className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold text-gs-text">New group</div>
          <div className="text-[13px] text-gs-muted">Start a chat with several people</div>
        </div>
        <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" />
      </button>

      {errorMsg && (
        <div className="mb-4 rounded-xl border border-gs-border bg-gs-surface px-4 py-3 text-[14px] text-gs-danger">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-gs-border bg-gs-surface p-6 text-center text-[15px] text-gs-muted">
          Loading people...
        </div>
      ) : totalPeople === 0 ? (
        <div className="rounded-xl border border-gs-border bg-gs-surface px-6 py-8 text-center">
          <p className="mx-auto max-w-sm text-[15px] leading-relaxed text-gs-muted">
            Connect with people or invite relatives to join GeoSmart before starting a private chat.
          </p>
          {onOpenConnections && (
            <button
              type="button"
              onClick={onOpenConnections}
              className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-text hover:bg-gs-field"
            >
              View connections
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Connections section */}
          <div>
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-[12px] font-semibold uppercase tracking-wide text-gs-muted">
                Connections
              </h2>
              {onOpenConnections && (
                <button
                  type="button"
                  onClick={onOpenConnections}
                  className="min-h-[32px] px-1 text-[13px] font-medium text-gs-green hover:underline"
                >
                  All connections
                </button>
              )}
            </div>

            {filteredConnections.length === 0 ? (
              <div className="rounded-xl border border-gs-border bg-gs-surface px-4 py-4 text-[14px] text-gs-muted">
                {q ? 'No matching connections.' : 'No connections yet.'}
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-gs-border bg-gs-surface divide-y divide-gs-border">
                {filteredConnections.map((person) => (
                  <button
                    key={person.uid}
                    type="button"
                    onClick={() => handleOpenPerson(person)}
                    className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-gs-field"
                  >
                    <ConversationAvatar
                      name={person.displayName}
                      photoUrl={person.avatarUrl}
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[15px] font-medium text-gs-text">
                          {person.displayName}
                        </span>
                        {person.badgeLabel && (
                          <span className="shrink-0 rounded-full bg-gs-field px-2 py-0.5 text-[12px] text-gs-muted">
                            {person.badgeLabel}
                          </span>
                        )}
                      </div>
                      {person.placeName && (
                        <div className="truncate text-[13px] text-gs-muted">{person.placeName}</div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Family section */}
          <div>
            <div className="mb-2 px-1">
              <h2 className="text-[12px] font-semibold uppercase tracking-wide text-gs-muted">
                Family
              </h2>
            </div>

            {filteredFamily.length === 0 ? (
              <div className="rounded-xl border border-gs-border bg-gs-surface px-4 py-4 text-[14px] text-gs-muted">
                {q
                  ? 'No matching family members.'
                  : 'No relatives with a GeoSmart account yet.'}
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-gs-border bg-gs-surface divide-y divide-gs-border">
                {filteredFamily.map((person) => (
                  <button
                    key={person.uid}
                    type="button"
                    onClick={() => handleOpenPerson(person)}
                    className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-gs-field"
                  >
                    <ConversationAvatar
                      name={person.displayName}
                      photoUrl={person.avatarUrl}
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[15px] font-medium text-gs-text">
                          {person.displayName}
                        </span>
                        <span className="shrink-0 rounded-full bg-gs-field px-2 py-0.5 text-[12px] text-gs-muted">
                          {person.badgeLabel}
                        </span>
                      </div>
                      {person.placeName && (
                        <div className="truncate text-[13px] text-gs-muted">{person.placeName}</div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
