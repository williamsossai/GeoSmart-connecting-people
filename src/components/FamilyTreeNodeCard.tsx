import React from 'react';
import { CheckCircle, Mail, MapPin, Lock, Eye, Users, HelpCircle } from 'lucide-react';
import type { FamilyTreeNode } from '../types.ts';
import {
  formatParentPairLabel,
  getAnchorContextPhrase,
  getDisplayRelationshipLabel,
} from '../lib/family-relationships.ts';
import { UserAvatar } from './UserAvatar.tsx';

export interface FamilyTreeNodeCardProps {
  node: FamilyTreeNode;
  onClick: (node: FamilyTreeNode) => void;
  isFocused?: boolean;
  density?: 'compact' | 'comfortable';
  className?: string;
}

export const FamilyTreeNodeCard: React.FC<FamilyTreeNodeCardProps> = ({
  node,
  onClick,
  isFocused = false,
  density = 'comfortable',
  className = '',
}) => {
  const isSelf = Boolean(node.isSelf);
  const isCompact = density === 'compact';
  const isUnconfirmed = !isSelf && node.relationshipConfidence === 'unconfirmed';
  const combinedParentLabel = formatParentPairLabel(
    node.anchorName,
    node.coAnchorName,
    node.anchorPersonNumericId,
  );

  // Fit two compact cards comfortably side-by-side even on small mobile viewports (320px+)
  const widthClass =
    className ||
    (isCompact
      ? 'w-[calc(50%-0.375rem)] min-w-[134px] max-w-[190px] sm:w-48'
      : 'w-[min(100%,260px)] sm:w-60');

  return (
    <div
      onClick={() => onClick(node)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onClick(node);
        }
      }}
      id={`family-node-${node.personId}`}
      role="button"
      tabIndex={0}
      className={`relative group cursor-pointer transition-all duration-200 text-left rounded-xl border select-none active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#05224C] ${widthClass} ${
        isCompact ? 'p-2.5 sm:p-3' : 'p-3.5 sm:p-4'
      } ${
        isSelf
          ? 'bg-gradient-to-b from-[#05224C] to-[#083068] text-white border-sky-400 shadow-md ring-2 ring-sky-400/35'
          : isFocused
          ? 'bg-sky-50/90 border-sky-500 shadow-sm ring-2 ring-sky-300'
          : isUnconfirmed
          ? 'bg-white hover:bg-amber-50/30 border-dashed border-amber-400 hover:border-amber-500 shadow-xs'
          : 'bg-white hover:bg-slate-50/80 border-slate-200 hover:border-slate-300 shadow-xs'
      }`}
    >
      {/* Top Meta Row: unboxed typographic relationship & status */}
      <div className="flex items-center justify-between gap-1.5 mb-2">
        <span
          className={`font-bold uppercase tracking-wider truncate min-w-0 flex-1 ${
            isCompact ? 'text-[9px]' : 'text-[10px]'
          } ${isSelf ? 'text-sky-200' : 'text-slate-500'}`}
        >
          {isSelf ? 'You' : getDisplayRelationshipLabel(node)}
        </span>

        {/* Verification & Visibility */}
        <div className="flex items-center space-x-1.5 flex-shrink-0">
          {node.hasAccount ? (
            <span
              title="Verified GeoSmart Member"
              className={`flex items-center space-x-1 font-medium ${
                isCompact ? 'text-[9px]' : 'text-[10px]'
              } ${isSelf ? 'text-emerald-300' : 'text-emerald-700'}`}
            >
              <CheckCircle className="w-3 h-3" />
              <span className="hidden sm:inline">Member</span>
            </span>
          ) : !node.isLiving ? (
            <span
              title="Remembered Relative (Deceased)"
              className={`font-medium flex items-center space-x-1 text-slate-500 ${
                isCompact ? 'text-[9px]' : 'text-[10px]'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
              <span className="hidden sm:inline">In Memory</span>
            </span>
          ) : (
            <span
              title="Family profile (Unclaimed account)"
              className={`font-medium flex items-center space-x-1 text-amber-700 ${
                isCompact ? 'text-[9px]' : 'text-[10px]'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              <span className="hidden sm:inline">Unlinked</span>
            </span>
          )}

          {!isCompact && (
            <div
              title={`Visibility: ${node.visibility}`}
              className={isSelf ? 'text-slate-300' : 'text-slate-400'}
            >
              {node.visibility === 'public' ? (
                <Eye className="w-3 h-3" />
              ) : node.visibility === 'shared' ? (
                <Users className="w-3 h-3" />
              ) : (
                <Lock className="w-3 h-3" />
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main Avatar & Name */}
      <div className="flex items-center space-x-2.5">
        <div className="relative flex-shrink-0">
          <UserAvatar
            firstName={node.firstName}
            lastName={node.lastName}
            avatarUrl={node.avatarUrl}
            avatarStyle={node.avatarStyle}
            size={isCompact ? 'sm' : 'md'}
            showFrame={!isCompact}
            showFlair={!isCompact}
            fallbackClassName={
              isSelf
                ? 'bg-white text-[#05224C] font-extrabold'
                : 'bg-slate-100 text-[#05224C] border border-slate-200'
            }
          />
          {node.hasAccount && (!node.avatarStyle?.flair || node.avatarStyle.flair === 'none' || isCompact) && (
            <span
              className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 sm:w-3 sm:h-3 bg-emerald-500 border-2 border-white rounded-full"
              title="Active account"
            />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <h4
            className={`font-semibold truncate ${isCompact ? 'text-xs leading-tight' : 'text-sm'} ${
              isSelf ? 'text-white' : 'text-slate-900 group-hover:text-[#05224C]'
            }`}
          >
            {node.firstName} {node.lastName}
          </h4>

          {node.otherNames && !isCompact && (
            <p className={`text-[11px] truncate ${isSelf ? 'text-slate-300' : 'text-slate-500'}`}>
              ({node.otherNames})
            </p>
          )}

          {isUnconfirmed && (
            <p
              title="Unconfirmed relationship — open card to confirm"
              className={`flex items-center gap-1 font-medium text-amber-800 ${
                isCompact ? 'text-[9px]' : 'text-[10px]'
              }`}
            >
              <HelpCircle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              <span>Unconfirmed</span>
            </p>
          )}

          {!isSelf && combinedParentLabel && (
            <p className={`truncate ${isCompact ? 'text-[10px]' : 'text-[11px]'} text-sky-700 font-medium`}>
              {isCompact
                ? `via ${combinedParentLabel}`
                : getAnchorContextPhrase(
                    node.anchorRelationshipType,
                    node.anchorName,
                    node.gender,
                    node.coAnchorName,
                    node.anchorPersonNumericId,
                  ) || `via ${combinedParentLabel}`}
            </p>
          )}

          {!node.isLiving && (node.birthDate || node.deathDate) && (
            <p className={`truncate ${isCompact ? 'text-[10px]' : 'text-[11px]'} text-slate-500`}>
              {[node.birthDate, node.deathDate].filter(Boolean).join(' – ')}
            </p>
          )}

          {/* Place of Origin / Roots */}
          {node.placeOfOrigin ? (
            <p
              className={`flex items-center space-x-1 mt-0.5 truncate ${
                isCompact ? 'text-[10px]' : 'text-[11px]'
              } ${isSelf ? 'text-sky-200' : 'text-slate-500'}`}
            >
              <MapPin className="w-2.5 h-2.5 flex-shrink-0 text-sky-500" />
              <span className="truncate">{node.placeOfOrigin}</span>
            </p>
          ) : !isCompact && !combinedParentLabel ? (
            <p className={`text-[10px] mt-0.5 truncate ${isSelf ? 'text-slate-300' : 'text-slate-400'}`}>
              {node.notes || 'Tap for details'}
            </p>
          ) : null}
        </div>
      </div>

      {/* Footer prompt if living and not claimed */}
      {!isSelf && !node.hasAccount && node.isLiving && !isCompact && (
        <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-sky-700 font-medium group-hover:text-sky-800">
          <span className="flex items-center space-x-1">
            <Mail className="w-2.5 h-2.5" />
            <span>Invite / Link account</span>
          </span>
          <span>→</span>
        </div>
      )}
    </div>
  );
};
