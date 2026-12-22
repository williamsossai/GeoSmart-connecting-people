import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Filter, Search, ShieldCheck, X } from 'lucide-react';
import {
  adminUpdateUserStatusFs,
  getAdminDashboardDataFs,
} from '../../lib/firestore-repo.ts';
import { useTranslation } from '../../i18n/LanguageContext.tsx';

export interface AdminDirectoryUser {
  id: number;
  uid: string;
  email: string;
  displayName?: string | null;
  photoURL?: string | null;
  role: string;
  status: string;
  onboardingCompleted?: boolean;
  createdAt?: string | number | Date;
}

type PeopleStatusFilter = 'all' | 'active' | 'suspended';

interface PeopleAreaProps {
  totalAccountsCount?: number;
  refreshNonce?: number;
  onUserStatusChanged?: () => Promise<void> | void;
}

function getInitials(displayName?: string | null, email?: string): string {
  const source = (displayName || email || '?').trim();
  if (!source) return '?';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 1).toUpperCase();
}

export const PeopleArea: React.FC<PeopleAreaProps> = ({
  totalAccountsCount,
  refreshNonce = 0,
  onUserStatusChanged,
}) => {
  const { t } = useTranslation();

  const [usersList, setUsersList] = useState<AdminDirectoryUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<PeopleStatusFilter>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<AdminDirectoryUser | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const formatJoinedDate = (value?: string | number | Date): string => {
    if (!value) return t('admin.people.unknownDate');
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return t('admin.people.unknownDate');
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  };

  const loadUsers = useCallback(async (query: string) => {
    setLoading(true);
    try {
      const data = await getAdminDashboardDataFs(query);
      setUsersList(data.usersList as AdminDirectoryUser[]);
    } catch (err) {
      console.error('Failed to load user accounts:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers('');
  }, [loadUsers]);

  useEffect(() => {
    if (!refreshNonce) return;
    void loadUsers(searchQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshNonce]);

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await loadUsers(searchQuery);
  };

  const counts = useMemo(() => {
    let active = 0;
    let suspended = 0;
    for (const u of usersList) {
      if (u.status === 'suspended') suspended += 1;
      else active += 1;
    }
    return { all: usersList.length, active, suspended };
  }, [usersList]);

  const headerTotal =
    typeof totalAccountsCount === 'number' && totalAccountsCount >= usersList.length
      ? totalAccountsCount
      : usersList.length;

  const showSearchAndFilters =
    headerTotal >= 6 || searchQuery.trim().length > 0 || statusFilter !== 'all';

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return usersList.filter((u) => {
      if (statusFilter === 'active' && u.status === 'suspended') return false;
      if (statusFilter === 'suspended' && u.status !== 'suspended') return false;
      if (q) {
        const hay = `${u.displayName || ''} ${u.email || ''} ${u.id || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [usersList, statusFilter, searchQuery]);

  const accountCountLabel =
    headerTotal === 1
      ? t('admin.people.countSingular', { count: headerTotal })
      : t('admin.people.countPlural', { count: headerTotal });

  const filterOptions = [
    { id: 'all' as const, label: t('admin.people.filterAll'), count: counts.all },
    { id: 'active' as const, label: t('admin.people.filterActive'), count: counts.active },
    {
      id: 'suspended' as const,
      label: t('admin.people.filterSuspended'),
      count: counts.suspended,
    },
  ];

  const activeFilterOption = filterOptions.find((o) => o.id === statusFilter);

  const openUserSheet = (user: AdminDirectoryUser) => {
    setSelectedUser(user);
    setActionReason('');
    setActionError(null);
  };

  const closeUserSheet = () => {
    if (submitting) return;
    setSelectedUser(null);
    setActionReason('');
    setActionError(null);
  };

  const handleConfirmAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser || !actionReason.trim() || submitting) return;
    setSubmitting(true);
    setActionError(null);
    const newStatus = selectedUser.status === 'active' ? 'suspended' : 'active';
    try {
      await adminUpdateUserStatusFs(
        selectedUser.uid,
        selectedUser.id,
        newStatus,
        actionReason.trim(),
      );
      setSelectedUser(null);
      setActionReason('');
      await Promise.allSettled([
        loadUsers(searchQuery),
        Promise.resolve(onUserStatusChanged?.()),
      ]);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : t('admin.people.updateStatusError'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-3 pb-6 space-y-3">
      {/* Header: title and account count only (refresh lives in shared top bar) */}
      <div className="min-w-0">
        <h2 className="text-[24px] sm:text-[26px] font-bold leading-tight text-gs-text tracking-tight">
          {t('admin.people.title')}
        </h2>
        <p className="text-[13px] text-gs-muted mt-0.5 tabular-nums">{accountCountLabel}</p>
      </div>

      {/* Search bar + single Filters button (shown only when there are 6+ accounts or active filter/search) */}
      {showSearchAndFilters && (
        <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0 flex items-center">
            <Search
              className="w-[18px] h-[18px] text-gs-muted absolute left-4 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              enterKeyHint="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('admin.people.searchPlaceholder')}
              aria-label={t('admin.people.searchAria')}
              className="w-full min-h-11 pl-11 pr-11 rounded-full bg-gs-field border border-transparent focus:border-gs-green text-sm text-gs-text placeholder:text-gs-muted focus:outline-none focus:ring-2 focus:ring-gs-green/25 transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  void loadUsers('');
                }}
                aria-label={t('admin.people.clearSearchAria')}
                className="absolute right-0 h-11 w-11 rounded-full flex items-center justify-center text-gs-muted hover:text-gs-text"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setFiltersOpen(true)}
            aria-expanded={filtersOpen}
            className={`min-h-11 px-3.5 rounded-full border text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition ${
              statusFilter !== 'all'
                ? 'bg-gs-green-tint border-gs-green text-gs-green'
                : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-field'
            }`}
          >
            <Filter className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {statusFilter !== 'all' && activeFilterOption
                ? activeFilterOption.label
                : t('admin.people.filtersButton')}
            </span>
          </button>
        </form>
      )}

      {/* Mobile list of user cards (< 768px) */}
      <div className="md:hidden space-y-3">
        {loading && usersList.length === 0 ? (
          <div className="space-y-3" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="min-h-[64px] rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-2.5 flex items-center gap-3 animate-pulse"
              >
                <div className="w-10 h-10 rounded-full bg-gs-field shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3.5 w-32 rounded bg-gs-field" />
                  <div className="h-3 w-44 rounded bg-gs-field" />
                </div>
                <div className="h-5 w-14 rounded-full bg-gs-field shrink-0" />
              </div>
            ))}
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center text-xs text-gs-muted">
            {t('admin.people.empty')}
          </div>
        ) : (
          filteredUsers.map((u) => {
            const isSuspended = u.status === 'suspended';
            return (
              <button
                key={`mobile_user_${u.id}`}
                type="button"
                onClick={() => openUserSheet(u)}
                className="w-full text-left flex items-center gap-3 min-h-[64px] px-3.5 py-2.5 rounded-2xl bg-gs-surface border border-gs-border hover:bg-gs-field/50 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
              >
                {u.photoURL ? (
                  <img
                    src={u.photoURL}
                    alt=""
                    className="w-10 h-10 rounded-full object-cover shrink-0 border border-gs-border"
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    className="w-10 h-10 rounded-full bg-gs-green-tint text-gs-green flex items-center justify-center font-bold text-sm shrink-0"
                  >
                    {getInitials(u.displayName, u.email)}
                  </div>
                )}

                <div className="flex-1 min-w-0">
                  <div className="text-sm font-bold text-gs-text truncate">
                    {u.displayName || t('admin.people.unnamed')}
                  </div>
                  <div className="text-xs text-gs-muted truncate">{u.email}</div>
                </div>

                <span
                  className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                    isSuspended
                      ? 'bg-gs-error-bg text-gs-error-fg'
                      : 'bg-gs-success-bg text-gs-success-fg'
                  }`}
                >
                  {isSuspended
                    ? t('admin.people.statusSuspended')
                    : t('admin.people.statusActive')}
                </span>
              </button>
            );
          })
        )}
      </div>

      {/* Wide-screen table (>= 768px) */}
      <div className="hidden md:block bg-gs-surface rounded-2xl border border-gs-border overflow-hidden">
        {loading && usersList.length === 0 ? (
          <div className="p-8 text-center text-xs text-gs-muted">{t('common.loading')}</div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-8 text-center text-xs text-gs-muted">{t('admin.people.empty')}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-gs-muted">
              <thead className="bg-gs-bg text-gs-text uppercase font-semibold text-[11px] border-b border-gs-border">
                <tr>
                  <th className="p-3.5">{t('admin.people.colUserId')}</th>
                  <th className="p-3.5">{t('admin.people.colNameEmail')}</th>
                  <th className="p-3.5">{t('admin.people.colRole')}</th>
                  <th className="p-3.5">{t('admin.people.colStatus')}</th>
                  <th className="p-3.5">{t('admin.people.colOnboarded')}</th>
                  <th className="p-3.5">{t('admin.people.colCreated')}</th>
                  <th className="p-3.5 text-right">{t('admin.people.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gs-border">
                {filteredUsers.map((u) => {
                  const isSuspended = u.status === 'suspended';
                  return (
                    <tr key={u.id} className="hover:bg-gs-bg/60 transition">
                      <td className="p-3.5 font-mono font-bold text-gs-green">#{u.id}</td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-2.5">
                          {u.photoURL ? (
                            <img
                              src={u.photoURL}
                              alt=""
                              className="w-8 h-8 rounded-full object-cover shrink-0 border border-gs-border"
                            />
                          ) : (
                            <div
                              aria-hidden="true"
                              className="w-8 h-8 rounded-full bg-gs-green-tint text-gs-green flex items-center justify-center font-bold text-xs shrink-0"
                            >
                              {getInitials(u.displayName, u.email)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-bold text-gs-text truncate">
                              {u.displayName || t('admin.people.unnamed')}
                            </div>
                            <div className="text-gs-muted font-mono text-[11px] truncate">
                              {u.email}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3.5 capitalize font-medium text-gs-text">{u.role}</td>
                      <td className="p-3.5">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            isSuspended
                              ? 'bg-gs-error-bg text-gs-error-fg'
                              : 'bg-gs-success-bg text-gs-success-fg'
                          }`}
                        >
                          {isSuspended
                            ? t('admin.people.statusSuspended')
                            : t('admin.people.statusActive')}
                        </span>
                      </td>
                      <td className="p-3.5">
                        {u.onboardingCompleted ? (
                          <span className="text-gs-success-fg font-medium">
                            {t('admin.people.onboardedCompleted')}
                          </span>
                        ) : (
                          <span className="text-gs-muted italic">
                            {t('admin.people.onboardedPending')}
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 text-gs-muted tabular-nums">
                        {formatJoinedDate(u.createdAt)}
                      </td>
                      <td className="p-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => openUserSheet(u)}
                          className={`min-h-11 px-4 py-2 rounded-full text-xs font-semibold transition border ${
                            u.role === 'admin'
                              ? 'bg-gs-surface text-gs-text border-gs-border hover:bg-gs-field'
                              : isSuspended
                                ? 'bg-gs-success-bg text-gs-success-fg border-gs-border hover:opacity-90'
                                : 'bg-gs-error-bg text-gs-error-fg border-gs-border hover:opacity-90'
                          }`}
                        >
                          {u.role === 'admin'
                            ? t('admin.people.detailsShort')
                            : isSuspended
                              ? t('admin.people.reactivateShort')
                              : t('admin.people.suspendShort')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Status Filter Bottom Sheet */}
      {filtersOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="people-filters-sheet-title"
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-gs-text/45 backdrop-blur-[1px]"
          onClick={() => setFiltersOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-sm bg-gs-surface rounded-t-3xl md:rounded-2xl border-t md:border border-gs-border p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-3 shadow-xl"
          >
            <div aria-hidden="true" className="w-10 h-1 rounded-full bg-gs-border mx-auto md:hidden" />
            <div className="flex items-center justify-between gap-2">
              <h3 id="people-filters-sheet-title" className="text-base font-bold text-gs-text">
                {t('admin.people.filtersSheetTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                aria-label={t('admin.people.filtersCloseAria')}
                className="h-11 w-11 -mr-2 rounded-full flex items-center justify-center text-gs-muted hover:text-gs-text hover:bg-gs-field transition"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-1.5">
              {filterOptions.map((opt) => {
                const selected = statusFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setStatusFilter(opt.id);
                      setFiltersOpen(false);
                    }}
                    className={`w-full min-h-11 px-4 rounded-xl border text-left flex items-center justify-between gap-3 text-sm transition tabular-nums ${
                      selected
                        ? 'bg-gs-green-tint border-gs-green text-gs-green font-bold'
                        : 'bg-gs-surface border-gs-border text-gs-text font-medium hover:bg-gs-field'
                    }`}
                  >
                    <span>
                      {opt.label}
                      {opt.count > 0 && opt.id !== 'all' ? ` (${opt.count})` : ''}
                    </span>
                    {selected && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* User Details Bottom Sheet (mobile) / Centered Dialog (desktop) */}
      {selectedUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-user-sheet-title"
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-gs-text/45 backdrop-blur-[1px]"
          onClick={closeUserSheet}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-md bg-gs-surface rounded-t-3xl md:rounded-2xl border-t md:border border-gs-border p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-3 shadow-xl max-h-[90dvh] overflow-y-auto"
          >
            <div
              aria-hidden="true"
              className="w-10 h-1 rounded-full bg-gs-border mx-auto md:hidden"
            />

            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3
                  id="admin-user-sheet-title"
                  className="text-lg font-bold text-gs-text break-words"
                >
                  {selectedUser.displayName || t('admin.people.unnamed')}
                </h3>
                <p className="text-xs text-gs-muted mt-0.5 break-all">
                  {selectedUser.email} ·{' '}
                  {selectedUser.status === 'suspended'
                    ? t('admin.people.statusSuspended')
                    : t('admin.people.statusActive')}{' '}
                  · {t('admin.people.joinedDate', { date: formatJoinedDate(selectedUser.createdAt) })}
                </p>
              </div>
              <button
                type="button"
                onClick={closeUserSheet}
                disabled={submitting}
                aria-label={t('admin.people.closeDetailsAria')}
                className="min-h-11 min-w-11 -mr-2 -mt-2 rounded-full flex items-center justify-center text-gs-muted hover:text-gs-text hover:bg-gs-field transition shrink-0"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-gs-bg border border-gs-border text-[11px] font-mono font-semibold text-gs-text">
                #{selectedUser.id}
              </span>
              <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-gs-bg border border-gs-border text-[11px] font-semibold text-gs-text capitalize">
                {t('admin.people.roleChip', { role: selectedUser.role })}
              </span>
              <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-gs-bg border border-gs-border text-[11px] font-semibold text-gs-muted">
                {t('admin.people.onboardingChip', {
                  status: selectedUser.onboardingCompleted
                    ? t('admin.people.onboardedCompleted')
                    : t('admin.people.onboardedPending'),
                })}
              </span>
            </div>

            {actionError && (
              <div
                role="alert"
                className="rounded-xl border border-gs-border bg-gs-error-bg px-3.5 py-2.5 text-xs font-medium text-gs-error-fg flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{actionError}</span>
              </div>
            )}

            {selectedUser.role === 'admin' ? (
              <div className="rounded-xl border border-gs-border bg-gs-bg p-3.5 text-xs text-gs-muted flex items-start gap-2.5">
                <ShieldCheck
                  className="w-4 h-4 text-gs-green shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{t('admin.people.adminAccountNote')}</span>
              </div>
            ) : (
              <form onSubmit={handleConfirmAction} className="space-y-3 pt-1">
                <div>
                  <label
                    htmlFor="admin-user-action-reason"
                    className="block text-xs font-semibold text-gs-text mb-1.5"
                  >
                    {t('admin.people.reasonLabel')}
                  </label>
                  <textarea
                    id="admin-user-action-reason"
                    rows={3}
                    required
                    value={actionReason}
                    onChange={(e) => setActionReason(e.target.value)}
                    placeholder={
                      selectedUser.status === 'active'
                        ? t('admin.people.suspendPlaceholder')
                        : t('admin.people.reactivatePlaceholder')
                    }
                    className="w-full min-h-[76px] px-3 py-2.5 text-[13px] bg-gs-field border border-transparent focus:border-gs-green text-gs-text placeholder:text-gs-muted rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green/25"
                  />
                </div>

                <button
                  type="submit"
                  disabled={!actionReason.trim() || submitting}
                  className={`w-full min-h-11 px-5 rounded-full text-sm font-bold transition disabled:bg-gs-border disabled:text-gs-muted disabled:cursor-not-allowed ${
                    selectedUser.status === 'active'
                      ? 'bg-gs-error-fg text-gs-surface hover:opacity-95'
                      : 'bg-gs-green text-gs-surface hover:opacity-95'
                  }`}
                >
                  {submitting
                    ? t('common.saving')
                    : selectedUser.status === 'active'
                      ? t('admin.people.suspendAction')
                      : t('admin.people.reactivateAction')}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
