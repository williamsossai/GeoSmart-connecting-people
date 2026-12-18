import React, { useEffect, useMemo, useState } from 'react';
import { FolderHeart, MessageSquare, Pencil, Plus, Shield, Trash2, UserPlus, X } from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { isUnder18Ymd } from '../lib/age-utils.ts';
import { getRelationshipLabel } from '../lib/family-relationships.ts';
import { OverflowMenu } from './OverflowMenu.tsx';
import { notifyInvitationNotificationsChanged } from './InvitationNotificationsContext.tsx';
import { useTranslation } from '../i18n/LanguageContext.tsx';
import {
  createUserFamilyGroupFs,
  createFamilyGroupCommentFs,
  createFamilyGroupPostFs,
  deleteUserFamilyGroupFs,
  getFamilyGroupPostsFs,
  getIncomingFamilyGroupInvitationsFs,
  getUserFamilyFs,
  getUserFamilyGroupsFs,
  inviteToFamilyGroupFs,
  removeFamilyGroupMemberFs,
  respondToFamilyGroupInvitationFs,
  updateUserFamilyGroupFs,
} from '../lib/firestore-repo.ts';
import type {
  FamilyGroup,
  FamilyGroupInvitationSummary,
  FamilyGroupMember,
  FamilyGroupPost,
  FamilyMemberWithPerson,
  RelationshipType,
} from '../types.ts';

interface FamilyGroupsViewProps {
  headerAction?: React.ReactNode;
  topSlot?: React.ReactNode;
  embedded?: boolean;
  initialGroupId?: string | null;
  onGroupsChanged?: () => void;
  onOpenGroupChat?: (groupId: string, groupName: string) => void;
}

export const FamilyGroupsView: React.FC<FamilyGroupsViewProps> = ({
  headerAction,
  topSlot,
  embedded = false,
  initialGroupId = null,
  onGroupsChanged,
  onOpenGroupChat,
}) => {
  const { currentUser, userOverview } = useAuth();
  const { t } = useTranslation();
  const isCurrentUserMinor = isUnder18Ymd(userOverview?.profile.birthDate);
  const [groups, setGroups] = useState<FamilyGroup[]>([]);
  const [invitations, setInvitations] = useState<FamilyGroupInvitationSummary[]>([]);
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberWithPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [inviteConfirmed, setInviteConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleteGroupTarget, setDeleteGroupTarget] = useState<FamilyGroup | null>(null);
  const [respondingId, setRespondingId] = useState<number | null>(null);
  const [activeGroupId, setActiveGroupId] = useState<number | null>(null);
  const [posts, setPosts] = useState<FamilyGroupPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [postBody, setPostBody] = useState('');
  const [commentDrafts, setCommentDrafts] = useState<Record<number, string>>({});
  const [replyingTo, setReplyingTo] = useState<number | null>(null);
  const [inviteSelections, setInviteSelections] = useState<Record<number, string>>({});
  const [invitingGroupId, setInvitingGroupId] = useState<number | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [inviteModalGroupId, setInviteModalGroupId] = useState<number | null>(null);
  const [changingMemberUserId, setChangingMemberUserId] = useState<number | null>(null);
  const [removeMemberTarget, setRemoveMemberTarget] = useState<{
    group: FamilyGroup;
    member: FamilyGroupMember;
  } | null>(null);

  const load = async () => {
    if (!currentUser?.uid) {
      setLoading(false);
      setLoadError('A verified connection is needed to manage family groups.');
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [groupsData, familyData, invitationsData] = await Promise.all([
        getUserFamilyGroupsFs(currentUser.uid),
        getUserFamilyFs(currentUser.uid),
        getIncomingFamilyGroupInvitationsFs(currentUser.uid),
      ]);
      setGroups(Array.isArray(groupsData) ? groupsData : []);
      setFamilyMembers(Array.isArray(familyData) ? familyData : []);
      setInvitations(Array.isArray(invitationsData) ? invitationsData : []);
    } catch (error) {
      console.error('Could not load family groups:', error);
      setLoadError("We couldn't load your family groups. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [currentUser?.uid]);

  useEffect(() => {
    if (!initialGroupId || groups.length === 0) return;
    const match = groups.find((g) => g.groupId === initialGroupId);
    if (match) {
      setActiveGroupId(match.id);
    }
  }, [initialGroupId, groups]);

  const activeGroup = groups.find((group) => group.id === activeGroupId) || null;
  const inviteModalGroup = groups.find((group) => group.id === inviteModalGroupId) || null;

  useEffect(() => {
    if (
      activeGroupId === null &&
      editingGroupId === null &&
      inviteModalGroupId === null &&
      !showForm &&
      deleteGroupTarget === null &&
      removeMemberTarget === null
    ) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!saving) setShowForm(false);
        if (!savingEdit) setEditingGroupId(null);
        if (invitingGroupId === null) setInviteModalGroupId(null);
        if (!saving) setActiveGroupId(null);
        if (deletingId === null) setDeleteGroupTarget(null);
        if (changingMemberUserId === null) setRemoveMemberTarget(null);
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    activeGroupId,
    editingGroupId,
    inviteModalGroupId,
    showForm,
    deleteGroupTarget,
    removeMemberTarget,
    saving,
    savingEdit,
    invitingGroupId,
    deletingId,
    changingMemberUserId,
  ]);

  const loadPosts = async (groupDocId: string) => {
    if (!currentUser?.uid) return;
    setPostsLoading(true);
    try {
      const data = await getFamilyGroupPostsFs(currentUser.uid, groupDocId);
      setPosts(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Could not load group discussion:', error);
      setLoadError("We couldn't load this group discussion. Check your connection and try again.");
    } finally {
      setPostsLoading(false);
    }
  };

  useEffect(() => {
    if (activeGroup) {
      void loadPosts(activeGroup.groupId);
    } else {
      setPosts([]);
    }
  }, [activeGroup?.groupId, currentUser?.uid]);

  const groupedByRelationship = useMemo(() => {
    const sections = new Map<string, FamilyMemberWithPerson[]>();
    for (const person of familyMembers.filter(
      (member) =>
        Boolean(member.userId) &&
        !member.isMinorChild &&
        !member.childProfileId &&
        !isUnder18Ymd(member.birthDate),
    )) {
      const label = getRelationshipLabel(person.relationshipType as RelationshipType, person.gender);
      sections.set(label, [...(sections.get(label) || []), person]);
    }
    return [...sections.entries()];
  }, [familyMembers]);

  const toggleMember = (personId: number) => {
    setSelectedIds((current) =>
      current.includes(personId)
        ? current.filter((id) => id !== personId)
        : [...current, personId],
    );
  };

  const createGroup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!currentUser?.uid) return;
    setSaving(true);
    setFormError(null);
    setNotice(null);
    try {
      await createUserFamilyGroupFs(currentUser.uid, {
        name,
        description,
        personIds: selectedIds,
        inviteConfirmed,
      });
      setName('');
      setDescription('');
      setSelectedIds([]);
      setInviteConfirmed(false);
      setShowForm(false);
      setNotice('Group created. Invitations were sent; invitees can access and interact after they accept.');
      await load();
      onGroupsChanged?.();
    } catch (error) {
      console.error('Could not create family group:', error);
      setFormError("We couldn't create this group right now. Check your details and try again.");
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteGroup = async () => {
    if (!currentUser?.uid || !deleteGroupTarget) return;
    const group = deleteGroupTarget;
    setDeletingId(group.id);
    setNotice(null);
    setLoadError(null);
    try {
      await deleteUserFamilyGroupFs(currentUser.uid, group.groupId);
      setGroups((current) => current.filter((item) => item.id !== group.id));
      if (activeGroupId === group.id) setActiveGroupId(null);
      setDeleteGroupTarget(null);
      setNotice(`“${group.name}” was deleted. Its family connections remain in your tree.`);
      onGroupsChanged?.();
    } catch (error) {
      console.error('Could not delete family group:', error);
      setLoadError("We couldn't delete this group right now. Check your connection and try again.");
    } finally {
      setDeletingId(null);
    }
  };

  const beginRename = (group: FamilyGroup) => {
    setEditingGroupId(group.id);
    setEditName(group.name);
    setEditDescription(group.description || '');
    setLoadError(null);
  };

  const renameGroup = async (event: React.FormEvent, group: FamilyGroup) => {
    event.preventDefault();
    if (!currentUser?.uid) return;
    setSavingEdit(true);
    setLoadError(null);
    try {
      const updated = await updateUserFamilyGroupFs(currentUser.uid, group.groupId, {
        name: editName,
        description: editDescription,
      });
      setGroups((current) =>
        current.map((item) =>
          item.id === group.id
            ? { ...item, name: updated.name, description: editDescription.trim() || null }
            : item,
        ),
      );
      setEditingGroupId(null);
      setNotice('Family group details updated.');
      onGroupsChanged?.();
    } catch (error) {
      console.error('Could not rename family group:', error);
      setLoadError("We couldn't update this group right now. Check your connection and try again.");
    } finally {
      setSavingEdit(false);
    }
  };

  const confirmRemoveMember = async () => {
    if (!currentUser?.uid || !removeMemberTarget) return;
    const { group, member } = removeMemberTarget;
    if (member.isOrganizer) return;
    const action = group.isOwner
      ? member.status === 'pending'
        ? 'Cancel this invitation'
        : 'Remove this member'
      : 'Leave this group';
    setChangingMemberUserId(member.userId);
    setLoadError(null);
    try {
      await removeFamilyGroupMemberFs(currentUser.uid, group.groupId, member.userUid);
      setNotice(
        group.isOwner
          ? `${member.name} is no longer in this group.`
          : `You left “${group.name}”.`,
      );
      if (!group.isOwner && member.isCurrentUser) setActiveGroupId(null);
      setRemoveMemberTarget(null);
      await load();
      onGroupsChanged?.();
    } catch (error) {
      console.error('Could not update family group member:', error);
      setLoadError(`We couldn't complete "${action.toLowerCase()}" right now. Check your connection and try again.`);
    } finally {
      setChangingMemberUserId(null);
    }
  };

  const respondToInvitation = async (invitation: FamilyGroupInvitationSummary, accept: boolean) => {
    if (!currentUser?.uid) return;
    setRespondingId(invitation.id);
    setLoadError(null);
    setNotice(null);
    try {
      await respondToFamilyGroupInvitationFs(currentUser.uid, invitation.invitationId, accept);
      setInvitations((current) => current.filter((item) => item.id !== invitation.id));
      notifyInvitationNotificationsChanged();
      setNotice(
        accept
          ? `You joined “${invitation.groupName}”. You can now open its live chat or view older posts.`
          : `You declined “${invitation.groupName}”.`,
      );
      if (accept) {
        await load();
      }
      onGroupsChanged?.();
    } catch (error) {
      console.error('Could not respond to group invitation:', error);
      setLoadError("We couldn't save your response to that invitation. Check your connection and try again.");
    } finally {
      setRespondingId(null);
    }
  };

  const inviteFamilyMember = async (group: FamilyGroup, personId: number) => {
    if (!currentUser?.uid || !personId) return;
    setInvitingGroupId(group.id);
    setLoadError(null);
    setNotice(null);
    try {
      await inviteToFamilyGroupFs(currentUser.uid, group.groupId, personId);
      setInviteSelections((current) => ({ ...current, [group.id]: '' }));
      setInviteModalGroupId(null);
      setNotice('Invitation sent. They can access the group after they accept.');
      await load();
      onGroupsChanged?.();
    } catch (error) {
      console.error('Could not invite family member to group:', error);
      setLoadError("We couldn't send that group invitation. Check your connection and try again.");
    } finally {
      setInvitingGroupId(null);
    }
  };

  const submitPost = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!currentUser?.uid || !activeGroup) return;
    setSaving(true);
    setLoadError(null);
    try {
      await createFamilyGroupPostFs(currentUser.uid, activeGroup.groupId, postBody);
      setPostBody('');
      await loadPosts(activeGroup.groupId);
    } catch (error) {
      console.error('Could not publish group post:', error);
      setLoadError("We couldn't publish your post right now. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const submitComment = async (event: React.FormEvent, post: FamilyGroupPost) => {
    event.preventDefault();
    if (!currentUser?.uid || !activeGroup) return;
    const body = commentDrafts[post.id]?.trim();
    if (!body) return;
    setReplyingTo(post.id);
    setLoadError(null);
    try {
      await createFamilyGroupCommentFs(currentUser.uid, activeGroup.groupId, post.postId, body);
      setCommentDrafts((current) => ({ ...current, [post.id]: '' }));
      await loadPosts(activeGroup.groupId);
    } catch (error) {
      console.error('Could not add group reply:', error);
      setLoadError("We couldn't add your reply right now. Check your connection and try again.");
    } finally {
      setReplyingTo(null);
    }
  };

  return (
    <div
      className={
        embedded
          ? 'mx-auto w-full max-w-2xl space-y-4 px-4 py-4 pb-24'
          : 'mx-auto max-w-3xl space-y-4 px-4 py-4 sm:py-6 pb-20'
      }
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          {!embedded && (
            <h1 className="text-[22px] font-bold tracking-tight text-gs-text">
              {t('subnav.groups')}
            </h1>
          )}
          <p className="text-[13px] text-gs-muted">
            Invite-only family circles. Accepted groups also appear in your Messages list.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {headerAction}
          <button
            type="button"
            disabled={isCurrentUserMinor}
            onClick={() => {
              if (isCurrentUserMinor) return;
              setShowForm(true);
              setFormError(null);
            }}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-gs-green px-4 py-2 text-[14px] font-semibold text-white hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New family group</span>
          </button>
        </div>
      </header>

      {topSlot}

      {isCurrentUserMinor ? (
        <div className="flex items-start gap-3 rounded-2xl border border-gs-border bg-gs-warning-bg p-4 text-[13px] leading-relaxed text-gs-warning-fg">
          <Shield className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-bold">Under-18 protection: messaging disabled</p>
            <p className="mt-0.5">
              Group messaging, group invitations, and kin suggestions stay turned off for anyone under 18.
            </p>
          </div>
        </div>
      ) : (
        <p className="rounded-2xl border border-gs-border bg-gs-surface px-4 py-3 text-[13px] leading-relaxed text-gs-muted">
          Family groups are invite-only spaces for adult GeoSmart accounts. Child profiles (under 18) cannot join messaging groups or receive group invitations.
        </p>
      )}

      {(notice || loadError) && (
        <div
          role={loadError ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-[13px] font-medium ${
            loadError
              ? 'border-gs-error-fg/20 bg-gs-error-bg text-gs-error-fg'
              : 'border-gs-green/20 bg-gs-success-bg text-gs-success-fg'
          }`}
        >
          {loadError || notice}
        </div>
      )}

      {invitations.length > 0 && (
        <section aria-label="Group invitations" className="rounded-2xl border border-gs-border bg-gs-warning-bg p-4 space-y-3">
          <h2 className="text-[15px] font-bold text-gs-warning-fg">Invitations to join a family group</h2>
          <div className="space-y-2.5">
            {invitations.map((invitation) => (
              <article
                key={invitation.id}
                className="flex flex-col gap-3 rounded-xl border border-gs-border bg-gs-surface p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <h3 className="text-[15px] font-semibold text-gs-text">{invitation.groupName}</h3>
                  <p className="mt-0.5 text-[12px] text-gs-muted">
                    Invited by {invitation.inviterName} · expires {new Date(invitation.expiresAt).toLocaleDateString()}
                  </p>
                  {invitation.groupDescription && (
                    <p className="mt-1 text-[13px] text-gs-text">{invitation.groupDescription}</p>
                  )}
                  <p className="mt-1 text-[12px] text-gs-muted">
                    Accepting lets you chat and see posts in this group.
                  </p>
                </div>
                <div className="flex flex-wrap shrink-0 gap-2">
                  <button
                    type="button"
                    disabled={respondingId === invitation.id}
                    onClick={() => void respondToInvitation(invitation, false)}
                    className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-[13px] font-semibold text-gs-text hover:bg-gs-field disabled:opacity-50"
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    disabled={respondingId === invitation.id}
                    onClick={() => void respondToInvitation(invitation, true)}
                    className="min-h-11 rounded-full bg-gs-green px-4 py-2 text-[13px] font-semibold text-white hover:opacity-95 disabled:opacity-50"
                  >
                    {respondingId === invitation.id ? 'Saving…' : 'Accept'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {showForm && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-gs-text/50 p-3 sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) setShowForm(false);
          }}
        >
          <form
            onSubmit={createGroup}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-family-group-title"
            className="max-h-[94dvh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl border border-gs-border bg-gs-surface p-4 shadow-xl sm:p-6"
          >
            <header className="flex items-start justify-between gap-3">
              <div>
                <h2 id="create-family-group-title" className="text-[18px] font-bold text-gs-text">
                  Create a family group
                </h2>
                <p className="mt-1 text-[13px] text-gs-muted">
                  Choose relatives with GeoSmart accounts. You’ll be included as organiser, and the others will receive invitations.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close create group dialog"
                disabled={saving}
                onClick={() => setShowForm(false)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field hover:text-gs-text disabled:opacity-50"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </header>

            {formError && (
              <p role="alert" className="rounded-xl border border-gs-error-fg/20 bg-gs-error-bg p-3 text-[13px] text-gs-error-fg">
                {formError}
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-[13px] font-semibold text-gs-text">
                Group name
                <input
                  required
                  maxLength={100}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. Williams siblings"
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] font-normal text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </label>
              <label className="text-[13px] font-semibold text-gs-text">
                Description (optional)
                <input
                  maxLength={1000}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="What brings this group together?"
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] font-normal text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </label>
            </div>

            {groupedByRelationship.length === 0 ? (
              <p className="rounded-xl border border-gs-border bg-gs-bg p-4 text-[13px] text-gs-muted">
                There are no connected relatives with GeoSmart accounts to invite yet. Invite a family member to GeoSmart first, then create a group.
              </p>
            ) : (
              <fieldset className="space-y-3">
                <legend className="text-[13px] font-semibold text-gs-text">
                  Choose group members <span className="font-normal text-gs-muted">({selectedIds.length} selected)</span>
                </legend>
                {groupedByRelationship.map(([label, people]) => (
                  <div key={label}>
                    <h3 className="mb-1 text-[11px] font-bold uppercase tracking-wide text-gs-muted">{label}</h3>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {people.map((person) => (
                        <label
                          key={person.personId}
                          className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[14px] text-gs-text hover:bg-gs-field"
                        >
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(person.personId)}
                            onChange={() => toggleMember(person.personId)}
                            className="h-4 w-4 accent-gs-green"
                          />
                          <span className="min-w-0 truncate">
                            {person.firstName} {person.lastName}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </fieldset>
            )}

            <label className="flex items-start gap-2.5 rounded-xl border border-gs-border bg-gs-bg p-3 text-[13px] leading-relaxed text-gs-text">
              <input
                type="checkbox"
                checked={inviteConfirmed}
                onChange={(event) => setInviteConfirmed(event.target.checked)}
                className="mt-0.5 h-4 w-4 accent-gs-green"
              />
              <span>
                I want to send invitations to the selected GeoSmart account holders. They will not be able to see this group unless they accept.
              </span>
            </label>

            <div className="flex flex-wrap justify-end gap-2 border-t border-gs-border pt-4">
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowForm(false)}
                className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-[14px] font-semibold text-gs-text hover:bg-gs-field disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || selectedIds.length === 0 || !inviteConfirmed}
                className="min-h-11 rounded-full bg-gs-green px-5 py-2 text-[14px] font-semibold text-white hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? 'Creating…' : 'Create group & invite'}
              </button>
            </div>
          </form>
        </div>
      )}

      {loading ? (
        <p className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center text-[14px] text-gs-muted">
          Loading family groups…
        </p>
      ) : groups.length === 0 ? (
        <div className="rounded-2xl border border-gs-border bg-gs-surface px-5 py-10 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <FolderHeart className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-[16px] font-bold text-gs-text">No family groups yet</h2>
            <p className="mx-auto max-w-md text-[13px] text-gs-muted">
              Create a private invite-only circle for siblings, cousins, or any branch you want to keep organised.
            </p>
          </div>
          {!isCurrentUserMinor && (
            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-gs-green px-5 py-2 text-[14px] font-semibold text-white hover:opacity-95"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Create your first group</span>
            </button>
          )}
        </div>
      ) : (
        <section aria-label="Your family groups" className="space-y-3.5">
          {groups.map((group) => {
            const acceptedCount = group.members.filter((member) => member.status === 'accepted').length;
            const pendingInviteCount = group.members.filter((member) => member.status === 'pending').length;

            return (
              <article key={group.id} className="flex flex-col justify-between rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate text-[16px] font-bold text-gs-text">{group.name}</h2>
                      <p className="mt-0.5 text-[12px] text-gs-muted">
                        {acceptedCount} {acceptedCount === 1 ? 'member' : 'members'}
                        {pendingInviteCount > 0 ? ` · ${pendingInviteCount} invited` : ''}
                        {' · '}Created {new Date(group.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <OverflowMenu
                      label={`Options for ${group.name}`}
                      items={[
                        ...(onOpenGroupChat
                          ? [
                              {
                                id: 'open-live-chat',
                                label: 'Open live chat',
                                icon: <MessageSquare className="h-4 w-4" />,
                                onClick: () => onOpenGroupChat(group.groupId, group.name),
                              },
                            ]
                          : []),
                        {
                          id: 'open-discussion',
                          label: 'Older group posts',
                          icon: <MessageSquare className="h-4 w-4" />,
                          onClick: () => setActiveGroupId(group.id),
                        },
                        ...(group.isOwner
                          ? [
                              {
                                id: 'invite-relative',
                                label: 'Invite relative',
                                icon: <UserPlus className="h-4 w-4" />,
                                onClick: () => {
                                  setLoadError(null);
                                  setInviteModalGroupId(group.id);
                                },
                              },
                              {
                                id: 'rename-group',
                                label: 'Rename group',
                                icon: <Pencil className="h-4 w-4" />,
                                onClick: () => beginRename(group),
                              },
                              {
                                id: 'delete-group',
                                label: 'Delete group',
                                icon: <Trash2 className="h-4 w-4" />,
                                destructive: true,
                                dividerBefore: true,
                                disabled: deletingId === group.id,
                                onClick: () => setDeleteGroupTarget(group),
                              },
                            ]
                          : []),
                      ]}
                    />
                  </div>

                  {group.description && (
                    <p className="mt-2 text-[14px] leading-relaxed text-gs-text break-words">{group.description}</p>
                  )}

                  <div className="mt-3 border-t border-gs-border pt-3">
                    <h3 className="mb-2 text-[12px] font-semibold text-gs-muted">
                      Members &amp; invitations
                    </h3>
                    <ul className="space-y-1.5">
                      {group.members.map((person) => {
                        const canManageMember =
                          (group.isOwner && !person.isOrganizer) ||
                          (person.isCurrentUser && !group.isOwner);
                        return (
                          <li
                            key={person.userId}
                            className="flex items-center justify-between gap-2 rounded-xl bg-gs-bg px-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-semibold text-gs-text">
                                {person.name}
                                {person.isOrganizer ? ' · Organiser' : ''}
                              </p>
                              <p className="mt-0.5 text-[12px] text-gs-muted truncate">
                                {person.isOrganizer ? 'Group creator' : getRelationshipLabel(person.relationshipType)} ·{' '}
                                {person.status === 'pending'
                                  ? `Pending · sent ${new Date(person.joinedAt).toLocaleDateString()}`
                                  : person.isOrganizer
                                  ? 'Organiser'
                                  : `Joined ${new Date(person.joinedAt).toLocaleDateString()}`}
                              </p>
                            </div>
                            {canManageMember && (
                              <OverflowMenu
                                label={`Actions for ${person.name}`}
                                buttonClassName="inline-flex min-h-10 min-w-10 items-center justify-center rounded-full text-gs-muted transition hover:bg-gs-surface hover:text-gs-text"
                                items={[
                                  {
                                    id: 'member-action',
                                    label: group.isOwner
                                      ? person.status === 'pending'
                                        ? 'Cancel invitation'
                                        : 'Remove member'
                                      : 'Leave group',
                                    icon: <Trash2 className="h-4 w-4" />,
                                    destructive: true,
                                    disabled: changingMemberUserId === person.userId,
                                    onClick: () => setRemoveMemberTarget({ group, member: person }),
                                  },
                                ]}
                              />
                            )}
                          </li>
                        );
                      })}
                      {group.members.length === 0 && (
                        <li className="rounded-xl border border-dashed border-gs-border px-3 py-4 text-center text-[13px] text-gs-muted">
                          No members or invitations to show yet.
                        </li>
                      )}
                    </ul>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 border-t border-gs-border pt-3">
                  {onOpenGroupChat && (
                    <button
                      type="button"
                      onClick={() => onOpenGroupChat(group.groupId, group.name)}
                      className="flex-1 min-h-11 rounded-full bg-gs-green px-4 py-2 text-[13px] font-semibold text-white hover:opacity-95 transition"
                    >
                      Open live chat
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveGroupId(group.id)}
                    className={`min-h-11 rounded-full px-4 py-2 text-[13px] font-semibold transition ${
                      onOpenGroupChat
                        ? 'flex-1 border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field'
                        : 'w-full bg-gs-green text-white hover:opacity-95'
                    }`}
                  >
                    {onOpenGroupChat ? 'Older posts' : 'Open discussion'}
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {inviteModalGroup && (() => {
        const candidates = familyMembers.filter(
          (person) =>
            !person.isMinorChild &&
            !person.childProfileId &&
            !isUnder18Ymd(person.birthDate) &&
            !inviteModalGroup.members.some((member) => member.personId === person.personId),
        );
        const inviteableCandidates = candidates.filter((person) => Boolean(person.userId));
        return (
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-gs-text/50 p-4"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && invitingGroupId === null) {
                setInviteModalGroupId(null);
              }
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="invite-family-group-title"
              className="w-full max-w-md space-y-4 rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-xl sm:p-6"
            >
              <header className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="invite-family-group-title" className="text-[17px] font-bold text-gs-text">
                    Invite to {inviteModalGroup.name}
                  </h2>
                  <p className="mt-1 text-[13px] text-gs-muted">
                    Choose a relative from your family tree to invite into this group.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close invite dialog"
                  disabled={invitingGroupId === inviteModalGroup.id}
                  onClick={() => setInviteModalGroupId(null)}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field disabled:opacity-50"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </header>

              {candidates.length > 0 ? (
                <div className="space-y-3">
                  <label htmlFor={`invite-member-${inviteModalGroup.id}`} className="block text-[13px] font-semibold text-gs-text">
                    Relative
                    <select
                      id={`invite-member-${inviteModalGroup.id}`}
                      value={inviteSelections[inviteModalGroup.id] || ''}
                      onChange={(event) =>
                        setInviteSelections((current) => ({
                          ...current,
                          [inviteModalGroup.id]: event.target.value,
                        }))
                      }
                      className="mt-1.5 min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] font-normal text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                    >
                      <option value="">Select a relative</option>
                      {candidates.map((person) => (
                        <option key={person.personId} value={person.personId} disabled={!person.userId}>
                          {person.firstName} {person.lastName}
                          {person.userId ? '' : ' — needs a GeoSmart account'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="text-[12px] leading-relaxed text-gs-muted">
                    Relatives marked “needs a GeoSmart account” are in your tree, but can’t sign in to the group yet. Account holders can view and chat after accepting.
                  </p>
                  <div className="flex flex-wrap justify-end gap-2 border-t border-gs-border pt-3">
                    <button
                      type="button"
                      disabled={invitingGroupId === inviteModalGroup.id}
                      onClick={() => setInviteModalGroupId(null)}
                      className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-[14px] font-semibold text-gs-text hover:bg-gs-field disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={
                        !inviteSelections[inviteModalGroup.id] ||
                        !inviteableCandidates.some(
                          (person) => person.personId === Number(inviteSelections[inviteModalGroup.id]),
                        ) ||
                        invitingGroupId === inviteModalGroup.id
                      }
                      onClick={() =>
                        void inviteFamilyMember(inviteModalGroup, Number(inviteSelections[inviteModalGroup.id]))
                      }
                      className="min-h-11 rounded-full bg-gs-green px-5 py-2 text-[14px] font-semibold text-white hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {invitingGroupId === inviteModalGroup.id ? 'Sending…' : 'Send invitation'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <p className="rounded-xl bg-gs-bg p-3 text-[13px] leading-relaxed text-gs-muted">
                    Everyone in your family tree is already a group member or has an invitation pending.
                  </p>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setInviteModalGroupId(null)}
                      className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-[13px] font-semibold text-gs-text hover:bg-gs-field"
                    >
                      Close
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {editingGroupId !== null && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-gs-text/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !savingEdit) setEditingGroupId(null);
          }}
        >
          <form
            onSubmit={(event) => {
              const group = groups.find((item) => item.id === editingGroupId);
              if (group) void renameGroup(event, group);
            }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="rename-family-group-title"
            className="w-full max-w-md space-y-4 rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-xl sm:p-6"
          >
            <header className="flex items-start justify-between gap-3">
              <div>
                <h2 id="rename-family-group-title" className="text-[17px] font-bold text-gs-text">
                  Edit family group
                </h2>
                <p className="mt-1 text-[13px] text-gs-muted">Update the group name or description.</p>
              </div>
              <button
                type="button"
                aria-label="Close edit group dialog"
                disabled={savingEdit}
                onClick={() => setEditingGroupId(null)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field disabled:opacity-50"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </header>
            {loadError && (
              <p role="alert" className="rounded-xl border border-gs-error-fg/20 bg-gs-error-bg p-3 text-[13px] text-gs-error-fg">
                {loadError}
              </p>
            )}
            <label className="block text-[13px] font-semibold text-gs-text">
              Group name
              <input
                required
                autoFocus
                maxLength={100}
                value={editName}
                onChange={(event) => setEditName(event.target.value)}
                className="mt-1.5 min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] font-normal text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
              />
            </label>
            <label className="block text-[13px] font-semibold text-gs-text">
              Description (optional)
              <textarea
                rows={3}
                maxLength={1000}
                value={editDescription}
                onChange={(event) => setEditDescription(event.target.value)}
                className="mt-1.5 w-full rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] font-normal text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
              />
            </label>
            <div className="flex flex-wrap justify-end gap-2 border-t border-gs-border pt-3">
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => setEditingGroupId(null)}
                className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-[14px] font-semibold text-gs-text hover:bg-gs-field disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit || !editName.trim()}
                className="min-h-11 rounded-full bg-gs-green px-5 py-2 text-[14px] font-semibold text-white hover:opacity-95 disabled:opacity-50"
              >
                {savingEdit ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {activeGroup && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-gs-text/50 p-2 sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setActiveGroupId(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="family-group-discussion-title"
            className="flex max-h-[94dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl sm:max-h-[90dvh]"
          >
            <header className="flex shrink-0 items-start justify-between gap-3 border-b border-gs-border p-4 sm:p-6">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wide text-gs-green">Group posts</p>
                <h2 id="family-group-discussion-title" className="mt-0.5 text-[19px] font-bold text-gs-text truncate">
                  {activeGroup.name}
                </h2>
                {activeGroup.description && (
                  <p className="mt-1 text-[13px] text-gs-muted">{activeGroup.description}</p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close group discussion"
                onClick={() => setActiveGroupId(null)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field hover:text-gs-text"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </header>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
              <form onSubmit={submitPost} className="space-y-2.5 rounded-xl border border-gs-border bg-gs-bg p-3.5">
                <label htmlFor="family-group-post" className="text-[13px] font-semibold text-gs-text">
                  Start a conversation
                </label>
                <textarea
                  id="family-group-post"
                  required
                  maxLength={5000}
                  rows={3}
                  value={postBody}
                  onChange={(event) => setPostBody(event.target.value)}
                  placeholder="Share an update, memory, or question with this group…"
                  className="w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2.5 text-[14px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={saving || !postBody.trim()}
                    className="min-h-11 rounded-full bg-gs-green px-5 py-2 text-[13px] font-semibold text-white hover:opacity-95 disabled:opacity-50"
                  >
                    {saving ? 'Posting…' : 'Post to group'}
                  </button>
                </div>
              </form>
              {postsLoading ? (
                <p className="py-6 text-center text-[14px] text-gs-muted">Loading discussion…</p>
              ) : posts.length === 0 ? (
                <p className="rounded-xl border border-dashed border-gs-border px-4 py-8 text-center text-[14px] text-gs-muted">
                  No posts yet. Start the first conversation.
                </p>
              ) : (
                <div className="space-y-3">
                  {posts.map((post) => (
                    <article key={post.id} className="rounded-xl border border-gs-border bg-gs-surface p-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="text-[14px] font-semibold text-gs-text">{post.authorName}</h3>
                        <time className="text-[12px] text-gs-muted" dateTime={post.createdAt}>
                          {new Date(post.createdAt).toLocaleString()}
                        </time>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-gs-text">
                        {post.body}
                      </p>
                      {post.comments.length > 0 && (
                        <ol className="mt-3 space-y-2 border-l-2 border-gs-border pl-3">
                          {post.comments.map((comment) => (
                            <li key={comment.id} className="text-[13px]">
                              <span className="font-semibold text-gs-text">{comment.authorName}</span>
                              <time className="ml-2 text-[11px] text-gs-muted" dateTime={comment.createdAt}>
                                {new Date(comment.createdAt).toLocaleString()}
                              </time>
                              <p className="mt-0.5 whitespace-pre-wrap break-words text-gs-muted">
                                {comment.body}
                              </p>
                            </li>
                          ))}
                        </ol>
                      )}
                      <form
                        onSubmit={(event) => void submitComment(event, post)}
                        className="mt-3 flex flex-col gap-2 sm:flex-row"
                      >
                        <label className="sr-only" htmlFor={`family-group-comment-${post.id}`}>
                          Reply to {post.authorName}
                        </label>
                        <input
                          id={`family-group-comment-${post.id}`}
                          maxLength={2000}
                          value={commentDrafts[post.id] || ''}
                          onChange={(event) =>
                            setCommentDrafts((current) => ({ ...current, [post.id]: event.target.value }))
                          }
                          placeholder="Write a reply…"
                          className="min-h-11 min-w-0 flex-1 rounded-full border border-gs-border bg-gs-bg px-3.5 py-2 text-[13px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                        />
                        <button
                          type="submit"
                          disabled={replyingTo === post.id || !commentDrafts[post.id]?.trim()}
                          className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-[13px] font-semibold text-gs-green hover:bg-gs-green-tint disabled:opacity-50"
                        >
                          {replyingTo === post.id ? 'Replying…' : 'Reply'}
                        </button>
                      </form>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {deleteGroupTarget && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center bg-gs-text/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && deletingId === null) setDeleteGroupTarget(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-group-confirm-title"
            className="w-full max-w-sm space-y-4 rounded-2xl border border-gs-border bg-gs-surface p-6 shadow-xl"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gs-error-bg text-gs-error-fg">
              <Trash2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1.5 text-center">
              <h2 id="delete-group-confirm-title" className="text-[16px] font-bold text-gs-text">
                Delete “{deleteGroupTarget.name}”?
              </h2>
              <p className="text-[13px] leading-relaxed text-gs-muted">
                This removes the group and its discussion only; family connections remain in your tree.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                disabled={deletingId !== null}
                onClick={() => setDeleteGroupTarget(null)}
                className="flex-1 min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-[13px] font-semibold text-gs-text hover:bg-gs-field disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingId !== null}
                onClick={() => void confirmDeleteGroup()}
                className="flex-1 min-h-11 rounded-full bg-gs-error-fg px-4 py-2 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {deletingId !== null ? 'Deleting…' : 'Delete group'}
              </button>
            </div>
          </div>
        </div>
      )}

      {removeMemberTarget && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center bg-gs-text/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && changingMemberUserId === null) {
              setRemoveMemberTarget(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-member-confirm-title"
            className="w-full max-w-sm space-y-4 rounded-2xl border border-gs-border bg-gs-surface p-6 shadow-xl"
          >
            <div className="space-y-1.5 text-center">
              <h2 id="remove-member-confirm-title" className="text-[16px] font-bold text-gs-text">
                {removeMemberTarget.group.isOwner
                  ? removeMemberTarget.member.status === 'pending'
                    ? 'Cancel invitation?'
                    : 'Remove member?'
                  : 'Leave group?'}
              </h2>
              <p className="text-[13px] leading-relaxed text-gs-muted">
                {removeMemberTarget.group.isOwner
                  ? removeMemberTarget.member.status === 'pending'
                    ? `Cancel the invitation to ${removeMemberTarget.member.name}?`
                    : `Remove ${removeMemberTarget.member.name} from “${removeMemberTarget.group.name}”? They will lose access to the group discussion.`
                  : `Leave “${removeMemberTarget.group.name}”? You will lose access to its posts and replies.`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                disabled={changingMemberUserId !== null}
                onClick={() => setRemoveMemberTarget(null)}
                className="flex-1 min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-[13px] font-semibold text-gs-text hover:bg-gs-field disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={changingMemberUserId !== null}
                onClick={() => void confirmRemoveMember()}
                className="flex-1 min-h-11 rounded-full bg-gs-error-fg px-4 py-2 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {changingMemberUserId !== null
                  ? 'Updating…'
                  : removeMemberTarget.group.isOwner
                  ? removeMemberTarget.member.status === 'pending'
                    ? 'Cancel invitation'
                    : 'Remove member'
                  : 'Leave group'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
