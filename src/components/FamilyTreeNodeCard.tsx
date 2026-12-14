import React from 'react';
import { CheckCircle, Mail, MapPin, Lock, Eye, Users, HelpCircle } from 'lucide-react';
import type { FamilyTreeNode } from '../types.ts';
import {
  formatParentPairLabel,
  getAnchorContextPhrase,
  getDisplayRelationshipLabel,
} from '../lib/family-relationships.ts';
import {
  TRAIT_CATEGORY_PALETTE,
  getDominantTraitCategory,
} from '../lib/family-tree-traits.ts';
import { TraitCategoryIcon } from './FamilyTreeTraitsPanel.tsx';
import { UserAvatar } from './UserAvatar.tsx';

export interface FamilyTreeNodeCardProps {
  node: FamilyTreeNode;
  onClick: (node: FamilyTreeNode) => void;
  isFocused?: boolean;
  density?: 'compact' | 'comfortable';
  colorByTrait?: boolean;
  highlighted?: boolean;
  dimmed?: boolean;
  className?: string;
}

export const FamilyTreeNodeCard: React.FC<FamilyTreeNodeCardProps> = ({
  node,
  onClick,
  isFocused = false,
  density = 'comfortable',
  colorByTrait = false,
  highlighted = false,
  dimmed = false,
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

  const dominantTrait = colorByTrait ? getDominantTraitCategory(node) : null;
  const traitPalette = dominantTrait?.category
    ? TRAIT_CATEGORY_PALETTE[dominantTrait.category]
    : null;
  const shadedByTrait = colorByTrait;
  // When shaded by trait, light category surfaces take dark text even on Self so every card's color is legible.
  const useDarkSelfSurface = isSelf && !shadedByTrait;

  // Fit two compact cards comfortably side-by-side even on small mobile viewports (320px+)
  const widthClass =
    className ||
    (isCompact
      ? 'w-[calc(50%-0.375rem)] min-w-[134px] max-w-[190px] sm:w-48'
      : 'w-[min(100%,260px)] sm:w-60');

  const cardSurfaceClass = shadedByTrait
    ? traitPalette
      ? `${traitPalette.cardBgClass} ${traitPalette.cardBorderClass} ${traitPalette.cardHoverBorderClass} ${
          highlighted
            ? `ring-2 ring-offset-1 ${traitPalette.ringClass} shadow-sm`
            : isSelf
            ? 'ring-2 ring-[#05224C] shadow-sm'
            : isFocused
            ? 'ring-2 ring-sky-300 shadow-sm'
            : 'shadow-xs'
        } ${isUnconfirmed ? 'border-dashed' : ''}`
      : `bg-slate-50/90 hover:bg-slate-100/80 ${
          isUnconfirmed ? 'border-dashed border-amber-400' : 'border-slate-200 hover:border-slate-300'
        } ${
          highlighted
            ? 'ring-2 ring-offset-1 ring-slate-400 shadow-sm'
            : isSelf
            ? 'ring-2 ring-[#05224C] shadow-sm'
            : 'shadow-xs'
        }`
    : isSelf
    ? 'bg-gradient-to-b from-[#05224C] to-[#083068] text-white border-sky-400 shadow-md ring-2 ring-sky-400/35'
    : isFocused
    ? 'bg-sky-50/90 border-sky-500 shadow-sm ring-2 ring-sky-300'
    : isUnconfirmed
    ? 'bg-white hover:bg-amber-50/30 border-dashed border-amber-400 hover:border-amber-500 shadow-xs'
    : 'bg-white hover:bg-slate-50/80 border-slate-200 hover:border-slate-300 shadow-xs';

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
      } ${cardSurfaceClass} ${dimmed ? 'opacity-45' : ''}`}
    >
      {/* Top Meta Row: unboxed typographic relationship & status */}
      <div className="flex items-center justify-between gap-1.5 mb-2">
        <span
          className={`font-bold uppercase tracking-wider truncate min-w-0 flex-1 ${
            isCompact ? 'text-[9px]' : 'text-[10px]'
          } ${
            useDarkSelfSurface
              ? 'text-sky-200'
              : isSelf
              ? 'text-[#05224C]'
              : 'text-slate-600'
          }`}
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
              } ${useDarkSelfSurface ? 'text-emerald-300' : 'text-emerald-700'}`}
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
              className={useDarkSelfSurface ? 'text-slate-300' : 'text-slate-400'}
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
              useDarkSelfSurface
                ? 'bg-white text-[#05224C] font-extrabold'
                : isSelf
                ? 'bg-[#05224C] text-white font-extrabold'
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
              useDarkSelfSurface ? 'text-white' : 'text-slate-900 group-hover:text-[#05224C]'
            }`}
          >
            {node.firstName} {node.lastName}
          </h4>

          {node.otherNames && !isCompact && (
            <p className={`text-[11px] truncate ${useDarkSelfSurface ? 'text-slate-300' : 'text-slate-500'}`}>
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
              } ${useDarkSelfSurface ? 'text-sky-200' : 'text-slate-600'}`}
            >
              <MapPin className="w-2.5 h-2.5 flex-shrink-0 text-sky-600" />
              <span className="truncate">{node.placeOfOrigin}</span>
            </p>
          ) : !isCompact && !combinedParentLabel ? (
            <p className={`text-[10px] mt-0.5 truncate ${useDarkSelfSurface ? 'text-slate-300' : 'text-slate-500'}`}>
              {node.notes || 'Tap for details'}
            </p>
          ) : null}
        </div>
      </div>

      {/* Dominant Accepted Trait Category Row (when Colour-by-Trait mode is active) */}
      {shadedByTrait && (
        <div
          title={
            dominantTrait?.isTie
              ? `Tied top categories: ${dominantTrait.tiedCategories
                  .map((c) => TRAIT_CATEGORY_PALETTE[c].label)
                  .join(', ')}`
              : undefined
          }
          className={`mt-2 pt-1.5 border-t flex items-center justify-between gap-1.5 ${
            traitPalette
              ? 'border-slate-900/10'
              : 'border-slate-200/80'
          }`}
        >
          {traitPalette && dominantTrait?.category ? (
            <>
              <span
                className={`flex items-center gap-1 font-semibold truncate ${
                  isCompact ? 'text-[10px]' : 'text-[11px]'
                } ${traitPalette.textClass}`}
              >
                <TraitCategoryIcon category={dominantTrait.category} className="w-3 h-3 shrink-0" />
                <span className="truncate">{traitPalette.label}</span>
              </span>
              <span
                className={`shrink-0 tabular-nums font-medium ${
                  isCompact ? 'text-[10px]' : 'text-[11px]'
                } ${traitPalette.mutedTextClass}`}
              >
                {dominantTrait.totalTraits}{' '}
                {!isCompact && (dominantTrait.totalTraits === 1 ? 'trait' : 'traits')}
              </span>
            </>
          ) : (
            <span className={`text-slate-500 truncate ${isCompact ? 'text-[10px]' : 'text-[11px]'}`}>
              No shared traits
            </span>
          )}
        </div>
      )}

      {/* Footer prompt if living and not claimed */}
      {!isSelf && !node.hasAccount && node.isLiving && !isCompact && !shadedByTrait && (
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
