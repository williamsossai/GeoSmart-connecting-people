import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Cake,
  CalendarDays,
  Check,
  CheckCircle2,
  Copy,
  HeartHandshake,
  MapPin,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import {
  createFamilyEventFs,
  deleteFamilyEventFs,
  getAccessibleEventBranchesFs,
  listFamilyEventsFs,
  setFamilyEventRsvpFs,
  updateFamilyEventFs,
} from '../lib/firestore-repo.ts';
import {
  buildEventInvitationShareText,
  buildFamilyEventsLink,
  buildSmsShareHref,
  buildWhatsAppShareHref,
  formatFamilyEventTypeLabel,
} from '../lib/branch-sharing.ts';
import { formatFriendlyDateYmd } from '../lib/profile-visibility.ts';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import type {
  AccessibleEventBranch,
  FamilyEventRecord,
  FamilyEventRecurrence,
  FamilyEventRsvpStatus,
  FamilyEventType,
} from '../types.ts';

type EventFilterTab = 'all' | 'upcoming' | 'milestones' | 'gatherings' | 'memorial';

const EVENT_TYPE_OPTIONS: Array<{
  value: FamilyEventType;
  label: string;
  helper: string;
}> = [
  { value: 'birthday', label: 'Birthday', helper: 'Birthday gathering or family wish' },
  { value: 'wedding', label: 'Wedding', helper: 'Marriage ceremony or celebration' },
  { value: 'reunion', label: 'Reunion', helper: 'Family homecoming or branch meeting' },
  { value: 'memorial', label: 'Memorial', helper: 'Remembrance or memorial service' },
  { value: 'other', label: 'Other', helper: 'Anniversary, naming, or other family occasion' },
];

const RSVP_STANDARD_OPTIONS: Array<{ status: FamilyEventRsvpStatus; label: string }> = [
  { status: 'going', label: 'Going' },
  { status: 'maybe', label: 'Maybe' },
  { status: 'no', label: 'No' },
];

const RSVP_MEMORIAL_OPTIONS: Array<{ status: FamilyEventRsvpStatus; label: string }> = [
  { status: 'going', label: 'Attending' },
  { status: 'maybe', label: 'May attend' },
  { status: 'no', label: 'Unable to attend' },
];

function getRsvpStatusDisplayLabel(
  status: FamilyEventRsvpStatus,
  eventType: FamilyEventType,
): string {
  const list = eventType === 'memorial' ? RSVP_MEMORIAL_OPTIONS : RSVP_STANDARD_OPTIONS;
  return list.find((item) => item.status === status)?.label || status;
}

function getTodayIsoYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface FamilyEventsViewProps {
  headerAction?: React.ReactNode;
  topSlot?: React.ReactNode;
  embedded?: boolean;
  initialBranchKey?: string;
  initialOpenCreate?: boolean;
  onEventsChanged?: () => void;
  onClose?: () => void;
  /** Render only the inline create-event form (used inside Share an update sheet, no nested modal) */
  composerOnly?: boolean;
  /** Called when Cancel is clicked in composerOnly mode */
  onComposerCancel?: () => void;
  /** Called after an event is created in composerOnly mode */
  onComposerSaved?: (message: string) => void;
}

export const FamilyEventsView: React.FC<FamilyEventsViewProps> = ({
  headerAction,
  topSlot,
  embedded = false,
  initialBranchKey,
  initialOpenCreate = false,
  onEventsChanged,
  onClose,
  composerOnly = false,
  onComposerCancel,
  onComposerSaved,
}) => {
  const { currentUser, userOverview } = useAuth();
  const [events, setEvents] = useState<FamilyEventRecord[]>([]);
  const [accessibleBranches, setAccessibleBranches] = useState<AccessibleEventBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [filterTab, setFilterTab] = useState<EventFilterTab>('all');
  const [branchFilter, setBranchFilter] = useState<string>('all');

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<FamilyEventRecord | null>(null);
  const [formType, setFormType] = useState<FamilyEventType>('reunion');
  const [formBranchKey, setFormBranchKey] = useState(initialBranchKey || '');
  const [formTitle, setFormTitle] = useState('');
  const [formDate, setFormDate] = useState('');
  const [formPlace, setFormPlace] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formRecurrence, setFormRecurrence] = useState<FamilyEventRecurrence>('none');
  const [savingForm, setSavingForm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [didAutoOpenCreate, setDidAutoOpenCreate] = useState(false);

  // Per-event UI controls
  const [busyRsvpKey, setBusyRsvpKey] = useState<string | null>(null);
  const [expandedAttendeeIds, setExpandedAttendeeIds] = useState<Set<string>>(() => new Set());
  const [expandedShareIds, setExpandedShareIds] = useState<Set<string>>(() => new Set());
  const [copiedEventId, setCopiedEventId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const ownerDisplayName = useMemo(() => {
    const first = userOverview?.person?.firstName || '';
    const last = userOverview?.person?.lastName || '';
    const combined = `${first} ${last}`.trim();
    return combined || userOverview?.user?.displayName || 'A family member';
  }, [userOverview]);

  const showTempNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 4000);
  };

  const loadEventsData = async () => {
    if (!currentUser?.uid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const [loadedEvents, loadedBranches] = await Promise.all([
        listFamilyEventsFs(currentUser.uid),
        getAccessibleEventBranchesFs(currentUser.uid),
      ]);
      setEvents(loadedEvents);
      setAccessibleBranches(loadedBranches);
      if (loadedBranches.length > 0 && !formBranchKey) {
        const preferred =
          initialBranchKey && loadedBranches.some((b) => b.branchKey === initialBranchKey)
            ? initialBranchKey
            : loadedBranches[0].branchKey;
        setFormBranchKey(preferred);
      }
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not load family events.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadEventsData();
  }, [currentUser?.uid]);

  useEffect(() => {
    if (composerOnly) return;
    if (initialOpenCreate && !didAutoOpenCreate && !loading && accessibleBranches.length > 0) {
      setDidAutoOpenCreate(true);
      const preferred =
        initialBranchKey && accessibleBranches.some((b) => b.branchKey === initialBranchKey)
          ? initialBranchKey
          : accessibleBranches[0].branchKey;
      setEditingEvent(null);
      setFormType('reunion');
      setFormBranchKey(preferred);
      setFormTitle('');
      setFormDate('');
      setFormPlace('');
      setFormDescription('');
      setFormRecurrence('none');
      setFormError(null);
      setModalOpen(true);
    }
  }, [composerOnly, initialOpenCreate, didAutoOpenCreate, loading, accessibleBranches, initialBranchKey]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !savingForm) {
        setModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, savingForm]);

  const branchFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of accessibleBranches) {
      map.set(b.branchKey, b.branchLabel);
    }
    for (const ev of events) {
      if (!map.has(ev.branchKey)) {
        map.set(ev.branchKey, ev.branchLabel);
      }
    }
    return Array.from(map.entries()).map(([key, label]) => ({ key, label }));
  }, [accessibleBranches, events]);

  const todayYmd = getTodayIsoYmd();

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (branchFilter !== 'all' && ev.branchKey !== branchFilter) return false;
      if (filterTab === 'upcoming') {
        return ev.date >= todayYmd;
      }
      if (filterTab === 'milestones') {
        return (
          ev.eventType === 'birthday' ||
          ev.sourceKind === 'profile_birthday' ||
          ev.sourceKind === 'profile_anniversary'
        );
      }
      if (filterTab === 'gatherings') {
        return ev.eventType === 'wedding' || ev.eventType === 'reunion' || (ev.eventType === 'other' && ev.sourceKind === 'manual');
      }
      if (filterTab === 'memorial') {
        return ev.eventType === 'memorial';
      }
      return true;
    });
  }, [events, branchFilter, filterTab, todayYmd]);

  const openCreateModal = () => {
    setEditingEvent(null);
    setFormType('reunion');
    setFormBranchKey(accessibleBranches[0]?.branchKey || '');
    setFormTitle('');
    setFormDate('');
    setFormPlace('');
    setFormDescription('');
    setFormRecurrence('none');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (ev: FamilyEventRecord) => {
    setEditingEvent(ev);
    setFormType(ev.eventType);
    setFormBranchKey(ev.branchKey);
    setFormTitle(ev.title);
    setFormDate(ev.recurrence === 'yearly' && ev.sourceDate ? ev.sourceDate : ev.date);
    setFormPlace(ev.place);
    setFormDescription(ev.description);
    setFormRecurrence(ev.recurrence);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setFormError(null);

    const cleanTitle = formTitle.trim();
    if (!cleanTitle) {
      setFormError('Please enter a title for this event.');
      return;
    }
    if (!formDate) {
      setFormError('Please choose a date for this event.');
      return;
    }
    if (!editingEvent && !formBranchKey) {
      setFormError('Please choose which family branch can see this event.');
      return;
    }

    setSavingForm(true);
    try {
      if (editingEvent) {
        await updateFamilyEventFs(currentUser.uid, editingEvent.id, {
          eventType: formType,
          title: cleanTitle,
          date: formDate,
          place: formPlace.trim(),
          description: formDescription.trim(),
          recurrence: editingEvent.isAutoGenerated ? 'yearly' : formRecurrence,
        });
        setModalOpen(false);
        await loadEventsData();
        onEventsChanged?.();
        showTempNotice('Family event updated.');
      } else {
        const createdId = await createFamilyEventFs(currentUser.uid, {
          eventType: formType,
          title: cleanTitle,
          date: formDate,
          place: formPlace.trim(),
          description: formDescription.trim(),
          recurrence: formRecurrence,
          branchKey: formBranchKey,
        });
        const createdMessage =
          formType === 'memorial'
            ? 'Memorial notice saved for your selected branch.'
            : 'Family event created for your selected branch.';
        if (composerOnly) {
          onEventsChanged?.();
          onComposerSaved?.(createdMessage);
          return;
        }
        setModalOpen(false);
        await loadEventsData();
        onEventsChanged?.();
        setExpandedShareIds((prev) => new Set(prev).add(createdId));
        showTempNotice(
          formType === 'memorial'
            ? 'Memorial notice saved for your selected branch.'
            : 'Family event created for your selected branch. You can share it below.',
        );
      }
    } catch (err) {
      setFormError(formatFirestoreUiError(err, 'Could not save this family event.'));
    } finally {
      setSavingForm(false);
    }
  };

  const handleRsvp = async (ev: FamilyEventRecord, status: FamilyEventRsvpStatus) => {
    if (!currentUser?.uid || !ev.canRsvp) return;
    const key = `${ev.id}:${status}`;
    setBusyRsvpKey(key);
    setErrorMsg(null);
    try {
      await setFamilyEventRsvpFs(currentUser.uid, ev.id, status);
      await loadEventsData();
      onEventsChanged?.();
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not update your RSVP.'));
    } finally {
      setBusyRsvpKey(null);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    if (!currentUser?.uid) return;
    setDeletingId(eventId);
    setErrorMsg(null);
    try {
      await deleteFamilyEventFs(currentUser.uid, eventId);
      setConfirmDeleteId(null);
      await loadEventsData();
      onEventsChanged?.();
      showTempNotice('Family event removed.');
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not remove this family event.'));
    } finally {
      setDeletingId(null);
    }
  };

  const toggleExpandedSet = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    id: string,
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopyShareText = async (eventId: string, shareText: string) => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedEventId(eventId);
      window.setTimeout(() => {
        setCopiedEventId((cur) => (cur === eventId ? null : cur));
      }, 2500);
    } catch {
      setErrorMsg('Could not copy automatically. You can select and copy the message text below.');
    }
  };

  const eventsUrl = useMemo(() => buildFamilyEventsLink(), []);

  if (composerOnly) {
    if (loading) {
      return (
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-8 text-center space-y-2">
          <div className="h-6 w-6 rounded-full border-2 border-gs-green border-t-transparent animate-spin mx-auto" />
          <p className="text-[13px] text-gs-muted">Loading your family branch...</p>
        </div>
      );
    }

    if (accessibleBranches.length === 0) {
      return (
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-3">
          <CalendarDays className="h-7 w-7 text-gs-muted mx-auto" aria-hidden="true" />
          <p className="text-[15px] font-bold text-gs-text">No family branch ready yet</p>
          <p className="text-[13px] text-gs-muted max-w-md mx-auto">
            Add relatives to your family or accept a branch invitation before creating a family event.
          </p>
          <button
            type="button"
            onClick={onComposerCancel}
            className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-5 py-2 text-[14px] font-semibold text-gs-text hover:bg-gs-field"
          >
            Back
          </button>
        </div>
      );
    }

    return (
      <form onSubmit={handleSubmitForm} className="space-y-4">
        {formError && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-gs-error-bg border border-gs-error-fg/20 text-gs-error-fg text-[13px] flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-4">
          {/* Event Type */}
          <div className="space-y-1.5">
            <label
              htmlFor="inline-event-type-select"
              className="block text-[13px] font-semibold text-gs-text"
            >
              Event type
            </label>
            <select
              id="inline-event-type-select"
              value={formType}
              onChange={(e) => setFormType(e.target.value as FamilyEventType)}
              className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
            >
              {EVENT_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="text-[12px] text-gs-muted">
              {formType === 'memorial'
                ? 'Memorial notices use respectful attendance wording and disable reactions and emoji prompts.'
                : EVENT_TYPE_OPTIONS.find((o) => o.value === formType)?.helper}
            </p>
          </div>

          {/* Branch Scope Selector */}
          <div className="space-y-1">
            <label
              htmlFor="inline-event-branch-select"
              className="block text-[13px] font-semibold text-gs-text"
            >
              Visible to branch <span className="text-gs-error-fg">*</span>
            </label>
            <select
              id="inline-event-branch-select"
              required
              value={formBranchKey}
              onChange={(e) => setFormBranchKey(e.target.value)}
              className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
            >
              {accessibleBranches.map((branch) => (
                <option key={branch.branchKey} value={branch.branchKey}>
                  {branch.branchLabel}
                  {branch.accessRole === 'owner'
                    ? ' (Your branch)'
                    : ` (${branch.branchOwnerName} · ${branch.accessRole} access)`}
                </option>
              ))}
            </select>
            <p className="text-[12px] text-gs-muted">
              Only confirmed members of this branch can see this event and reply.
            </p>
          </div>

          {/* Title */}
          <div>
            <label
              htmlFor="inline-event-title-input"
              className="block text-[13px] font-semibold text-gs-text mb-1"
            >
              Title <span className="text-gs-error-fg">*</span>
            </label>
            <input
              id="inline-event-title-input"
              type="text"
              required
              maxLength={140}
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder={
                formType === 'memorial'
                  ? 'e.g. Memorial gathering for Elder Okafor'
                  : formType === 'wedding'
                    ? 'e.g. Chinedu & Adaora Traditional Marriage'
                    : formType === 'reunion'
                      ? 'e.g. Annual Home Town Family Reunion'
                      : formType === 'birthday'
                        ? 'e.g. Mama 70th Birthday Dinner'
                        : 'e.g. Family naming ceremony'
              }
              className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>

          {/* Date & Place */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="inline-event-date-input"
                className="block text-[13px] font-semibold text-gs-text mb-1"
              >
                Date <span className="text-gs-error-fg">*</span>
              </label>
              <input
                id="inline-event-date-input"
                type="date"
                required
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
              />
            </div>

            <div>
              <label
                htmlFor="inline-event-place-input"
                className="block text-[13px] font-semibold text-gs-text mb-1"
              >
                Place
              </label>
              <input
                id="inline-event-place-input"
                type="text"
                maxLength={160}
                value={formPlace}
                onChange={(e) => setFormPlace(e.target.value)}
                placeholder="Village, town, city, or family compound"
                className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
              />
            </div>
          </div>

          {/* Yearly Recurrence */}
          <label className="flex items-start gap-2.5 rounded-xl border border-gs-border bg-gs-bg p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={formRecurrence === 'yearly'}
              onChange={(e) => setFormRecurrence(e.target.checked ? 'yearly' : 'none')}
              className="mt-0.5 h-4 w-4 rounded border-gs-border accent-gs-green"
            />
            <span className="text-[13px] text-gs-text leading-relaxed">
              <strong className="font-semibold">Repeat every year</strong> on this month and day
              {formType === 'memorial' ? ' as an annual remembrance date.' : '.'}
            </span>
          </label>

          {/* Description */}
          <div>
            <label
              htmlFor="inline-event-desc-input"
              className="block text-[13px] font-semibold text-gs-text mb-1"
            >
              {formType === 'memorial' ? 'Service details or remembrance note' : 'Description'}
            </label>
            <textarea
              id="inline-event-desc-input"
              rows={3}
              maxLength={1500}
              value={formDescription}
              onChange={(e) => setFormDescription(e.target.value)}
              placeholder={
                formType === 'memorial'
                  ? 'Share time, venue notes, dress code, or remembrance arrangements...'
                  : 'Share helpful details for family members (time, directions, notes)...'
              }
              className="w-full rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={savingForm}
            onClick={onComposerCancel}
            className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-[14px] font-semibold text-gs-text hover:bg-gs-field disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={savingForm}
            className="min-h-11 rounded-full bg-gs-green px-6 py-2 text-[14px] font-semibold text-white transition hover:opacity-95 disabled:opacity-60"
          >
            {savingForm
              ? 'Saving...'
              : formType === 'memorial'
                ? 'Save memorial notice'
                : 'Create event'}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div
      className={
        embedded
          ? 'mx-auto w-full max-w-3xl space-y-4 px-4 py-4 pb-10'
          : 'mx-auto max-w-3xl px-4 py-4 sm:py-6 space-y-4 pb-10'
      }
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to updates"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-text hover:bg-gs-field focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-[20px] sm:text-[22px] font-bold text-gs-text tracking-tight">
              Family events
            </h1>
            <p className="text-[13px] text-gs-muted">
              Private branch events for birthdays, weddings, reunions, and memorials.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {headerAction}
          <button
            type="button"
            onClick={openCreateModal}
            disabled={accessibleBranches.length === 0}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-gs-green px-4 py-2 text-[14px] font-semibold text-white transition hover:opacity-95 disabled:opacity-50 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>New event</span>
          </button>
        </div>
      </div>

      {topSlot}

      {/* Automatic Birthday & Anniversary info strip */}
      <div className="rounded-2xl border border-gs-border bg-gs-surface px-4 py-3 text-[13px] text-gs-muted flex items-start gap-2.5">
        <Cake className="w-4 h-4 text-gs-green shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Recurring birthdays and anniversaries appear here automatically when someone sets their Birthday or Anniversary date on My Profile and shares it with <strong className="font-semibold text-gs-text">Kin</strong>. Dates set to Private never create family reminders.
        </p>
      </div>

      {notice && (
        <div
          role="status"
          className="p-3 rounded-xl bg-gs-success-bg border border-gs-green/20 text-gs-success-fg text-[13px] font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-gs-error-bg border border-gs-error-fg/20 text-gs-error-fg text-[13px] font-medium flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col gap-3">
        <div
          role="group"
          aria-label="Filter family events"
          className="flex flex-wrap gap-1.5"
        >
          {(
            [
              { id: 'all', label: 'All events' },
              { id: 'upcoming', label: 'Upcoming' },
              { id: 'milestones', label: 'Birthdays' },
              { id: 'gatherings', label: 'Gatherings' },
              { id: 'memorial', label: 'Memorials' },
            ] as Array<{ id: EventFilterTab; label: string }>
          ).map((tab) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilterTab(tab.id)}
                className={`min-h-11 rounded-full border px-3.5 py-1.5 text-[13px] leading-tight transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
                  active
                    ? 'border-gs-green/30 bg-gs-green-tint font-bold text-gs-green'
                    : 'border-gs-border bg-gs-surface font-medium text-gs-muted hover:text-gs-text'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {branchFilterOptions.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="branch-event-filter" className="text-[13px] font-semibold text-gs-muted shrink-0">
              Branch:
            </label>
            <select
              id="branch-event-filter"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="min-h-11 max-w-full rounded-full border border-gs-border bg-gs-surface px-3.5 py-2 text-[13px] font-medium text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
            >
              <option value="all">All accessible branches</option>
              {branchFilterOptions.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Events List */}
      {loading ? (
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-8 text-center text-[13px] text-gs-muted">
          Loading family events...
        </div>
      ) : filteredEvents.length === 0 ? (
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-8 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <CalendarDays className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-[16px] font-bold text-gs-text">
              {events.length === 0 ? 'No family events yet' : 'No matching events'}
            </h2>
            <p className="text-[13px] text-gs-muted max-w-md mx-auto leading-relaxed">
              {events.length === 0
                ? 'Create a birthday, wedding, reunion, memorial, or other family event scoped to any branch you own or can contribute to.'
                : 'Try another filter or branch above, or create a new family event.'}
            </p>
          </div>
          {accessibleBranches.length > 0 && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-gs-green px-5 py-2 text-[14px] font-semibold text-white transition hover:opacity-95"
            >
              <Plus className="w-4 h-4" />
              <span>Create family event</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredEvents.map((ev) => {
            const isMemorial = ev.eventType === 'memorial';
            const rsvpOptions = isMemorial ? RSVP_MEMORIAL_OPTIONS : RSVP_STANDARD_OPTIONS;
            const totalReplies = ev.counts.going + ev.counts.maybe + ev.counts.no;
            const attendeesOpen = expandedAttendeeIds.has(ev.id);
            const shareOpen = expandedShareIds.has(ev.id);
            const shareText = buildEventInvitationShareText({
              title: ev.title,
              eventType: ev.eventType,
              date: ev.date,
              place: ev.place,
              branchLabel: ev.branchLabel,
              description: ev.description,
              inviterName: ev.creatorUid === currentUser?.uid ? ownerDisplayName : ev.creatorName,
              eventsUrl,
            });
            const eventTypeDisplay =
              ev.sourceKind === 'profile_anniversary'
                ? 'Anniversary'
                : formatFamilyEventTypeLabel(ev.eventType);

            return (
              <article
                key={ev.id}
                className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3.5"
              >
                {/* Card Top Meta & Actions */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-semibold text-gs-muted">
                      <span className={isMemorial ? 'text-gs-text' : 'text-gs-green'}>
                        {eventTypeDisplay}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{ev.branchLabel}</span>
                      {ev.recurrence === 'yearly' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-gs-muted">
                            <RefreshCw className="w-3 h-3" />
                            <span>Yearly</span>
                          </span>
                        </>
                      )}
                    </div>

                    <h2 className="text-[16px] sm:text-[17px] font-bold tracking-tight text-gs-text break-words">
                      {ev.title}
                    </h2>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-gs-muted">
                      <span className="inline-flex items-center gap-1.5 font-medium text-gs-text">
                        <CalendarDays className="w-3.5 h-3.5 text-gs-green shrink-0" />
                        <span>{formatFriendlyDateYmd(ev.date)}</span>
                      </span>

                      {ev.place && (
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-gs-muted shrink-0" />
                          <span>{ev.place}</span>
                        </span>
                      )}

                      <span className="inline-flex items-center gap-1.5">
                        {isMemorial ? (
                          <HeartHandshake className="w-3.5 h-3.5 text-gs-muted shrink-0" />
                        ) : (
                          <Users className="w-3.5 h-3.5 text-gs-muted shrink-0" />
                        )}
                        <span>
                          {ev.isAutoGenerated
                            ? `From ${ev.creatorUid === currentUser?.uid ? 'your' : `${ev.creatorName}'s`} visible profile date`
                            : `Added by ${ev.creatorUid === currentUser?.uid ? 'you' : ev.creatorName}`}
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Edit / Delete / Share triggers */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {!ev.isDerivedKinDate && (
                      <button
                        type="button"
                        onClick={() => toggleExpandedSet(setExpandedShareIds, ev.id)}
                        className="min-h-11 inline-flex items-center gap-1.5 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field px-3.5 py-1.5 text-[13px] font-semibold text-gs-text transition"
                      >
                        <Share2 className="w-3.5 h-3.5 text-gs-green" />
                        <span>{shareOpen ? 'Hide invite' : 'Share invite'}</span>
                      </button>
                    )}

                    {ev.canEdit && (
                      <button
                        type="button"
                        aria-label={`Edit ${ev.title}`}
                        onClick={() => openEditModal(ev)}
                        className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field text-gs-text transition"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    )}

                    {ev.canDelete && confirmDeleteId !== ev.id && (
                      <button
                        type="button"
                        aria-label={`Remove ${ev.title}`}
                        onClick={() => setConfirmDeleteId(ev.id)}
                        className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full border border-gs-border bg-gs-surface hover:bg-gs-error-bg text-gs-muted hover:text-gs-error-fg transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline delete confirmation */}
                {confirmDeleteId === ev.id && (
                  <div className="rounded-xl border border-gs-error-fg/20 bg-gs-error-bg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[13px]">
                    <span className="text-gs-error-fg font-medium">
                      Remove this {isMemorial ? 'memorial notice' : 'event'} and all its RSVP replies?
                    </span>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={deletingId === ev.id}
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-1.5 text-[13px] font-semibold text-gs-text hover:bg-gs-field"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === ev.id}
                        onClick={() => void handleDeleteEvent(ev.id)}
                        className="min-h-11 rounded-full bg-gs-error-fg px-4 py-1.5 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-60"
                      >
                        {deletingId === ev.id ? 'Removing...' : 'Confirm remove'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Event description */}
                {ev.description && (
                  <p className="text-[14px] text-gs-text leading-relaxed whitespace-pre-line break-words">
                    {ev.description}
                  </p>
                )}

                {isMemorial && (
                  <p className="text-[12px] text-gs-muted">
                    In remembrance — respectful attendance details only.
                  </p>
                )}

                {/* RSVP Section */}
                {ev.canRsvp ? (
                  <div className="pt-3 border-t border-gs-border space-y-2.5">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-[13px] font-semibold text-gs-text">
                        {isMemorial ? 'Attendance response' : 'Your RSVP'}
                      </span>

                      <div
                        role="group"
                        aria-label={isMemorial ? 'Memorial attendance response' : 'Event RSVP'}
                        className="flex flex-wrap items-stretch gap-1.5"
                      >
                        {rsvpOptions.map((opt) => {
                          const selected = ev.myRsvp === opt.status;
                          const isBusy = busyRsvpKey === `${ev.id}:${opt.status}`;
                          const count = ev.counts[opt.status];
                          return (
                            <button
                              key={opt.status}
                              type="button"
                              aria-pressed={selected}
                              disabled={busyRsvpKey !== null}
                              onClick={() => void handleRsvp(ev, opt.status)}
                              className={`min-h-11 rounded-full border px-3.5 py-2 text-center text-[13px] font-semibold leading-tight whitespace-normal transition inline-flex flex-wrap items-center justify-center gap-1 ${
                                selected
                                  ? 'border-gs-green bg-gs-green text-white'
                                  : 'border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field'
                              } disabled:opacity-60`}
                            >
                              <span>{isBusy ? '...' : opt.label}</span>
                              <span
                                className={`tabular-nums text-[12px] ${
                                  selected ? 'text-gs-on-green-body' : 'text-gs-muted'
                                }`}
                              >
                                ({count})
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {totalReplies > 0 && (
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => toggleExpandedSet(setExpandedAttendeeIds, ev.id)}
                          className="min-h-10 text-[13px] font-semibold text-gs-green hover:underline"
                        >
                          {attendeesOpen
                            ? 'Hide responses'
                            : `View ${totalReplies} ${totalReplies === 1 ? 'response' : 'responses'}`}
                        </button>

                        {attendeesOpen && (
                          <div className="rounded-xl border border-gs-border bg-gs-bg divide-y divide-gs-border">
                            {ev.rsvps.map((rsvp) => (
                              <div
                                key={rsvp.uid}
                                className="px-3 py-2 flex items-center justify-between gap-2 text-[13px]"
                              >
                                <span className="font-medium text-gs-text">
                                  {rsvp.uid === currentUser?.uid ? `${rsvp.responderName} (You)` : rsvp.responderName}
                                </span>
                                <span className="font-semibold text-gs-muted">
                                  {getRsvpStatusDisplayLabel(rsvp.status, ev.eventType)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="pt-2 border-t border-gs-border text-[12px] text-gs-muted">
                    Automatic reminder from {ev.creatorName}'s visible profile date.
                  </p>
                )}

                {/* Share-as-text Invitation Panel (SMS / WhatsApp / Copy) */}
                {shareOpen && !ev.isDerivedKinDate && (
                  <div className="rounded-xl border border-gs-border bg-gs-bg p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-gs-text">
                        Share {isMemorial ? 'memorial notice' : 'event invitation'} as text
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleExpandedSet(setExpandedShareIds, ev.id)}
                        className="min-h-10 px-2 text-[13px] font-medium text-gs-muted hover:text-gs-text"
                      >
                        Close
                      </button>
                    </div>

                    <textarea
                      readOnly
                      rows={5}
                      value={shareText}
                      aria-label="Invitation message text"
                      className="w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[13px] text-gs-text leading-relaxed focus:outline-none"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyShareText(ev.id, shareText)}
                        className="min-h-11 inline-flex items-center justify-center gap-1.5 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field px-3.5 py-2 text-[13px] font-semibold text-gs-text transition"
                      >
                        {copiedEventId === ev.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-gs-green" />
                            <span>Copied text</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-gs-muted" />
                            <span>Copy text</span>
                          </>
                        )}
                      </button>

                      <a
                        href={buildWhatsAppShareHref(shareText)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-11 inline-flex items-center justify-center gap-1.5 rounded-full border border-gs-green/30 bg-gs-green-tint px-3.5 py-2 text-[13px] font-semibold text-gs-green transition hover:opacity-90"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Share on WhatsApp</span>
                      </a>

                      <a
                        href={buildSmsShareHref(shareText)}
                        className="min-h-11 inline-flex items-center justify-center gap-1.5 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field px-3.5 py-2 text-[13px] font-semibold text-gs-text transition"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-gs-green" />
                        <span>Share via SMS</span>
                      </a>
                    </div>

                    <p className="text-[12px] text-gs-muted">
                      Only relatives who belong to <strong className="font-semibold text-gs-text">{ev.branchLabel}</strong> can open and reply to this event inside GeoSmart.
                    </p>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Event Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-gs-text/50 flex items-center justify-center p-3 sm:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !savingForm) setModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="family-event-modal-title"
            className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl"
          >
            <div className="shrink-0 border-b border-gs-border bg-gs-green px-4 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CalendarDays className="w-5 h-5 text-gs-on-green-label shrink-0" />
                <h2 id="family-event-modal-title" className="text-[17px] font-bold truncate">
                  {editingEvent ? 'Edit family event' : 'New family event'}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                disabled={savingForm}
                onClick={() => setModalOpen(false)}
                className="min-h-11 min-w-11 rounded-full flex items-center justify-center text-white/90 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="flex flex-col min-h-0 flex-1 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
                {formError && (
                  <div className="p-3 rounded-xl bg-gs-error-bg border border-gs-error-fg/20 text-gs-error-fg text-[13px] flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                {/* Event Type */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="event-type-select"
                    className="block text-[12px] font-semibold text-gs-muted uppercase tracking-wide"
                  >
                    Event type
                  </label>
                  <select
                    id="event-type-select"
                    disabled={Boolean(editingEvent?.isAutoGenerated)}
                    value={formType}
                    onChange={(e) => setFormType(e.target.value as FamilyEventType)}
                    className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[14px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green disabled:opacity-60"
                  >
                    {EVENT_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[12px] text-gs-muted">
                    {formType === 'memorial'
                      ? 'Memorial notices use respectful attendance wording and disable reactions and emoji prompts.'
                      : EVENT_TYPE_OPTIONS.find((o) => o.value === formType)?.helper}
                  </p>
                </div>

                {/* Branch Scope Selector */}
                {!editingEvent ? (
                  <div className="space-y-1">
                    <label
                      htmlFor="event-branch-select"
                      className="block text-[12px] font-semibold text-gs-muted uppercase tracking-wide"
                    >
                      Visible to branch <span className="text-gs-error-fg">*</span>
                    </label>
                    <select
                      id="event-branch-select"
                      required
                      value={formBranchKey}
                      onChange={(e) => setFormBranchKey(e.target.value)}
                      className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[14px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                    >
                      {accessibleBranches.map((branch) => (
                        <option key={branch.branchKey} value={branch.branchKey}>
                          {branch.branchLabel}
                          {branch.accessRole === 'owner'
                            ? ' (Your branch)'
                            : ` (${branch.branchOwnerName} · ${branch.accessRole} access)`}
                        </option>
                      ))}
                    </select>
                    <p className="text-[12px] text-gs-muted">
                      Only confirmed members of this branch can see this event and reply.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-gs-border bg-gs-bg px-3 py-2.5 text-[13px] text-gs-muted">
                    Branch scope: <strong className="font-semibold text-gs-text">{editingEvent.branchLabel}</strong>
                  </div>
                )}

                {/* Title */}
                <div>
                  <label
                    htmlFor="event-title-input"
                    className="block text-[12px] font-semibold text-gs-muted uppercase tracking-wide mb-1"
                  >
                    Title <span className="text-gs-error-fg">*</span>
                  </label>
                  <input
                    id="event-title-input"
                    type="text"
                    required
                    maxLength={140}
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder={
                      formType === 'memorial'
                        ? 'e.g. Memorial gathering for Elder Okafor'
                        : formType === 'wedding'
                          ? 'e.g. Chinedu & Adaora Traditional Marriage'
                          : formType === 'reunion'
                            ? 'e.g. Annual Home Town Family Reunion'
                            : formType === 'birthday'
                              ? 'e.g. Mama 70th Birthday Dinner'
                              : 'e.g. Family naming ceremony'
                    }
                    className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                  />
                </div>

                {/* Date & Place */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="event-date-input"
                      className="block text-[12px] font-semibold text-gs-muted uppercase tracking-wide mb-1"
                    >
                      Date <span className="text-gs-error-fg">*</span>
                    </label>
                    <input
                      id="event-date-input"
                      type="date"
                      required
                      value={formDate}
                      onChange={(e) => setFormDate(e.target.value)}
                      className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="event-place-input"
                      className="block text-[12px] font-semibold text-gs-muted uppercase tracking-wide mb-1"
                    >
                      Place
                    </label>
                    <input
                      id="event-place-input"
                      type="text"
                      maxLength={160}
                      value={formPlace}
                      onChange={(e) => setFormPlace(e.target.value)}
                      placeholder="Village, town, city, or family compound"
                      className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                    />
                  </div>
                </div>

                {/* Yearly Recurrence */}
                <label className="flex items-start gap-2.5 rounded-xl border border-gs-border bg-gs-bg p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={Boolean(editingEvent?.isAutoGenerated)}
                    checked={editingEvent?.isAutoGenerated ? true : formRecurrence === 'yearly'}
                    onChange={(e) => setFormRecurrence(e.target.checked ? 'yearly' : 'none')}
                    className="mt-0.5 h-4 w-4 rounded border-gs-border accent-gs-green"
                  />
                  <span className="text-[13px] text-gs-text leading-relaxed">
                    <strong className="font-semibold">Repeat every year</strong> on this month and day
                    {formType === 'memorial' ? ' as an annual remembrance date.' : '.'}
                  </span>
                </label>

                {/* Description */}
                <div>
                  <label
                    htmlFor="event-desc-input"
                    className="block text-[12px] font-semibold text-gs-muted uppercase tracking-wide mb-1"
                  >
                    {formType === 'memorial' ? 'Service details or remembrance note' : 'Description'}
                  </label>
                  <textarea
                    id="event-desc-input"
                    rows={3}
                    maxLength={1500}
                    value={formDescription}
                    onChange={(e) => setFormDescription(e.target.value)}
                    placeholder={
                      formType === 'memorial'
                        ? 'Share time, venue notes, dress code, or remembrance arrangements...'
                        : 'Share helpful details for family members (time, directions, notes)...'
                    }
                    className="w-full rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                  />
                </div>
              </div>

              <div className="shrink-0 bg-gs-bg px-4 sm:px-6 py-3 border-t border-gs-border flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingForm}
                  onClick={() => setModalOpen(false)}
                  className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-[14px] font-semibold text-gs-text hover:bg-gs-field"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="min-h-11 rounded-full bg-gs-green px-5 py-2 text-[14px] font-semibold text-white transition hover:opacity-95 disabled:opacity-60"
                >
                  {savingForm
                    ? 'Saving...'
                    : editingEvent
                      ? 'Save changes'
                      : formType === 'memorial'
                        ? 'Save memorial notice'
                        : 'Create event'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
