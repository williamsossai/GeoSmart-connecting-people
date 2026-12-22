import React, { useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import {
  moveSuggestedPersonToFamilyFs,
  sendConnectionRequestFs,
  setMyConnectionLabelFs,
} from '../lib/firestore-repo.ts';
import { CONNECTION_LABEL_OPTIONS } from '../lib/connection-labels.ts';
import type { ConnectionLabelType, RelationshipType } from '../types.ts';

export interface ConnectFlowTarget {
  uid: string;
  displayName: string;
  avatarUrl?: string;
  reason?: string;
  placeName?: string;
  initialLabel?: ConnectionLabelType | null;
}

interface HowDoYouKnowViewProps {
  mode: 'connect' | 'edit_label';
  target: ConnectFlowTarget;
  onCancel: () => void;
  onCompleted: (result: { label: ConnectionLabelType | null; message?: string }) => void;
  onMovedToFamily?: () => void;
}

type HowDoYouKnowChoice = ConnectionLabelType | 'family_relative' | null;

const RELATIVE_TYPE_OPTIONS: Array<{ id: RelationshipType; label: string }> = [
  { id: 'parent', label: 'Parent' },
  { id: 'child', label: 'Child' },
  { id: 'spouse', label: 'Spouse' },
  { id: 'sibling', label: 'Sibling' },
  { id: 'grandparent', label: 'Grandparent' },
  { id: 'grandchild', label: 'Grandchild' },
  { id: 'relative', label: 'Extended relative (cousin, aunt, uncle)' },
  { id: 'other', label: 'Other relative' },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'GM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const HowDoYouKnowView: React.FC<HowDoYouKnowViewProps> = ({
  mode,
  target,
  onCancel,
  onCompleted,
  onMovedToFamily,
}) => {
  const { currentUser } = useAuth();
  const [selectedChoice, setSelectedChoice] = useState<HowDoYouKnowChoice>(
    target.initialLabel ?? null,
  );
  const [relativeType, setRelativeType] = useState<RelationshipType>('relative');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const firstName = target.displayName.trim().split(/\s+/)[0] || target.displayName;
  const subtitle = target.reason || (target.placeName ? `From ${target.placeName}` : 'GeoSmart member');
  const isFamilyChoice = selectedChoice === 'family_relative';

  const handleSubmit = async (skipAll = false) => {
    if (!currentUser?.uid || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);

    try {
      if (!skipAll && selectedChoice === 'family_relative') {
        await moveSuggestedPersonToFamilyFs(currentUser.uid, {
          targetUid: target.uid,
          displayName: target.displayName,
          relationshipType: relativeType,
          placeName: target.placeName || undefined,
        });
        if (onMovedToFamily) {
          onMovedToFamily();
        } else {
          onCompleted({ label: null });
        }
        return;
      }

      const chosenLabel: ConnectionLabelType | null =
        skipAll || selectedChoice === 'family_relative' ? null : selectedChoice;
      const cleanMessage = skipAll ? '' : message.trim();

      if (mode === 'connect') {
        await sendConnectionRequestFs(
          currentUser.uid,
          target.uid,
          target.displayName,
          subtitle,
          {
            message: cleanMessage,
            label: chosenLabel,
          },
        );
      } else {
        await setMyConnectionLabelFs(currentUser.uid, target.uid, chosenLabel);
      }
      onCompleted({ label: chosenLabel, message: cleanMessage });
    } catch {
      setErrorMsg(
        !skipAll && selectedChoice === 'family_relative'
          ? "We couldn't move this person to Family right now. Check your connection and try again."
          : mode === 'connect'
            ? "We couldn't send that request right now. Check your connection and try again."
            : "We couldn't save your label right now. Check your connection and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-4 py-3 pb-8">
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl bg-gs-error-bg px-4 py-3 text-[13px] font-medium text-gs-error-fg"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{errorMsg}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setErrorMsg(null)}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Person card */}
      <section className="rounded-2xl border border-gs-border bg-gs-surface p-3.5">
        <div className="flex items-center gap-3">
          {target.avatarUrl ? (
            <img
              src={target.avatarUrl}
              alt={target.displayName}
              className="h-14 w-14 shrink-0 rounded-full object-cover"
            />
          ) : (
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[18px] font-bold text-gs-green">
              {getInitials(target.displayName)}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[17px] font-bold text-gs-text">{target.displayName}</p>
            <p className="truncate text-[13px] text-gs-muted">{subtitle}</p>
          </div>
        </div>
      </section>

      <h2 className="text-[15px] font-bold text-gs-text">How do you know {firstName}?</h2>

      {/* Connection label choices + Family / Relative option */}
      <div className="flex flex-col gap-2" role="radiogroup" aria-label={`How do you know ${firstName}?`}>
        <button
          type="button"
          role="radio"
          aria-checked={isFamilyChoice}
          disabled={submitting}
          onClick={() => setSelectedChoice(isFamilyChoice ? null : 'family_relative')}
          className={`flex min-h-[56px] w-full items-center justify-between gap-3 rounded-[14px] px-4 py-2.5 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green disabled:opacity-60 ${
            isFamilyChoice
              ? 'border-2 border-gs-green bg-gs-green-tint'
              : 'border border-gs-border bg-gs-surface hover:bg-gs-bg'
          }`}
        >
          <span className="min-w-0">
            <span className="block text-[15px] font-semibold text-gs-text">Family / Relative</span>
            <span className="block text-[12px] text-gs-muted">
              Moves to Family instead of Connections
            </span>
          </span>
          <span
            aria-hidden="true"
            className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 ${
              isFamilyChoice ? 'border-gs-green' : 'border-gs-muted'
            }`}
          >
            {isFamilyChoice && <span className="h-2.5 w-2.5 rounded-full bg-gs-green" />}
          </span>
        </button>

        {CONNECTION_LABEL_OPTIONS.map((opt) => {
          const isSelected = selectedChoice === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={submitting}
              onClick={() => setSelectedChoice(isSelected ? null : opt.id)}
              className={`flex min-h-[52px] w-full items-center justify-between gap-3 rounded-[14px] px-4 text-left text-[15px] font-semibold text-gs-text transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green disabled:opacity-60 ${
                isSelected
                  ? 'border-2 border-gs-green bg-gs-green-tint'
                  : 'border border-gs-border bg-gs-surface hover:bg-gs-bg'
              }`}
            >
              <span>{opt.label}</span>
              <span
                aria-hidden="true"
                className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 ${
                  isSelected ? 'border-gs-green' : 'border-gs-muted'
                }`}
              >
                {isSelected && <span className="h-2.5 w-2.5 rounded-full bg-gs-green" />}
              </span>
            </button>
          );
        })}

        {mode === 'edit_label' && (
          <button
            type="button"
            role="radio"
            aria-checked={selectedChoice === null}
            disabled={submitting}
            onClick={() => setSelectedChoice(null)}
            className={`flex min-h-[52px] w-full items-center justify-between gap-3 rounded-[14px] px-4 text-left text-[15px] font-semibold text-gs-text transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green disabled:opacity-60 ${
              selectedChoice === null
                ? 'border-2 border-gs-green bg-gs-green-tint'
                : 'border border-gs-border bg-gs-surface hover:bg-gs-bg'
            }`}
          >
            <span>No label</span>
            <span
              aria-hidden="true"
              className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 ${
                selectedChoice === null ? 'border-gs-green' : 'border-gs-muted'
              }`}
            >
              {selectedChoice === null && <span className="h-2.5 w-2.5 rounded-full bg-gs-green" />}
            </span>
          </button>
        )}
      </div>

      {isFamilyChoice ? (
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5">
          <label className="block space-y-1">
            <span className="text-[13px] font-semibold text-gs-text">
              How is {firstName} related to you?
            </span>
            <select
              value={relativeType}
              disabled={submitting}
              onChange={(e) => setRelativeType(e.target.value as RelationshipType)}
              className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg px-3 text-[14px] text-gs-text focus:border-gs-green focus:outline-none"
            >
              {RELATIVE_TYPE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <p className="text-[13px] leading-relaxed text-gs-muted">
            {mode === 'edit_label'
              ? `Relatives belong in Family, not Connections. This removes ${firstName} from Connections, adds them to your Family tree, and opens Family Invitations so you can invite them to confirm.`
              : `Relatives belong in Family, not Connections. This adds ${firstName} to your Family tree and opens Family Invitations so you can invite them to confirm the link.`}
          </p>
        </div>
      ) : (
        <p className="text-[13px] leading-relaxed text-gs-muted">
          {mode === 'connect'
            ? 'Only you can see this label. It helps you organise your connections. You can skip it.'
            : 'Only you can see this label. It helps you organise your connections.'}
        </p>
      )}

      {/* Optional message input in connect mode (hidden when moving to Family) */}
      {mode === 'connect' && !isFamilyChoice && (
        <div className="flex min-h-[52px] items-center rounded-[14px] border border-gs-border bg-gs-surface px-3.5 focus-within:border-gs-green">
          <input
            type="text"
            value={message}
            maxLength={280}
            disabled={submitting}
            onChange={(e) => setMessage(e.target.value)}
            aria-label="Add a message (optional)"
            placeholder="Add a message (optional)"
            className="w-full min-w-0 bg-transparent text-[14px] text-gs-text placeholder:text-gs-muted focus:outline-none"
          />
        </div>
      )}

      {/* Primary green action */}
      <button
        type="button"
        disabled={submitting}
        onClick={() => void handleSubmit(false)}
        className="min-h-[52px] w-full rounded-[26px] bg-gs-green px-5 text-[15px] font-bold text-gs-surface transition hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green disabled:opacity-60"
      >
        {submitting
          ? isFamilyChoice
            ? 'Moving to Family…'
            : mode === 'connect'
              ? 'Sending…'
              : 'Saving…'
          : isFamilyChoice
            ? mode === 'edit_label'
              ? 'Move to Family'
              : 'Add to Family & Invite'
            : mode === 'connect'
              ? 'Send request'
              : 'Save'}
      </button>

      {mode === 'connect' && !isFamilyChoice ? (
        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleSubmit(true)}
          className="min-h-11 w-full rounded-[22px] text-[14px] font-semibold text-gs-muted hover:text-gs-text disabled:opacity-60"
        >
          Skip and send request
        </button>
      ) : (
        <button
          type="button"
          disabled={submitting}
          onClick={onCancel}
          className="min-h-11 w-full rounded-[22px] text-[14px] font-semibold text-gs-muted hover:text-gs-text disabled:opacity-60"
        >
          Cancel
        </button>
      )}
    </div>
  );
};
