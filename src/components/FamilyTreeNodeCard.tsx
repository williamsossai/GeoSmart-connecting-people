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
            ? `ring-2 ring-offset-1 ${traitPalette.ringClass}`
            : isSelf
            ? 'ring-2 ring-gs-green'
            : isFocused
            ? 'ring-2 ring-gs-green/50'
            : ''
        } ${isUnconfirmed ? 'border-dashed' : ''}`
      : `bg-gs-bg hover:bg-gs-field ${
          isUnconfirmed ? 'border-dashed border-gs-ochre' : 'border-gs-border'
        } ${
          highlighted
            ? 'ring-2 ring-offset-1 ring-gs-muted'
            : isSelf
            ? 'ring-2 ring-gs-green'
            : ''
        }`
    : isSelf
    ? 'bg-gs-green-tint border-2 border-gs-green text-gs-text'
    : isFocused
    ? 'bg-gs-green-tint border-gs-green text-gs-text'
    : isUnconfirmed
    ? 'bg-gs-surface border-dashed border-gs-ochre hover:bg-gs-warning-bg/30'
    : 'bg-gs-surface hover:bg-gs-field/50 border-gs-border';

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
      className={`relative group cursor-pointer transition-all duration-150 text-left rounded-[14px] border select-none active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gs-green ${widthClass} ${
        isCompact ? 'p-2.5' : 'p-3 sm:p-3.5'
      } ${cardSurfaceClass} ${dimmed ? 'opacity-45' : ''}`}
    >
      {/* Top Meta Row: relationship & status */}
      <div className="flex items-center justify-between gap-1.5 mb-1.5">
        <span
          className={`font-bold uppercase tracking-wider truncate min-w-0 flex-1 ${
            isCompact ? 'text-[9px]' : 'text-[10px]'
          } ${isSelf ? 'text-gs-green' : 'text-gs-muted'}`}
        >
          {isSelf ? 'You' : getDisplayRelationshipLabel(node)}
        </span>

        <div className="flex items-center space-x-1.5 shrink-0">
          {node.hasAccount ? (
            <span
              title="Verified GeoSmart Member"
              className={`flex items-center space-x-1 font-medium text-gs-green ${
                isCompact ? 'text-[9px]' : 'text-[10px]'
              }`}
            >
              <CheckCircle className="w-3 h-3" aria-hidden="true" />
              <span className="hidden sm:inline">Member</span>
            </span>
          ) : !node.isLiving ? (
            <span
              title="Remembered Relative"
              className={`font-medium flex items-center space-x-1 text-gs-muted ${
                isCompact ? 'text-[9px]' : 'text-[10px]'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-gs-muted" />
              <span className="hidden sm:inline">In Memory</span>
            </span>
          ) : (
            <span
              title="Not on GeoSmart yet"
              className={`font-medium flex items-center space-x-1 text-gs-warning-fg ${
                isCompact ? 'text-[9px]' : 'text-[10px]'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-gs-ochre" />
              <span className="hidden sm:inline">Not joined</span>
            </span>
          )}

          {!isCompact && (
            <div title={`Visibility: ${node.visibility}`} className="text-gs-muted">
              {node.visibility === 'public' ? (
                <Eye className="w-3 h-3" aria-hidden="true" />
              ) : node.visibility === 'shared' ? (
                <Users className="w-3 h-3" aria-hidden="true" />
              ) : (
                <Lock className="w-3 h-3" aria-hidden="true" />
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main Avatar & Name */}
      <div className="flex items-center space-x-2.5">
        <div className="relative shrink-0">
          <UserAvatar
            firstName={node.firstName}
            lastName={node.lastName}
            avatarUrl={node.avatarUrl}
            avatarStyle={node.avatarStyle}
            size={isCompact ? 'xs' : 'sm'}
            showFrame={!isCompact}
            showFlair={!isCompact}
            fallbackClassName={
              isSelf
                ? 'bg-gs-green text-white font-bold'
                : 'bg-gs-green-tint text-gs-green font-bold'
            }
          />
        </div>

        <div className="min-w-0 flex-1">
          <h4
            className={`font-bold truncate text-gs-text group-hover:text-gs-green ${
              isCompact ? 'text-xs leading-tight' : 'text-[13px]'
            }`}
          >
            {node.firstName} {node.lastName}
          </h4>

          {node.otherNames && !isCompact && (
            <p className="text-[11px] truncate text-gs-muted">({node.otherNames})</p>
          )}

          {isUnconfirmed && (
            <p
              title="Unconfirmed relationship — open profile to confirm"
              className={`flex items-center gap-1 font-medium text-gs-warning-fg ${
                isCompact ? 'text-[9px]' : 'text-[10px]'
              }`}
            >
              <HelpCircle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              <span>Unconfirmed</span>
            </p>
          )}

          {!isSelf && combinedParentLabel && (
            <p className={`truncate ${isCompact ? 'text-[10px]' : 'text-[11px]'} text-gs-green font-medium`}>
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
            <p className={`truncate ${isCompact ? 'text-[10px]' : 'text-[11px]'} text-gs-muted`}>
              {[node.birthDate, node.deathDate].filter(Boolean).join(' – ')}
            </p>
          )}

          {node.placeOfOrigin ? (
            <p
              className={`flex items-center space-x-1 mt-0.5 truncate ${
                isCompact ? 'text-[10px]' : 'text-[11px]'
              } text-gs-muted`}
            >
              <MapPin className="w-2.5 h-2.5 shrink-0 text-gs-green" aria-hidden="true" />
              <span className="truncate">{node.placeOfOrigin}</span>
            </p>
          ) : !isCompact && !combinedParentLabel && node.notes ? (
            <p className="text-[10px] mt-0.5 truncate text-gs-muted">{node.notes}</p>
          ) : null}
        </div>
      </div>

      {/* Dominant Accepted Trait Category Row */}
      {shadedByTrait && (
        <div
          title={
            dominantTrait?.isTie
              ? `Tied top categories: ${dominantTrait.tiedCategories
                  .map((c) => TRAIT_CATEGORY_PALETTE[c].label)
                  .join(', ')}`
              : undefined
          }
          className="mt-2 pt-1.5 border-t border-gs-border flex items-center justify-between gap-1.5"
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
            <span className={`text-gs-muted truncate ${isCompact ? 'text-[10px]' : 'text-[11px]'}`}>
              No shared traits
            </span>
          )}
        </div>
      )}

      {!isSelf && !node.hasAccount && node.isLiving && !isCompact && !shadedByTrait && (
        <div className="mt-2 pt-1.5 border-t border-gs-border flex items-center justify-between text-[10px] text-gs-green font-semibold">
          <span className="flex items-center space-x-1">
            <Mail className="w-2.5 h-2.5" aria-hidden="true" />
            <span>Invite to GeoSmart</span>
          </span>
          <span>→</span>
        </div>
      )}
    </div>
  );
};
