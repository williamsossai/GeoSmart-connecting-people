import React, { useState } from 'react';
import { useAuth } from './AuthContext.tsx';
import {
  MapPin,
  Compass,
  Users,
  Lock,
  Globe,
  Share2,
  Settings,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import { UserAvatar } from './UserAvatar.tsx';
import { AvatarStudioModal } from './AvatarStudioModal.tsx';
import { updateUserAvatarFs } from '../lib/firestore-repo.ts';
import type { AvatarStyle } from '../lib/avatar-presets.ts';

interface ProfileViewProps {
  onNavigate: (tab: 'family' | 'community' | 'place') => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({ onNavigate }) => {
  const { currentUser, userOverview, refreshOverview } = useAuth();
  const [showAvatarStudio, setShowAvatarStudio] = useState(false);
  const [avatarNotice, setAvatarNotice] = useState<string | null>(null);

  const visibility = userOverview?.profile?.visibility || 'private';
  const firstName = userOverview?.person?.firstName || 'User';
  const lastName = userOverview?.person?.lastName || '';
  const fullName = `${firstName} ${lastName}`.trim();
  const otherNames = userOverview?.person?.otherNames;
  const email = userOverview?.user?.email || '';
  const bio = userOverview?.profile?.bio;
  const residenceSummary = userOverview?.profile?.currentResidenceSummary;
  const originSummary = userOverview?.profile?.originSummary;
  const avatarUrl = userOverview?.profile?.avatarUrl || null;
  const avatarStyle = userOverview?.profile?.avatarStyle || null;

  const stats = userOverview?.stats || {
    countriesCount: 0,
    placesCount: 0,
    communitiesCount: 0,
    familyCount: 0,
  };

  const handleSaveAvatar = async (result: { avatarUrl: string | null; avatarStyle: AvatarStyle }) => {
    if (!currentUser?.uid) return;
    await updateUserAvatarFs(currentUser.uid, result);
    await refreshOverview();
    setAvatarNotice('Your new profile picture is live across GeoSmart.');
    setTimeout(() => setAvatarNotice(null), 4000);
  };

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-10 space-y-4 sm:space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-xl sm:text-3xl font-bold text-[#05224C] tracking-tight">
          My Profile
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-0.5 sm:mt-1">
          Who am I? Your personal identity, biography, and lineage foundation.
        </p>
      </div>

      {avatarNotice && (
        <div role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{avatarNotice}</span>
        </div>
      )}

      {/* Main Profile Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-8 space-y-5 sm:space-y-6">
          {/* Identity badge row */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-center space-x-4">
              <button
                type="button"
                onClick={() => setShowAvatarStudio(true)}
                aria-label="Open Avatar and Photo Studio"
                title="Click to customize your profile picture"
                className="group relative rounded-full shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#05224C] focus-visible:ring-offset-2 transition hover:scale-[1.03] active:scale-95"
              >
                <UserAvatar
                  firstName={firstName}
                  lastName={lastName}
                  displayName={fullName}
                  avatarUrl={avatarUrl}
                  avatarStyle={avatarStyle}
                  size="xl"
                />
              </button>
              <div className="min-w-0">
                <h2 className="text-xl font-bold text-slate-900">
                  {fullName}
                  {otherNames && (
                    <span className="text-slate-500 font-normal ml-1.5 text-base">
                      ({otherNames})
                    </span>
                  )}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 truncate">{email}</p>
                <button
                  type="button"
                  onClick={() => setShowAvatarStudio(true)}
                  className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-[#05224C] transition"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Change photo or character</span>
                </button>
              </div>
            </div>

            {/* Privacy badge */}
            <div className="flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-semibold border capitalize bg-slate-50 text-slate-700 border-slate-200 self-start">
              {visibility === 'private' ? (
                <Lock className="w-3.5 h-3.5 text-slate-500" />
              ) : visibility === 'shared' ? (
                <Share2 className="w-3.5 h-3.5 text-sky-600" />
              ) : (
                <Globe className="w-3.5 h-3.5 text-emerald-600" />
              )}
              <span>{visibility} Record</span>
            </div>
          </div>

          {/* Bio */}
          <div>
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
              Bio & Personal Story
            </h3>
            <p className="text-sm text-slate-700 leading-relaxed">
              {bio ? (
                bio
              ) : (
                <span className="text-slate-400 italic">
                  No biography provided yet.
                </span>
              )}
            </p>
          </div>

          {/* Summaries Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100">
            <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-100">
              <div className="flex items-center space-x-2 text-xs font-bold text-[#05224C] mb-1">
                <MapPin className="w-4 h-4 text-sky-700" />
                <span>Current Residence</span>
              </div>
              <p className="text-sm text-slate-700">
                {residenceSummary || <span className="text-slate-400 italic">Not specified</span>}
              </p>
            </div>

            <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-100">
              <div className="flex items-center space-x-2 text-xs font-bold text-[#05224C] mb-1">
                <Globe className="w-4 h-4 text-sky-700" />
                <span>Personal Origin</span>
              </div>
              <p className="text-sm text-slate-700">
                {originSummary || <span className="text-slate-400 italic">Not specified</span>}
              </p>
            </div>
          </div>

          {/* Summary Connections Links */}
          <div className="pt-4 border-t border-slate-100">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">
              Connected Foundation Summary
            </h3>
            <div className="grid grid-cols-3 gap-3 text-center">
              <button
                onClick={() => onNavigate('family')}
                className="p-3.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70 transition group"
              >
                <Users className="w-4 h-4 mx-auto text-slate-600 group-hover:text-[#05224C] mb-1" />
                <div className="text-lg font-bold text-[#05224C]">{stats.familyCount}</div>
                <div className="text-[11px] font-medium text-slate-500">Family Members</div>
              </button>
              <button
                onClick={() => onNavigate('community')}
                className="p-3.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70 transition group"
              >
                <Compass className="w-4 h-4 mx-auto text-slate-600 group-hover:text-[#05224C] mb-1" />
                <div className="text-lg font-bold text-[#05224C]">{stats.communitiesCount}</div>
                <div className="text-[11px] font-medium text-slate-500">Communities</div>
              </button>
              <button
                onClick={() => onNavigate('place')}
                className="p-3.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70 transition group"
              >
                <MapPin className="w-4 h-4 mx-auto text-slate-600 group-hover:text-[#05224C] mb-1" />
                <div className="text-lg font-bold text-[#05224C]">{stats.placesCount}</div>
                <div className="text-[11px] font-medium text-slate-500">Connected Places</div>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Profile quick-tip note */}
      <div className="p-4 rounded-xl bg-sky-50/60 border border-sky-100 flex items-center justify-between text-xs text-slate-600">
        <div className="flex items-center space-x-2.5">
          <Settings className="w-4 h-4 text-sky-700 flex-shrink-0" />
          <span>
            Looking for account controls? <strong>Edit Profile</strong> and <strong>Settings</strong> (including <strong>Export My Data</strong> and <strong>Delete My Data</strong>) are available in your <strong>Profile button</strong> at the top right.
          </span>
        </div>
      </div>

      <AvatarStudioModal
        isOpen={showAvatarStudio}
        onClose={() => setShowAvatarStudio(false)}
        firstName={firstName}
        lastName={lastName}
        displayName={fullName}
        initialAvatarUrl={avatarUrl}
        initialAvatarStyle={avatarStyle}
        onSave={handleSaveAvatar}
      />
    </div>
  );
};
