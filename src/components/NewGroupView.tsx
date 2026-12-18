import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, Search, X } from 'lucide-react';
import { ConversationAvatar } from './MessagingShared.tsx';
import {
  createGroupConversationFs,
  generateGroupConvId,
  listMessageablePeopleFs,
  uploadMessageMediaApi,
} from '../lib/messaging-repo.ts';
import type { ConversationRecord, MessageablePerson } from '../types.ts';

interface NewGroupViewProps {
  myUid: string;
  myDisplayName: string;
  step: 'pick' | 'name';
  onStepChange: (next: 'pick' | 'name') => void;
  onGroupCreated: (conversation: ConversationRecord) => void;
}

export const NewGroupView: React.FC<NewGroupViewProps> = ({
  myUid,
  myDisplayName,
  step,
  onStepChange,
  onGroupCreated,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [connections, setConnections] = useState<MessageablePerson[]>([]);
  const [family, setFamily] = useState<MessageablePerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [groupName, setGroupName] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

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

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    };
  }, [photoPreviewUrl]);

  const peopleByUid = useMemo(() => {
    const map = new Map<string, MessageablePerson>();
    for (const p of connections) map.set(p.uid, p);
    for (const p of family) map.set(p.uid, p);
    return map;
  }, [connections, family]);

  const selectedPeople = useMemo(
    () =>
      selectedUids
        .map((uid) => peopleByUid.get(uid))
        .filter((p): p is MessageablePerson => Boolean(p)),
    [selectedUids, peopleByUid],
  );

  const toggleSelect = (uid: string) => {
    setErrorMsg(null);
    setSelectedUids((prev) => {
      if (prev.includes(uid)) return prev.filter((id) => id !== uid);
      if (prev.length >= 49) {
        setErrorMsg('A group can have up to 50 people including you.');
        return prev;
      }
      return [...prev, uid];
    });
  };

  const removeSelected = (uid: string) => {
    setSelectedUids((prev) => prev.filter((id) => id !== uid));
  };

  const handlePhotoPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setErrorMsg('Please choose a JPEG, PNG, or WebP photo.');
      return;
    }
    if (file.size > 512 * 1024) {
      setErrorMsg('Group photo must be 512 KB or smaller.');
      return;
    }
    setErrorMsg(null);
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  };

  const handleClearPhoto = () => {
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = groupName.trim();
    if (!trimmedName) {
      setErrorMsg('Please enter a name for the group.');
      return;
    }
    if (selectedPeople.length === 0) {
      setErrorMsg('Keep at least one person in the group.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const convId = generateGroupConvId();
      let uploadedPhotoUrl = '';
      if (photoFile) {
        uploadedPhotoUrl = await uploadMessageMediaApi(convId, photoFile, 'group_photo');
      }
      const created = await createGroupConversationFs({
        convId,
        name: trimmedName,
        photoUrl: uploadedPhotoUrl,
        members: selectedPeople.map((p) => ({ uid: p.uid, displayName: p.displayName })),
        myDisplayName,
      });
      onGroupCreated(created);
    } catch (err) {
      console.error('Could not create group chat:', err);
      setErrorMsg('We could not create this group right now. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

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

  if (step === 'name') {
    return (
      <form onSubmit={handleCreateGroup} className="mx-auto w-full max-w-2xl px-4 py-4 pb-12">
        {/* Optional group photo */}
        <div className="mb-6 flex flex-col items-center">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handlePhotoPicked}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Add group photo"
            className="flex h-[88px] w-[88px] items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-gs-border bg-gs-field text-gs-muted transition-colors hover:border-gs-green hover:text-gs-green"
          >
            {photoPreviewUrl ? (
              <img
                src={photoPreviewUrl}
                alt="Selected group photo"
                className="h-full w-full object-cover"
              />
            ) : (
              <Camera className="h-7 w-7" />
            )}
          </button>
          <div className="mt-2 flex items-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[36px] text-[14px] font-medium text-gs-green hover:underline"
            >
              {photoPreviewUrl ? 'Change photo' : 'Add photo (optional)'}
            </button>
            {photoPreviewUrl && (
              <button
                type="button"
                onClick={handleClearPhoto}
                className="min-h-[36px] text-[14px] text-gs-muted hover:text-gs-text"
              >
                Remove
              </button>
            )}
          </div>
        </div>

        {/* Group name field */}
        <div className="mb-5">
          <label
            htmlFor="group-name-input"
            className="mb-1.5 block text-[14px] font-semibold text-gs-text"
          >
            Group name
          </label>
          <input
            id="group-name-input"
            type="text"
            value={groupName}
            onChange={(e) => {
              setGroupName(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            maxLength={120}
            placeholder="e.g. Okafor family reunion"
            required
            className="h-12 w-full rounded-xl border border-gs-border bg-gs-surface px-4 text-[15px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:outline-none"
          />
        </div>

        {/* Members list */}
        <div className="mb-4">
          <div className="mb-2 px-1 text-[12px] font-semibold uppercase tracking-wide text-gs-muted">
            Members ({selectedPeople.length + 1})
          </div>
          <div className="overflow-hidden rounded-xl border border-gs-border bg-gs-surface divide-y divide-gs-border">
            {/* Creator row */}
            <div className="flex min-h-[60px] items-center gap-3 px-4 py-2.5">
              <ConversationAvatar name={myDisplayName || 'You'} size="md" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[15px] font-medium text-gs-text">You</div>
              </div>
              <span className="shrink-0 rounded-full bg-gs-green-tint px-2.5 py-1 text-[12px] font-semibold text-gs-green">
                Admin
              </span>
            </div>

            {/* Selected members */}
            {selectedPeople.map((person) => (
              <div
                key={person.uid}
                className="flex min-h-[60px] items-center gap-3 px-4 py-2.5"
              >
                <ConversationAvatar
                  name={person.displayName}
                  photoUrl={person.avatarUrl}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-medium text-gs-text">
                    {person.displayName}
                  </div>
                  {person.badgeLabel && (
                    <div className="truncate text-[12px] text-gs-muted">{person.badgeLabel}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => removeSelected(person.uid)}
                  aria-label={`Remove ${person.displayName}`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-gs-muted transition-colors hover:bg-gs-field hover:text-gs-text"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Admin note */}
        <p className="mb-5 px-1 text-[13px] leading-relaxed text-gs-muted">
          You will be the admin. You can add or remove people later.
        </p>

        {errorMsg && (
          <div className="mb-4 rounded-xl border border-gs-border bg-gs-surface px-4 py-3 text-[14px] text-gs-danger">
            {errorMsg}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || !groupName.trim() || selectedPeople.length === 0}
          className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-gs-green px-5 text-[15px] font-semibold text-white transition-colors hover:bg-gs-green-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? 'Creating group...' : 'Create group'}
        </button>
      </form>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-4 pb-16">
      {/* Selected people removable chips (wrapping, no sideways scroll) */}
      {selectedPeople.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2" aria-label="Selected people">
          {selectedPeople.map((person) => (
            <button
              key={person.uid}
              type="button"
              onClick={() => removeSelected(person.uid)}
              aria-label={`Remove ${person.displayName}`}
              className="inline-flex min-h-[36px] max-w-full items-center gap-1.5 rounded-full border border-gs-border bg-gs-green-tint px-3 py-1 text-[13px] font-medium text-gs-green transition-colors hover:bg-gs-field"
            >
              <span className="truncate">{person.displayName}</span>
              <X className="h-3.5 w-3.5 shrink-0" />
            </button>
          ))}
        </div>
      )}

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

      {errorMsg && (
        <div className="mb-4 rounded-xl border border-gs-border bg-gs-surface px-4 py-3 text-[14px] text-gs-danger">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-gs-border bg-gs-surface p-6 text-center text-[15px] text-gs-muted">
          Loading people...
        </div>
      ) : connections.length + family.length === 0 ? (
        <div className="rounded-xl border border-gs-border bg-gs-surface px-6 py-8 text-center">
          <p className="text-[15px] text-gs-muted">
            You do not have any connections or joined family members to add to a group yet.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Connections */}
          {filteredConnections.length > 0 && (
            <div>
              <h2 className="mb-2 px-1 text-[12px] font-semibold uppercase tracking-wide text-gs-muted">
                Connections
              </h2>
              <div className="overflow-hidden rounded-xl border border-gs-border bg-gs-surface divide-y divide-gs-border">
                {filteredConnections.map((person) => {
                  const checked = selectedUids.includes(person.uid);
                  return (
                    <button
                      key={person.uid}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick={() => toggleSelect(person.uid)}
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
                      </div>
                      <span
                        aria-hidden="true"
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors ${
                          checked
                            ? 'border-gs-green bg-gs-green text-white'
                            : 'border-gs-border bg-gs-surface'
                        }`}
                      >
                        {checked && <Check className="h-4 w-4" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Family */}
          {filteredFamily.length > 0 && (
            <div>
              <h2 className="mb-2 px-1 text-[12px] font-semibold uppercase tracking-wide text-gs-muted">
                Family
              </h2>
              <div className="overflow-hidden rounded-xl border border-gs-border bg-gs-surface divide-y divide-gs-border">
                {filteredFamily.map((person) => {
                  const checked = selectedUids.includes(person.uid);
                  return (
                    <button
                      key={person.uid}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick={() => toggleSelect(person.uid)}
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
                      </div>
                      <span
                        aria-hidden="true"
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors ${
                          checked
                            ? 'border-gs-green bg-gs-green text-white'
                            : 'border-gs-border bg-gs-surface'
                        }`}
                      >
                        {checked && <Check className="h-4 w-4" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {filteredConnections.length === 0 && filteredFamily.length === 0 && (
            <div className="rounded-xl border border-gs-border bg-gs-surface px-4 py-6 text-center text-[14px] text-gs-muted">
              No people match &ldquo;{searchQuery.trim()}&rdquo;.
            </div>
          )}
        </div>
      )}

      {/* Next (N) action bar */}
      <div className="mt-6">
        <button
          type="button"
          disabled={selectedUids.length === 0}
          onClick={() => {
            setErrorMsg(null);
            onStepChange('name');
          }}
          className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-gs-green px-5 text-[15px] font-semibold text-white transition-colors hover:bg-gs-green-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          Next ({selectedUids.length})
        </button>
      </div>
    </div>
  );
};
