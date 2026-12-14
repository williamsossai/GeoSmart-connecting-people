import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  Check,
  Copy,
  Flag,
  HelpCircle,
  Lock,
  MapPin,
  Megaphone,
  MessageSquare,
  Pencil,
  Plus,
  Scale,
  Share2,
  ShieldAlert,
  SplitSquareHorizontal,
  Trash2,
} from 'lucide-react';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import {
  createCommunityNoticeFs,
  deleteOwnCommunityNoticeFs,
  reportCommunityNoticeFs,
  stewardModerateNoticeFs,
  updateOwnCommunityNoticeFs,
} from '../lib/firestore-repo.ts';
import type {
  CommunityMemberType,
  CommunityNotice,
  CommunityNoticeCategory,
  CommunityNoticeReportReason,
  CommunityNoticeStatus,
  Release2CommunityStatus,
} from '../types.ts';

interface CommunityNoticeBoardProps {
  uid: string;
  communityId: string;
  communityName: string;
  communityRulesText: string;
  communityStatus: Release2CommunityStatus;
  activationThreshold: number;
  progressPct: number;
  myMemberType: CommunityMemberType;
  isGovSteward: boolean;
  notices: CommunityNotice[];
  disputedNoticeIds?: Set<string>;
  onDisputeNotice?: (notice: CommunityNotice) => void;
  onOpenDisputeForRecord?: (recordId: string) => void;
  onOpenRules: () => void;
  onRefresh: (successMsg?: string) => Promise<void>;
}

const CATEGORY_OPTIONS: Array<{
  id: CommunityNoticeCategory;
  label: string;
  plural: string;
  hint: string;
}> = [
  {
    id: 'announcement',
    label: 'Announcement',
    plural: 'Announcements',
    hint: 'Community updates, seasonal messages, or heritage notices',
  },
  {
    id: 'event',
    label: 'Event',
    plural: 'Events',
    hint: 'Meetings, homecomings, ceremonies, or workdays',
  },
  {
    id: 'request',
    label: 'Request',
    plural: 'Requests',
    hint: 'Calls for volunteers, local support, or family inquiries',
  },
];

const REPORT_REASONS: Array<{ id: CommunityNoticeReportReason; label: string }> = [
  { id: 'inappropriate', label: 'Breaks community rules / inappropriate' },
  { id: 'privacy_concern', label: 'Privacy concern (shares private details)' },
  { id: 'harassment', label: 'Harassment or disrespectful conduct' },
  { id: 'inaccurate', label: 'Inaccurate or misleading claim' },
  { id: 'spam', label: 'Spam or unrelated solicitation' },
];

function formatCategoryLabel(category: CommunityNoticeCategory): string {
  if (category === 'event') return 'Event';
  if (category === 'request') return 'Request';
  return 'Announcement';
}

function formatReportReasonLabel(reason: CommunityNoticeReportReason): string {
  const match = REPORT_REASONS.find((r) => r.id === reason);
  return match ? match.label : 'Reported';
}

function formatDateTime(iso: string): string {
  if (!iso) return 'Just now';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function buildShareNoticeText(notice: CommunityNotice, communityName: string): string {
  const lines: string[] = [
    `[${formatCategoryLabel(notice.category).toUpperCase()}] ${notice.title}`,
    `Community: ${communityName}`,
    `Posted by: ${notice.authorName} (${
      notice.authorMemberType === 'extended' ? 'Extended member' : 'Resident'
    })`,
  ];
  if (notice.category === 'event') {
    if (notice.eventDate.trim()) {
      lines.push(`When: ${notice.eventDate.trim()}`);
    }
    if (notice.eventLocation.trim()) {
      lines.push(`Where: ${notice.eventLocation.trim()}`);
    }
  }
  lines.push('', notice.text.trim(), '', `— ${communityName} Notice Board`);
  return lines.join('\n');
}

function extractRuleClauseSuggestions(rulesText: string): string[] {
  const rawLines = rulesText
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\d.\-*•\s]+/, '').trim())
    .filter((line) => line.length >= 6);
  const unique = Array.from(new Set(rawLines.map((l) => l.slice(0, 140))));
  if (unique.length === 0) {
    return [
      'Respectful community conduct & accuracy',
      'Member privacy & consent protection',
      'No spam, solicitation, or off-topic posts',
    ];
  }
  return unique.slice(0, 4);
}

export const CommunityNoticeBoard: React.FC<CommunityNoticeBoardProps> = ({
  uid,
  communityId,
  communityName,
  communityRulesText,
  communityStatus,
  activationThreshold,
  progressPct,
  myMemberType,
  isGovSteward,
  notices,
  disputedNoticeIds,
  onDisputeNotice,
  onOpenDisputeForRecord,
  onOpenRules,
  onRefresh,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'all' | CommunityNoticeCategory>('all');
  const [localError, setLocalError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Compose / edit form state
  const [showForm, setShowForm] = useState(false);
  const [editingNotice, setEditingNotice] = useState<CommunityNotice | null>(null);
  const [noticeCategory, setNoticeCategory] = useState<CommunityNoticeCategory>('announcement');
  const [eventDate, setEventDate] = useState('');
  const [eventLocation, setEventLocation] = useState('');
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeText, setNoticeText] = useState('');
  const [noticeStatus, setNoticeStatus] = useState<CommunityNoticeStatus>('published');

  // Share as text panel state
  const [shareOpenId, setShareOpenId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Report modal state
  const [reportTarget, setReportTarget] = useState<CommunityNotice | null>(null);
  const [reportReason, setReportReason] = useState<CommunityNoticeReportReason>('inappropriate');
  const [reportDetails, setReportDetails] = useState('');

  // Steward moderation / removal under rules modal state
  const [stewardModTarget, setStewardModTarget] = useState<CommunityNotice | null>(null);
  const [stewardModDecision, setStewardModDecision] = useState<'removed' | 'flagged' | 'approved'>(
    'removed',
  );
  const [stewardRulesClause, setStewardRulesClause] = useState('');
  const [stewardReasonNote, setStewardReasonNote] = useState('');

  const ruleSuggestions = useMemo(
    () => extractRuleClauseSuggestions(communityRulesText),
    [communityRulesText],
  );

  const visiblePublishedNotices = useMemo(
    () => notices.filter((n) => n.status === 'published' && n.moderationState === 'approved'),
    [notices],
  );

  const filteredPublishedNotices = useMemo(() => {
    if (categoryFilter === 'all') return visiblePublishedNotices;
    return visiblePublishedNotices.filter((n) => n.category === categoryFilter);
  }, [visiblePublishedNotices, categoryFilter]);

  const categoryCounts = useMemo(() => {
    const counts = {
      all: visiblePublishedNotices.length,
      announcement: 0,
      event: 0,
      request: 0,
    };
    for (const n of visiblePublishedNotices) {
      counts[n.category] = (counts[n.category] || 0) + 1;
    }
    return counts;
  }, [visiblePublishedNotices]);

  const myNotices = useMemo(
    () => notices.filter((n) => n.authorUid === uid),
    [notices, uid],
  );

  const removedOrFlaggedForStewards = useMemo(
    () =>
      notices.filter(
        (n) =>
          n.status !== 'draft' &&
          (n.moderationState === 'removed' || n.moderationState === 'flagged'),
      ),
    [notices],
  );

  const openNewForm = () => {
    setLocalError(null);
    setEditingNotice(null);
    setNoticeCategory(categoryFilter === 'all' ? 'announcement' : categoryFilter);
    setEventDate('');
    setEventLocation('');
    setNoticeTitle('');
    setNoticeText('');
    setNoticeStatus('published');
    setShowForm(true);
  };

  const openEditForm = (notice: CommunityNotice) => {
    setLocalError(null);
    setEditingNotice(notice);
    setNoticeCategory(notice.category);
    setEventDate(notice.eventDate);
    setEventLocation(notice.eventLocation);
    setNoticeTitle(notice.title);
    setNoticeText(notice.text);
    setNoticeStatus(notice.status);
    setShowForm(true);
  };

  const handleSaveNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('save_notice');
    setLocalError(null);
    try {
      if (editingNotice) {
        await updateOwnCommunityNoticeFs(communityId, editingNotice.id, {
          category: noticeCategory,
          eventDate,
          eventLocation,
          title: noticeTitle,
          text: noticeText,
          status: noticeStatus,
        });
      } else {
        await createCommunityNoticeFs(uid, communityId, {
          category: noticeCategory,
          eventDate,
          eventLocation,
          title: noticeTitle,
          text: noticeText,
          status: noticeStatus,
        });
      }
      const wasDraft = noticeStatus === 'draft';
      setShowForm(false);
      setEditingNotice(null);
      setNoticeTitle('');
      setNoticeText('');
      setEventDate('');
      setEventLocation('');
      await onRefresh(
        wasDraft
          ? 'Saved as a private draft.'
          : 'Posted to the confirmed-members notice board.',
      );
    } catch (err) {
      setLocalError(formatFirestoreUiError(err, 'Could not save this notice.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteOwnNotice = async (notice: CommunityNotice) => {
    setBusyKey(`del_${notice.id}`);
    setLocalError(null);
    try {
      await deleteOwnCommunityNoticeFs(communityId, notice.id);
      await onRefresh('Notice removed.');
    } catch (err) {
      setLocalError(formatFirestoreUiError(err, 'Could not delete this notice.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleCopyShareText = async (notice: CommunityNotice) => {
    const shareText = buildShareNoticeText(notice, communityName);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(shareText);
      } else {
        const el = document.getElementById(`share-notice-text-${notice.id}`) as HTMLTextAreaElement | null;
        if (el) {
          el.select();
          document.execCommand('copy');
        }
      }
      setCopiedId(notice.id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === notice.id ? null : cur));
      }, 4000);
    } catch {
      const el = document.getElementById(`share-notice-text-${notice.id}`) as HTMLTextAreaElement | null;
      if (el) {
        el.focus();
        el.select();
      }
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget) return;
    setBusyKey(`report_${reportTarget.id}`);
    setLocalError(null);
    try {
      await reportCommunityNoticeFs(
        uid,
        communityId,
        reportTarget.id,
        reportReason,
        reportDetails,
      );
      const title = reportTarget.title;
      setReportTarget(null);
      setReportDetails('');
      setReportReason('inappropriate');
      await onRefresh(`Reported "${title}" to the community stewards for review.`);
    } catch (err) {
      setLocalError(formatFirestoreUiError(err, 'Could not submit report.'));
    } finally {
      setBusyKey(null);
    }
  };

  const openStewardModModal = (
    notice: CommunityNotice,
    defaultDecision: 'removed' | 'flagged' | 'approved' = 'removed',
  ) => {
    setLocalError(null);
    setStewardModTarget(notice);
    setStewardModDecision(defaultDecision);
    setStewardRulesClause(ruleSuggestions[0] || 'Published community rules');
    setStewardReasonNote('');
  };

  const handleSubmitStewardMod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stewardModTarget) return;
    setBusyKey(`stew_mod_${stewardModTarget.id}`);
    setLocalError(null);
    try {
      await stewardModerateNoticeFs(uid, communityId, stewardModTarget.id, {
        decision: stewardModDecision,
        rulesClause: stewardRulesClause,
        reasonNote: stewardReasonNote,
      });
      const title = stewardModTarget.title;
      const decision = stewardModDecision;
      setStewardModTarget(null);
      setStewardRulesClause('');
      setStewardReasonNote('');
      await onRefresh(
        decision === 'removed'
          ? `Removed "${title}" under community rules and logged the action for all stewards.`
          : decision === 'flagged'
            ? `Flagged "${title}" and logged the review for all stewards.`
            : `Cleared reports on "${title}" and logged the review.`,
      );
    } catch (err) {
      setLocalError(formatFirestoreUiError(err, 'Could not complete steward action.'));
    } finally {
      setBusyKey(null);
    }
  };

  if (communityStatus === 'forming') {
    return (
      <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-2xs text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <div className="space-y-1.5 max-w-lg mx-auto">
          <h2 className="text-base sm:text-lg font-bold text-slate-900">
            Notice Board Locked Until Activation
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            The community notice board unlocks once {activationThreshold} confirmed, consenting
            members join and the community activates.
          </p>
        </div>
        <div className="max-w-md mx-auto space-y-1.5 text-left">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700">Activation progress</span>
            <span className="font-bold text-[#05224C] tabular-nums">{progressPct}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="Community activation progress"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2.5 w-full rounded-sm bg-slate-200 overflow-hidden"
          >
            <div className="h-full bg-[#05224C] transition-all" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {localError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs sm:text-sm text-red-900 flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <p className="flex-1">{localError}</p>
        </div>
      )}

      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              Community Notice Board
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              Announcements, events, and requests visible strictly to confirmed members of{' '}
              <span className="font-semibold text-slate-800">{communityName}</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={openNewForm}
            className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0 transition"
          >
            <Plus className="w-4 h-4" />
            <span>Post a notice</span>
          </button>
        </div>

        {/* Confirmed-member privacy & rules bar */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-700">
          <div className="flex items-start sm:items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-[#05224C] shrink-0 mt-0.5 sm:mt-0" />
            <span>
              Confirmed members only · Posts show whether the author is a{' '}
              <span className="font-semibold text-slate-900">Resident</span> or{' '}
              <span className="font-semibold text-slate-900">Extended member</span> and can be
              reported.
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenRules}
            className="min-h-9 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-[#05224C] inline-flex items-center gap-1.5 shrink-0 self-start sm:self-auto"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Read community rules</span>
          </button>
        </div>

        {/* Compose / Edit Form */}
        {showForm && (
          <form
            onSubmit={handleSaveNotice}
            className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {editingNotice ? 'Edit your notice' : 'Post to Notice Board'}
                </h3>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Posting as{' '}
                  <span className="font-semibold text-[#05224C]">
                    {myMemberType === 'extended' ? 'Extended member' : 'Resident'}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditingNotice(null);
                }}
                className="min-h-10 px-2.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase mb-1.5">
                Category
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {CATEGORY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setNoticeCategory(opt.id)}
                    className={`min-h-11 p-2.5 rounded-xl border text-left transition ${
                      noticeCategory === opt.id
                        ? 'border-[#05224C] bg-[#05224C]/5 ring-1 ring-[#05224C]'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-xs font-bold text-slate-900">{opt.label}</p>
                    <p className="text-[11px] text-slate-600 mt-0.5">{opt.hint}</p>
                  </button>
                ))}
              </div>
            </div>

            {noticeCategory === 'event' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Date &amp; time (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    placeholder="e.g. Saturday 20 Dec, 10:00 AM"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Location / meeting place (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={140}
                    value={eventLocation}
                    onChange={(e) => setEventLocation(e.target.value)}
                    placeholder="e.g. Community Hall, Central Ward"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                Title
              </label>
              <input
                type="text"
                required
                maxLength={140}
                value={noticeTitle}
                onChange={(e) => setNoticeTitle(e.target.value)}
                placeholder={
                  noticeCategory === 'event'
                    ? 'e.g. Annual homecoming planning meeting'
                    : noticeCategory === 'request'
                      ? 'e.g. Looking for elders to share ward history'
                      : 'e.g. Road repair update near the market'
                }
                className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                Message
              </label>
              <textarea
                rows={4}
                required
                maxLength={4000}
                value={noticeText}
                onChange={(e) => setNoticeText(e.target.value)}
                placeholder="Write clearly for community members. Avoid posting private phone numbers or home addresses without consent."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                Visibility
              </label>
              <select
                value={noticeStatus}
                onChange={(e) => setNoticeStatus(e.target.value as CommunityNoticeStatus)}
                className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                <option value="published">Publish to Notice Board (confirmed members)</option>
                <option value="draft">Save as private draft</option>
              </select>
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditingNotice(null);
                }}
                className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyKey === 'save_notice'}
                className="w-full sm:flex-1 min-h-11 px-5 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold disabled:opacity-50"
              >
                {busyKey === 'save_notice'
                  ? 'Saving…'
                  : editingNotice
                    ? 'Save changes'
                    : noticeStatus === 'draft'
                      ? 'Save draft'
                      : 'Publish notice'}
              </button>
            </div>
          </form>
        )}

        {/* Category filter bar */}
        <div
          className="grid grid-cols-2 sm:grid-cols-4 gap-2"
          role="group"
          aria-label="Filter notices by category"
        >
          {(
            [
              { id: 'all', label: `All (${categoryCounts.all})` },
              { id: 'announcement', label: `Announcements (${categoryCounts.announcement})` },
              { id: 'event', label: `Events (${categoryCounts.event})` },
              { id: 'request', label: `Requests (${categoryCounts.request})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`min-h-11 px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                categoryFilter === tab.id
                  ? 'bg-[#05224C] text-white border-[#05224C]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Notice cards */}
        {filteredPublishedNotices.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-600">
            {categoryFilter === 'all'
              ? 'No notices have been posted yet. Be the first confirmed member to share an announcement, event, or request.'
              : `No ${formatCategoryLabel(categoryFilter).toLowerCase()}s posted yet.`}
          </div>
        ) : (
          <div className="space-y-3.5">
            {filteredPublishedNotices.map((notice) => {
              const isShareOpen = shareOpenId === notice.id;
              const isCopied = copiedId === notice.id;
              const shareText = buildShareNoticeText(notice, communityName);
              const encodedBody = encodeURIComponent(shareText);
              const isExtended = notice.authorMemberType === 'extended';
              const categoryAccentClass =
                notice.category === 'event'
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : notice.category === 'request'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-slate-300 bg-slate-100 text-[#05224C]';

              return (
                <article
                  key={notice.id}
                  className="rounded-xl border border-slate-200 p-4 sm:p-5 bg-white space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold uppercase tracking-wide ${categoryAccentClass}`}
                      >
                        {notice.category === 'event' ? (
                          <Calendar className="w-3 h-3" />
                        ) : notice.category === 'request' ? (
                          <HelpCircle className="w-3 h-3" />
                        ) : (
                          <Megaphone className="w-3 h-3" />
                        )}
                        <span>{formatCategoryLabel(notice.category)}</span>
                      </span>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                          isExtended
                            ? 'border-sky-200 bg-sky-50 text-sky-900'
                            : 'border-slate-200 bg-slate-50 text-slate-800'
                        }`}
                      >
                        {isExtended ? 'Extended member' : 'Resident'}
                      </span>
                    </div>
                    <span className="text-xs text-slate-500">
                      {formatDateTime(notice.createdAt)}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900">
                      {notice.title}
                    </h3>

                    {notice.category === 'event' &&
                      (notice.eventDate.trim() || notice.eventLocation.trim()) && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-amber-950">
                          {notice.eventDate.trim() && (
                            <span className="inline-flex items-center gap-1.5 font-medium">
                              <Calendar className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                              <span>{notice.eventDate}</span>
                            </span>
                          )}
                          {notice.eventLocation.trim() && (
                            <span className="inline-flex items-center gap-1.5 font-medium">
                              <MapPin className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                              <span>{notice.eventLocation}</span>
                            </span>
                          )}
                        </div>
                      )}

                    <p className="text-xs sm:text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                      {notice.text}
                    </p>
                  </div>

                  <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>
                      Posted by{' '}
                      <span className="font-semibold text-slate-900">{notice.authorName}</span>
                    </span>
                    <span className="text-slate-300">·</span>
                    <span>
                      {isExtended ? 'Extended community member' : 'Resident community member'}
                    </span>
                  </div>

                  {/* Steward-only visibility on member reports */}
                  {isGovSteward && notice.reportCount > 0 && (
                    <div className="rounded-lg border border-red-200 bg-red-50/80 p-3 space-y-1.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-red-900 inline-flex items-center gap-1.5">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>
                            {notice.reportCount}{' '}
                            {notice.reportCount === 1 ? 'member report' : 'member reports'}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => openStewardModModal(notice, 'removed')}
                          className="text-[11px] font-bold text-[#05224C] underline"
                        >
                          Review &amp; take action
                        </button>
                      </div>
                      {notice.reports && notice.reports.length > 0 && (
                        <ul className="space-y-1 text-[11px] text-red-950">
                          {notice.reports.slice(0, 3).map((rep) => (
                            <li key={rep.id}>
                              <span className="font-semibold">
                                {formatReportReasonLabel(rep.reason)}
                              </span>
                              {rep.details ? ` — "${rep.details}"` : ''} ({rep.reporterName})
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                    {disputedNoticeIds?.has(notice.id) && (
                      <div className="rounded-lg border border-amber-300 bg-amber-50/70 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                        <span className="font-semibold inline-flex items-center gap-1.5">
                          <SplitSquareHorizontal className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                          <span>Contested — dispute recorded on this notice</span>
                        </span>
                        {onOpenDisputeForRecord && (
                          <button
                            type="button"
                            onClick={() => onOpenDisputeForRecord(notice.id)}
                            className="text-xs font-bold text-[#05224C] underline"
                          >
                            View dispute
                          </button>
                        )}
                      </div>
                    )}

                    {/* Actions: Share as text, Report, Dispute, Steward remove under rules */}
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShareOpenId(isShareOpen ? null : notice.id)}
                        className={`min-h-11 px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                          isShareOpen
                            ? 'border-[#05224C] bg-[#05224C] text-white'
                            : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Share as text</span>
                      </button>

                      {notice.myReport ? (
                        <span className="min-h-11 px-3 py-2 rounded-xl border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-900 inline-flex items-center gap-1.5">
                          <Flag className="w-3.5 h-3.5" />
                          <span>Reported</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setLocalError(null);
                            setReportTarget(notice);
                            setReportReason('inappropriate');
                            setReportDetails('');
                          }}
                          className="min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                        >
                          <Flag className="w-3.5 h-3.5" />
                          <span>Report</span>
                        </button>
                      )}

                      {onDisputeNotice && (
                        <button
                          type="button"
                          onClick={() => onDisputeNotice(notice)}
                          className="min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                        >
                          <Scale className="w-3.5 h-3.5" />
                          <span>Dispute claim</span>
                        </button>
                      )}

                      {isGovSteward && (
                        <button
                          type="button"
                          onClick={() => openStewardModModal(notice, 'removed')}
                          className="min-h-11 px-3.5 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-700 inline-flex items-center gap-1.5 sm:ml-auto"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Remove under rules</span>
                        </button>
                      )}
                    </div>

                  {/* Inline Share-as-Text Panel for SMS & WhatsApp */}
                  {isShareOpen && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold text-slate-900">
                          Ready to paste into SMS or WhatsApp
                        </p>
                        {isCopied && (
                          <span className="text-[11px] font-semibold text-emerald-800 inline-flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" />
                            <span>Copied — paste into SMS or WhatsApp</span>
                          </span>
                        )}
                      </div>
                      <textarea
                        id={`share-notice-text-${notice.id}`}
                        readOnly
                        rows={6}
                        value={shareText}
                        onFocus={(e) => e.currentTarget.select()}
                        aria-label="Plain text notice for SMS or WhatsApp"
                        className="w-full px-3 py-2 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg font-mono leading-relaxed"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopyShareText(notice)}
                          className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>{isCopied ? 'Copied' : 'Copy text'}</span>
                        </button>
                        <a
                          href={`sms:?body=${encodedBody}`}
                          className="min-h-11 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>Open in SMS</span>
                        </a>
                        <a
                          href={`https://wa.me/?text=${encodedBody}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-11 px-4 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-900 inline-flex items-center gap-1.5"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>Share on WhatsApp</span>
                        </a>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Author's own notices (including drafts, edits, and any removed notice explanations) */}
      {myNotices.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-3">
          <h2 className="text-sm sm:text-base font-bold text-slate-900">
            Your Notices ({myNotices.length})
          </h2>
          <div className="space-y-2.5">
            {myNotices.map((notice) => (
              <div
                key={notice.id}
                className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/70 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-slate-900">{notice.title}</span>
                    <span className="text-slate-400">·</span>
                    <span className="font-semibold text-slate-700">
                      {formatCategoryLabel(notice.category)}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="font-semibold text-slate-700">
                      {notice.status === 'draft'
                        ? 'Private draft'
                        : notice.moderationState === 'approved'
                          ? 'Live on board'
                          : notice.moderationState === 'flagged'
                            ? 'Flagged for revision'
                            : notice.moderationState === 'removed'
                              ? 'Removed under community rules'
                              : 'Pending review'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 line-clamp-2">{notice.text}</p>
                  {(notice.rulesClause || notice.moderationNote) && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-950 space-y-0.5">
                      {notice.rulesClause && (
                        <p>
                          <span className="font-bold">Community rule cited:</span>{' '}
                          {notice.rulesClause}
                        </p>
                      )}
                      {notice.moderationNote && (
                        <p>
                          <span className="font-bold">Steward reason:</span>{' '}
                          {notice.moderationNote}
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  {notice.moderationState !== 'removed' && (
                    <button
                      type="button"
                      onClick={() => openEditForm(notice)}
                      className="min-h-11 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyKey === `del_${notice.id}`}
                    onClick={() => void handleDeleteOwnNotice(notice)}
                    className="min-h-11 px-3 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-700 inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{busyKey === `del_${notice.id}` ? 'Deleting…' : 'Delete'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Steward-only visibility of removed / flagged posts under community rules */}
      {isGovSteward && removedOrFlaggedForStewards.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              Steward Moderation Record ({removedOrFlaggedForStewards.length})
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Posts removed or flagged under community rules. Every action is permanently recorded in
              the Steward Action Log.
            </p>
          </div>
          <div className="space-y-2.5">
            {removedOrFlaggedForStewards.map((notice) => (
              <div
                key={notice.id}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900">{notice.title}</span>
                    <span className="font-semibold text-red-800 capitalize">
                      {notice.moderationState}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    By {notice.authorName} (
                    {notice.authorMemberType === 'extended' ? 'Extended member' : 'Resident'})
                  </span>
                </div>
                {notice.rulesClause && (
                  <p className="text-[11px] text-slate-800">
                    <span className="font-semibold">Rule cited:</span> {notice.rulesClause}
                  </p>
                )}
                {notice.moderationNote && (
                  <p className="text-[11px] text-slate-700">
                    <span className="font-semibold">Reason logged:</span> {notice.moderationNote}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* MODAL: Report Notice */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h3 className="font-bold text-base truncate">Report Notice</h3>
                <p className="text-xs text-slate-200 mt-0.5 truncate">
                  Sent confidentially to {communityName} stewards
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setReportTarget(null)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-slate-200 hover:text-white font-bold"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSubmitReport} className="p-5 space-y-4 overflow-y-auto">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                <p className="font-bold text-slate-900">{reportTarget.title}</p>
                <p className="text-slate-600">
                  Posted by {reportTarget.authorName} (
                  {reportTarget.authorMemberType === 'extended' ? 'Extended member' : 'Resident'})
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Reason for reporting
                </label>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value as CommunityNoticeReportReason)}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  {REPORT_REASONS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Additional details (optional)
                </label>
                <textarea
                  rows={3}
                  maxLength={600}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Explain briefly which community rule or concern applies."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setReportTarget(null)}
                  className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === `report_${reportTarget.id}`}
                  className="w-full sm:flex-1 min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {busyKey === `report_${reportTarget.id}` ? 'Submitting…' : 'Submit report'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Steward Remove / Moderate Notice Under Community Rules (Logged) */}
      {stewardModTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="max-w-lg w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h3 className="font-bold text-base truncate">
                  Moderate Notice Under Community Rules
                </h3>
                <p className="text-xs text-slate-200 mt-0.5 truncate">
                  Action is permanently logged for all community stewards
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setStewardModTarget(null)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-slate-200 hover:text-white font-bold"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSubmitStewardMod} className="p-5 space-y-4 overflow-y-auto">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                <p className="font-bold text-slate-900">{stewardModTarget.title}</p>
                <p className="text-slate-700 whitespace-pre-wrap line-clamp-4">
                  {stewardModTarget.text}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Steward action
                </label>
                <select
                  value={stewardModDecision}
                  onChange={(e) =>
                    setStewardModDecision(
                      e.target.value as 'removed' | 'flagged' | 'approved',
                    )
                  }
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  <option value="removed">Remove post under community rules (logged)</option>
                  <option value="flagged">Flag post for author revision (logged)</option>
                  <option value="approved">Keep live &amp; record report review (logged)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Community rule clause
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={200}
                  value={stewardRulesClause}
                  onChange={(e) => setStewardRulesClause(e.target.value)}
                  placeholder="Cite the community rule clause that applies"
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
                {ruleSuggestions.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {ruleSuggestions.map((clause) => (
                      <button
                        key={clause}
                        type="button"
                        onClick={() => setStewardRulesClause(clause)}
                        className="px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] text-slate-700 text-left"
                      >
                        {clause}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Reason logged to Steward Action Log
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  maxLength={400}
                  value={stewardReasonNote}
                  onChange={(e) => setStewardReasonNote(e.target.value)}
                  placeholder="Explain why this notice is removed, flagged, or kept under the rule cited above."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setStewardModTarget(null)}
                  className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === `stew_mod_${stewardModTarget.id}`}
                  className={`w-full sm:flex-1 min-h-11 px-4 py-2 rounded-xl text-white text-sm font-semibold disabled:opacity-50 ${
                    stewardModDecision === 'removed'
                      ? 'bg-red-700 hover:bg-red-800'
                      : 'bg-[#05224C] hover:bg-[#07306b]'
                  }`}
                >
                  {busyKey === `stew_mod_${stewardModTarget.id}`
                    ? 'Logging action…'
                    : stewardModDecision === 'removed'
                      ? 'Remove & Log Action'
                      : 'Record Steward Decision'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
