import React, { useState, useRef, useEffect } from 'react';
import {
  LogOut,
  ChevronDown,
  Edit3,
  Settings,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import { LanguageSelector } from './LanguageSelector.tsx';
import { useTranslation } from '../i18n/LanguageContext.tsx';

interface NavigationProps {
  onNavigate: (tab: 'home' | 'profile') => void;
  onOpenEditProfile: () => void;
  onOpenSettings: () => void;
}

export const Navigation: React.FC<NavigationProps> = ({
  onNavigate,
  onOpenEditProfile,
  onOpenSettings,
}) => {
  const { currentUser, userOverview, signOut } = useAuth();
  const { t } = useTranslation();

  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside or pressing Escape
  useEffect(() => {
    if (!isProfileMenuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isProfileMenuOpen]);

  // Close logout confirmation modal on Escape
  useEffect(() => {
    if (!showLogoutConfirm) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !loggingOut) {
        setShowLogoutConfirm(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showLogoutConfirm, loggingOut]);

  const firstName = userOverview?.person?.firstName || '';
  const lastName = userOverview?.person?.lastName || '';
  const displayName = userOverview?.user.displayName || (firstName ? `${firstName} ${lastName}`.trim() : currentUser?.email?.split('@')[0] || 'Profile');
  const userEmail = userOverview?.user.email || currentUser?.email || '';

  const handleConfirmLogout = async () => {
    setLoggingOut(true);
    try {
      await signOut();
      setShowLogoutConfirm(false);
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <header className="relative z-30 shrink-0 bg-[#05224C] text-white shadow-sm">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex h-14 sm:h-16 items-center justify-between">
          {/* Logo & Brand */}
          <div className="flex items-center space-x-6">
            <button
              onClick={() => onNavigate('home')}
              aria-label={t('nav.overviewAria')}
              className="group flex items-center space-x-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-300"
            >
              <div className="w-8 h-8 rounded bg-white/10 flex items-center justify-center text-sky-300 font-bold tracking-wider group-hover:bg-white/20 transition">
                GS
              </div>
              <div>
                <span className="text-lg sm:text-xl font-bold tracking-tight text-white">{t('app.name')}</span>
                <span className="hidden sm:inline-block ml-2 text-xs text-sky-200 font-medium px-2 py-0.5 rounded bg-white/15">
                  {t('app.tagline')}
                </span>
              </div>
            </button>
          </div>

          {/* Right Action Items */}
          <div className="flex items-center space-x-2 sm:space-x-3">
            {/* Profile Button with Dropdown Menu */}
            {currentUser && (
              <div className="relative" ref={menuRef}>
                <button
                  onClick={() => setIsProfileMenuOpen(!isProfileMenuOpen)}
                  aria-expanded={isProfileMenuOpen}
                  aria-label={t('nav.accountMenuAria')}
                  className={`flex items-center space-x-2 py-1.5 px-2 sm:px-3 rounded-xl border transition min-h-10 ${
                    isProfileMenuOpen
                      ? 'bg-white/20 border-white/30 text-white shadow-inner'
                      : 'bg-white/10 hover:bg-white/15 border-white/15 text-slate-100'
                  }`}
                >
                  {/* Profile Avatar */}
                  <UserAvatar
                    firstName={firstName}
                    lastName={lastName}
                    displayName={displayName}
                    avatarUrl={userOverview?.profile?.avatarUrl}
                    avatarStyle={userOverview?.profile?.avatarStyle}
                    size="xs"
                    showFrame={false}
                    showFlair={false}
                    fallbackClassName="bg-sky-300 text-[#05224C] font-bold"
                  />

                  {/* Profile Label */}
                  <span className="text-xs font-semibold max-w-[120px] truncate hidden sm:inline">
                    {displayName}
                  </span>

                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-300 transition-transform duration-200 ${
                      isProfileMenuOpen ? 'rotate-180 text-white' : ''
                    }`}
                  />
                </button>

                {/* Dropdown Menu */}
                {isProfileMenuOpen && (
                  <div className="absolute right-0 mt-2 w-64 sm:w-72 bg-white rounded-2xl shadow-2xl border border-slate-200 py-2 z-50 text-slate-800 animate-in fade-in zoom-in-95">
                    {/* User Profile Header */}
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center space-x-3">
                      <UserAvatar
                        firstName={firstName}
                        lastName={lastName}
                        displayName={displayName}
                        avatarUrl={userOverview?.profile?.avatarUrl}
                        avatarStyle={userOverview?.profile?.avatarStyle}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {displayName}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {userEmail}
                        </p>
                        <button
                          onClick={() => {
                            onNavigate('profile');
                            setIsProfileMenuOpen(false);
                          }}
                          className="text-[11px] font-semibold text-sky-700 hover:text-sky-900 mt-1 inline-block"
                        >
                          {t('nav.viewProfile')}
                        </button>
                      </div>
                    </div>

                    {/* Menu Items */}
                    <div className="py-1">
                      <button
                        onClick={() => {
                          setIsProfileMenuOpen(false);
                          onOpenEditProfile();
                        }}
                        className="w-full min-h-10 px-4 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center space-x-2.5 transition"
                      >
                        <Edit3 className="w-4 h-4 text-slate-500" />
                        <span>{t('nav.editProfile')}</span>
                      </button>

                      <button
                        onClick={() => {
                          setIsProfileMenuOpen(false);
                          onOpenSettings();
                        }}
                        className="w-full min-h-10 px-4 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center space-x-2.5 transition"
                      >
                        <Settings className="w-4 h-4 text-slate-500" />
                        <span>{t('nav.privacySettings')}</span>
                      </button>
                    </div>

                    <div className="border-t border-slate-100 my-1" />

                    {/* Quick App Language Selector */}
                    <div className="px-4 py-2">
                      <LanguageSelector variant="compact" className="w-full justify-between" />
                    </div>

                    <div className="border-t border-slate-100 my-1" />

                    {/* Session Action */}
                    <div className="py-1">
                      <button
                        onClick={() => {
                          setIsProfileMenuOpen(false);
                          setShowLogoutConfirm(true);
                        }}
                        className="w-full min-h-10 px-4 py-2 text-left text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 flex items-center space-x-2.5 transition"
                      >
                        <LogOut className="w-4 h-4 text-slate-500" />
                        <span>{t('nav.logOut')}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Log Out Confirmation Modal */}
      {showLogoutConfirm && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !loggingOut) {
              setShowLogoutConfirm(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-confirm-title"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-slate-800 shadow-2xl space-y-4"
          >
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-[#05224C]">
              <LogOut className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1.5 text-center">
              <h2 id="logout-confirm-title" className="text-base font-bold text-slate-900">
                {t('nav.logoutConfirmTitle')}
              </h2>
              <p className="text-xs leading-relaxed text-slate-600">
                {t('nav.logoutConfirmBody')}
              </p>
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => setShowLogoutConfirm(false)}
                className="flex-1 min-h-10 rounded-xl bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 transition disabled:opacity-50"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => void handleConfirmLogout()}
                className="flex-1 min-h-10 rounded-xl bg-[#05224C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#07306b] transition disabled:opacity-50"
              >
                {loggingOut ? t('nav.loggingOut') : t('nav.logOut')}
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
