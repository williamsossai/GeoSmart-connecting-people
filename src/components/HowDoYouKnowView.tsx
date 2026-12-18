import React, { useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import {
  sendConnectionRequestFs,
  setMyConnectionLabelFs,
} from '../lib/firestore-repo.ts';
import { CONNECTION_LABEL_OPTIONS } from '../lib/connection-labels.ts';
import type { ConnectionLabelType } from '../types.ts';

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
}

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
}) => {
  const { currentUser } = useAuth();
  const [selectedLabel, setSelectedLabel] = useState<ConnectionLabelType | null>(
    target.initialLabel ?? null,
  );
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const firstName = target.displayName.trim().split(/\s+/)[0] || target.displayName;
  const subtitle = target.reason || (target.placeName ? `From ${target.placeName}` : 'GeoSmart member');

  const handleSubmit = async (skipAll = false) => {
    if (!currentUser?.uid || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    const chosenLabel = skipAll ? null : selectedLabel;
    const cleanMessage = skipAll ? '' : message.trim();

    try {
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
        mode === 'connect'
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

      {/* Four private label choices */}
      <div className="flex flex-col gap-2" role="radiogroup" aria-label={`How do you know ${firstName}?`}>
        {CONNECTION_LABEL_OPTIONS.map((opt) => {
          const isSelected = selectedLabel === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={submitting}
              onClick={() => setSelectedLabel(isSelected ? null : opt.id)}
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
            aria-checked={selectedLabel === null}
            disabled={submitting}
            onClick={() => setSelectedLabel(null)}
            className={`flex min-h-[52px] w-full items-center justify-between gap-3 rounded-[14px] px-4 text-left text-[15px] font-semibold text-gs-text transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green disabled:opacity-60 ${
              selectedLabel === null
                ? 'border-2 border-gs-green bg-gs-green-tint'
                : 'border border-gs-border bg-gs-surface hover:bg-gs-bg'
            }`}
          >
            <span>No label</span>
            <span
              aria-hidden="true"
              className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 ${
                selectedLabel === null ? 'border-gs-green' : 'border-gs-muted'
              }`}
            >
              {selectedLabel === null && <span className="h-2.5 w-2.5 rounded-full bg-gs-green" />}
            </span>
          </button>
        )}
      </div>

      <p className="text-[13px] leading-relaxed text-gs-muted">
        {mode === 'connect'
          ? 'Only you can see this label. It helps you organise your connections. You can skip it.'
          : 'Only you can see this label. It helps you organise your connections.'}
      </p>

      {/* Optional message input in connect mode */}
      {mode === 'connect' && (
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
          ? mode === 'connect'
            ? 'Sending…'
            : 'Saving…'
          : mode === 'connect'
            ? 'Send request'
            : 'Save'}
      </button>

      {mode === 'connect' ? (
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
