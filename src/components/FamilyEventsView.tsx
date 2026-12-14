import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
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
}

export const FamilyEventsView: React.FC<FamilyEventsViewProps> = ({
  headerAction,
  topSlot,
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
  const [formBranchKey, setFormBranchKey] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formDate, setFormDate] = useState('');
  const [formPlace, setFormPlace] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formRecurrence, setFormRecurrence] = useState<FamilyEventRecurrence>('none');
  const [savingForm, setSavingForm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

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
        setFormBranchKey(loadedBranches[0].branchKey);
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
        setModalOpen(false);
        await loadEventsData();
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

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 sm:items-end">
        <div className="min-w-0 space-y-1">
          <h1 className="text-xl sm:text-3xl font-bold text-[#05224C] tracking-tight">
            Family events
          </h1>
          <p className="hidden sm:block text-sm text-slate-600 max-w-2xl">
            Private branch events for birthdays, weddings, reunions, and memorials. Only relatives in the selected branch can view or reply.
          </p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {headerAction}
          <button
            type="button"
            onClick={openCreateModal}
            disabled={accessibleBranches.length === 0}
            className="inline-flex min-h-11 sm:min-h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#05224C] hover:bg-[#07306b] px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white transition shadow-xs disabled:opacity-50 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span className="sm:hidden">New</span>
            <span className="hidden sm:inline">New event</span>
          </button>
        </div>
      </div>

      {topSlot}

      {/* Automatic Birthday & Anniversary info strip */}
      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 flex items-start gap-2.5">
        <Cake className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Recurring birthdays and anniversaries appear here automatically when someone sets their Birthday or Anniversary date on My Profile and shares it with <strong className="font-semibold text-slate-800">Kin</strong>. Dates set to Private never create family reminders.
        </p>
      </div>

      {notice && (
        <div
          role="status"
          className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="sm:hidden">
          <select
            aria-label="Filter family events"
            value={filterTab}
            onChange={(e) => setFilterTab(e.target.value as EventFilterTab)}
            className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#05224C]"
          >
            <option value="all">All events</option>
            <option value="upcoming">Upcoming</option>
            <option value="milestones">Birthdays &amp; anniversaries</option>
            <option value="gatherings">Weddings &amp; reunions</option>
            <option value="memorial">Memorials</option>
          </select>
        </div>

        <div
          role="group"
          aria-label="Filter family events"
          className="hidden sm:flex flex-wrap gap-1.5"
        >
          {(
            [
              { id: 'all', label: 'All events' },
              { id: 'upcoming', label: 'Upcoming' },
              { id: 'milestones', label: 'Birthdays & anniversaries' },
              { id: 'gatherings', label: 'Weddings & reunions' },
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
                className={`min-h-10 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'border-[#05224C] bg-[#05224C] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {branchFilterOptions.length > 1 && (
          <div className="flex items-center gap-2">
            <label htmlFor="branch-event-filter" className="text-xs font-semibold text-slate-600 shrink-0">
              Branch:
            </label>
            <select
              id="branch-event-filter"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#05224C]"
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
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
          Loading family events...
        </div>
      ) : filteredEvents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
            <CalendarDays className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-sm sm:text-base font-bold text-[#05224C]">
              {events.length === 0 ? 'No family events yet' : 'No matching events'}
            </h2>
            <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
              {events.length === 0
                ? 'Create a birthday, wedding, reunion, memorial, or other family event scoped to any branch you own or can contribute to.'
                : 'Try another filter or branch above, or create a new family event.'}
            </p>
          </div>
          {accessibleBranches.length > 0 && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] px-4 py-2 text-xs font-semibold text-white transition"
            >
              <Plus className="w-4 h-4" />
              <span>Create family event</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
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
                className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${
                  isMemorial
                    ? 'border-slate-300 bg-slate-50/70'
                    : 'border-slate-200 bg-white'
                }`}
              >
                {/* Card Top Meta & Actions */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold text-slate-600">
                      <span className={isMemorial ? 'text-slate-700' : 'text-sky-800'}>
                        {eventTypeDisplay}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span>{ev.branchLabel}</span>
                      {ev.recurrence === 'yearly' && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-500 font-medium">
                            <RefreshCw className="w-3 h-3" />
                            <span>Yearly</span>
                          </span>
                        </>
                      )}
                    </div>

                    <h2
                      className={`text-base sm:text-lg font-bold tracking-tight ${
                        isMemorial ? 'text-slate-900' : 'text-[#05224C]'
                      }`}
                    >
                      {ev.title}
                    </h2>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                        <CalendarDays className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span>{formatFriendlyDateYmd(ev.date)}</span>
                      </span>

                      {ev.place && (
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          <span>{ev.place}</span>
                        </span>
                      )}

                      <span className="inline-flex items-center gap-1.5 text-slate-500">
                        {isMemorial ? (
                          <HeartHandshake className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        ) : (
                          <Users className="w-3.5 h-3.5 text-slate-500 shrink-0" />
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
                        className="min-h-10 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition"
                      >
                        <Share2 className="w-3.5 h-3.5 text-sky-700" />
                        <span>{shareOpen ? 'Hide invite' : 'Share invite'}</span>
                      </button>
                    )}

                    {ev.canEdit && (
                      <button
                        type="button"
                        aria-label={`Edit ${ev.title}`}
                        onClick={() => openEditModal(ev)}
                        className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {ev.canDelete && confirmDeleteId !== ev.id && (
                      <button
                        type="button"
                        aria-label={`Remove ${ev.title}`}
                        onClick={() => setConfirmDeleteId(ev.id)}
                        className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-red-50 hover:border-red-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-red-700 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline delete confirmation */}
                {confirmDeleteId === ev.id && (
                  <div className="rounded-xl border border-red-200 bg-red-50/70 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                    <span className="text-red-900 font-medium">
                      Remove this {isMemorial ? 'memorial notice' : 'event'} and all its RSVP replies?
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={deletingId === ev.id}
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === ev.id}
                        onClick={() => void handleDeleteEvent(ev.id)}
                        className="min-h-10 rounded-lg bg-red-700 hover:bg-red-800 px-3 py-1.5 font-semibold text-white disabled:opacity-60"
                      >
                        {deletingId === ev.id ? 'Removing...' : 'Confirm remove'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Event description */}
                {ev.description && (
                  <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                    {ev.description}
                  </p>
                )}

                {isMemorial && (
                  <p className="text-xs text-slate-500">
                    In remembrance — respectful attendance details only.
                  </p>
                )}

                {/* RSVP Section (no reactions or emoji prompts) */}
                {ev.canRsvp ? (
                  <div className="pt-3 border-t border-slate-200/80 space-y-2.5">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-xs font-semibold text-slate-700">
                        {isMemorial ? 'Attendance response' : 'Your RSVP'}
                      </span>

                      <div
                        role="group"
                        aria-label={isMemorial ? 'Memorial attendance response' : 'Event RSVP'}
                        className="grid grid-cols-3 gap-1.5 sm:inline-flex"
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
                              className={`min-h-11 rounded-lg border px-3 py-2 text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 ${
                                selected
                                  ? isMemorial
                                    ? 'border-slate-700 bg-slate-800 text-white'
                                    : 'border-[#05224C] bg-[#05224C] text-white'
                                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                              } disabled:opacity-60`}
                            >
                              <span>{isBusy ? '...' : opt.label}</span>
                              <span
                                className={`tabular-nums text-[11px] ${
                                  selected ? 'text-white/80' : 'text-slate-500'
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
                          className="text-xs font-semibold text-sky-800 hover:text-[#05224C]"
                        >
                          {attendeesOpen
                            ? 'Hide responses'
                            : `View ${totalReplies} ${totalReplies === 1 ? 'response' : 'responses'}`}
                        </button>

                        {attendeesOpen && (
                          <div className="rounded-xl border border-slate-200 bg-slate-50/70 divide-y divide-slate-200/70">
                            {ev.rsvps.map((rsvp) => (
                              <div
                                key={rsvp.uid}
                                className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                              >
                                <span className="font-medium text-slate-800">
                                  {rsvp.uid === currentUser?.uid ? `${rsvp.responderName} (You)` : rsvp.responderName}
                                </span>
                                <span className="font-semibold text-slate-600">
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
                  <p className="pt-2 border-t border-slate-200/80 text-xs text-slate-500">
                    Automatic reminder from {ev.creatorName}'s visible profile date.
                  </p>
                )}

                {/* Share-as-text Invitation Panel (SMS / WhatsApp / Copy) */}
                {shareOpen && !ev.isDerivedKinDate && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800">
                        Share {isMemorial ? 'memorial notice' : 'event invitation'} as text
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleExpandedSet(setExpandedShareIds, ev.id)}
                        className="text-xs font-medium text-slate-500 hover:text-slate-800"
                      >
                        Close
                      </button>
                    </div>

                    <textarea
                      readOnly
                      rows={5}
                      value={shareText}
                      aria-label="Invitation message text"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700 leading-relaxed focus:outline-none"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyShareText(ev.id, shareText)}
                        className="min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-800 transition"
                      >
                        {copiedEventId === ev.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Copied text</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-slate-600" />
                            <span>Copy text</span>
                          </>
                        )}
                      </button>

                      <a
                        href={buildWhatsAppShareHref(shareText)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-3 py-2 text-xs font-semibold text-emerald-900 transition"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Share on WhatsApp</span>
                      </a>

                      <a
                        href={buildSmsShareHref(shareText)}
                        className="min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 px-3 py-2 text-xs font-semibold text-[#05224C] transition"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Share via SMS</span>
                      </a>
                    </div>

                    <p className="text-[11px] text-slate-500">
                      Only relatives who belong to <strong className="font-semibold text-slate-700">{ev.branchLabel}</strong> can open and reply to this event inside GeoSmart.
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
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !savingForm) setModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="family-event-modal-title"
            className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="shrink-0 bg-[#05224C] px-4 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CalendarDays className="w-5 h-5 text-sky-300 shrink-0" />
                <h2 id="family-event-modal-title" className="text-base sm:text-lg font-bold truncate">
                  {editingEvent ? 'Edit family event' : 'New family event'}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                disabled={savingForm}
                onClick={() => setModalOpen(false)}
                className="min-h-10 min-w-10 rounded-lg flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="flex flex-col min-h-0 flex-1 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
                {formError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                {/* Event Type */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide">
                    Event type
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    {EVENT_TYPE_OPTIONS.map((opt) => {
                      const active = formType === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={Boolean(editingEvent?.isAutoGenerated)}
                          onClick={() => setFormType(opt.value)}
                          className={`min-h-11 rounded-lg border px-2.5 py-2 text-xs font-semibold transition ${
                            active
                              ? 'border-[#05224C] bg-[#05224C] text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          } disabled:opacity-60`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-500">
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
                      className="block text-xs font-semibold text-slate-700 uppercase tracking-wide"
                    >
                      Visible to branch <span className="text-red-500">*</span>
                    </label>
                    <select
                      id="event-branch-select"
                      required
                      value={formBranchKey}
                      onChange={(e) => setFormBranchKey(e.target.value)}
                      className="w-full min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#05224C]"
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
                    <p className="text-[11px] text-slate-500">
                      Only confirmed members of this branch can see this event and reply.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    Branch scope: <strong className="font-semibold text-slate-800">{editingEvent.branchLabel}</strong>
                  </div>
                )}

                {/* Title */}
                <div>
                  <label
                    htmlFor="event-title-input"
                    className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1"
                  >
                    Title <span className="text-red-500">*</span>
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
                    className="w-full min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#05224C]"
                  />
                </div>

                {/* Date & Place */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="event-date-input"
                      className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1"
                    >
                      Date <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="event-date-input"
                      type="date"
                      required
                      value={formDate}
                      onChange={(e) => setFormDate(e.target.value)}
                      className="w-full min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#05224C]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="event-place-input"
                      className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1"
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
                      className="w-full min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#05224C]"
                    />
                  </div>
                </div>

                {/* Yearly Recurrence */}
                <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={Boolean(editingEvent?.isAutoGenerated)}
                    checked={editingEvent?.isAutoGenerated ? true : formRecurrence === 'yearly'}
                    onChange={(e) => setFormRecurrence(e.target.checked ? 'yearly' : 'none')}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#05224C] focus:ring-[#05224C]"
                  />
                  <span className="text-xs text-slate-700 leading-relaxed">
                    <strong className="font-semibold text-slate-900">Repeat every year</strong> on this month and day
                    {formType === 'memorial' ? ' as an annual remembrance date.' : '.'}
                  </span>
                </label>

                {/* Description */}
                <div>
                  <label
                    htmlFor="event-desc-input"
                    className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1"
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
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#05224C]"
                  />
                </div>
              </div>

              <div className="shrink-0 bg-slate-50 px-4 sm:px-6 py-3 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={savingForm}
                  onClick={() => setModalOpen(false)}
                  className="min-h-11 px-4 py-2 text-xs sm:text-sm font-medium text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="min-h-11 rounded-xl bg-[#05224C] hover:bg-[#07306b] px-5 py-2 text-xs sm:text-sm font-semibold text-white transition disabled:opacity-60"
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
