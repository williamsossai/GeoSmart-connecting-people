import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Compass,
  Search,
  Maximize2,
  SlidersHorizontal,
  Palette,
  X,
} from 'lucide-react';
import { FamilyTreeNodeCard } from './FamilyTreeNodeCard.tsx';
import { getDisplayRelationshipLabel, getGenerationTitle } from '../lib/family-relationships.ts';
import { getNodeTraitHighlightState } from '../lib/family-tree-traits.ts';
import { FamilyLineageHierarchy } from './FamilyLineageHierarchy.tsx';
import type { FamilyTreeGraph, FamilyTreeNode, TraitCategory } from '../types.ts';

interface FamilyTreeCanvasProps {
  tree: FamilyTreeGraph;
  onSelectNode: (node: FamilyTreeNode) => void;
  layoutStyle: 'canvas' | 'hierarchy';
  density: 'compact' | 'comfortable';
  onDensityChange: (density: 'compact' | 'comfortable') => void;
  colorByTrait?: boolean;
  onColorByTraitChange?: (enabled: boolean) => void;
  activeTraitCategory?: TraitCategory | 'none' | null;
  spotlightPersonIds?: Set<number> | null;
  mobileSearchOpen?: boolean;
  onMobileSearchOpenChange?: (open: boolean) => void;
  fitTrigger?: number;
}

const GenerationDivider: React.FC<{ label: string; accentClass?: string }> = ({
  label,
  accentClass = 'text-slate-500',
}) => (
  <div className="flex w-full max-w-md items-center gap-3 px-2">
    <div className="h-px flex-1 bg-slate-200/90" />
    <span className={`shrink-0 text-[10px] font-bold uppercase tracking-[0.12em] ${accentClass}`}>
      {label}
    </span>
    <div className="h-px flex-1 bg-slate-200/90" />
  </div>
);

export const FamilyTreeCanvas: React.FC<FamilyTreeCanvasProps> = ({
  tree,
  onSelectNode,
  layoutStyle,
  density,
  onDensityChange,
  colorByTrait = false,
  onColorByTraitChange,
  activeTraitCategory = null,
  spotlightPersonIds = null,
  mobileSearchOpen = false,
  onMobileSearchOpenChange,
  fitTrigger = 0,
}) => {
  const [zoom, setZoom] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const canvasRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const getHighlight = (node: FamilyTreeNode) =>
    colorByTrait
      ? getNodeTraitHighlightState(node, {
          activeCategory: activeTraitCategory,
          spotlightPersonIds,
        })
      : { highlighted: false, dimmed: false };

  // Zoom controls
  const handleZoomIn = () => setZoom((z) => Math.min(Math.round((z + 0.15) * 100) / 100, 1.8));
  const handleZoomOut = () => setZoom((z) => Math.max(Math.round((z - 0.15) * 100) / 100, 0.45));
  const handleResetZoom = () => setZoom(1);

  // Auto-fit to screen: calculates zoom level to fit tree within viewport width without horizontal overflow
  const handleFitToScreen = useCallback(() => {
    if (!canvasRef.current || !contentRef.current) return;
    const containerWidth = canvasRef.current.clientWidth;
    const contentWidth = contentRef.current.scrollWidth;

    if (containerWidth > 0 && contentWidth > 0) {
      const available = containerWidth - 24;
      const fitRatio = available / contentWidth;
      const newZoom = Math.min(1.0, Math.max(0.45, Math.round(fitRatio * 100) / 100));
      setZoom(newZoom);
    }
  }, []);

  // On mount, tree updates, or external fit requests, fit the diagram to the available width.
  useEffect(() => {
    const timer = setTimeout(() => {
      handleFitToScreen();
    }, 150);

    return () => clearTimeout(timer);
  }, [tree, fitTrigger, handleFitToScreen]);

  const handleCenterOnMe = () => {
    const el = document.getElementById(`family-node-${tree.self.personId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
    }
  };

  // Group nodes into dynamic generational bands
  const selfNode = tree.self;
  const extended = tree.nodes.filter((n) => Boolean(n.isExtended));
  const spouses = tree.nodes.filter(
    (n) =>
      !n.isSelf &&
      !n.isExtended &&
      n.generation === 0 &&
      (n.anchorRelationshipType || n.relationshipType) === 'spouse' &&
      (!n.anchorPersonNumericId || n.anchorPersonNumericId === 0),
  );
  const spouseIds = new Set(spouses.map((n) => n.personId));
  const siblings = tree.nodes.filter(
    (n) => !n.isSelf && !n.isExtended && n.generation === 0 && !spouseIds.has(n.personId),
  );
  const ancestorGenerations = Array.from(
    new Set<number>(tree.nodes.filter((n) => !n.isExtended && n.generation > 0).map((n) => n.generation)),
  ).sort((a, b) => b - a);
  const descendantGenerations = Array.from(
    new Set<number>(tree.nodes.filter((n) => !n.isExtended && n.generation < 0).map((n) => n.generation)),
  ).sort((a, b) => b - a);

  // Filtered by search if any
  const matchesSearch = (node: FamilyTreeNode) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const name = `${node.firstName} ${node.lastName} ${node.otherNames || ''} ${node.anchorName || ''} ${node.coAnchorName || ''}`.toLowerCase();
    const rel = getDisplayRelationshipLabel(node).toLowerCase();
    const origin = (node.placeOfOrigin || '').toLowerCase();
    return name.includes(q) || rel.includes(q) || origin.includes(q);
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
      {layoutStyle === 'canvas' && (
        <>
          {/* Mobile search bar: only rendered when toggled via the header 3-dot menu */}
          {(mobileSearchOpen || searchQuery.trim().length > 0) && (
            <div className="sm:hidden border-b border-slate-200 bg-slate-50/80 px-3 py-2">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    autoFocus
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search relatives by name, role, or origin..."
                    aria-label="Search relatives"
                    className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] bg-white min-h-10"
                  />
                </div>
                <button
                  type="button"
                  aria-label="Close search"
                  onClick={() => {
                    setSearchQuery('');
                    onMobileSearchOpenChange?.(false);
                  }}
                  className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Tablet & Desktop inline toolbar */}
          <div className="hidden sm:flex px-5 py-3 bg-slate-50 border-b border-slate-200 flex-col lg:flex-row lg:items-center justify-between gap-3">
            <p className="text-xs font-medium text-slate-600">
              {tree.summary.totalMembers} {tree.summary.totalMembers === 1 ? 'member' : 'members'} · {tree.summary.generationsCount}{' '}
              {tree.summary.generationsCount === 1 ? 'generation' : 'generations'}
              {tree.summary.placesCount > 0 ? ` · ${tree.summary.placesCount} ${tree.summary.placesCount === 1 ? 'origin' : 'origins'}` : ''}
            </p>

            <div className="flex items-center flex-wrap gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search relatives..."
                  aria-label="Search relatives"
                  className="pl-8 pr-2.5 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] bg-white w-40 lg:w-48 min-h-10"
                />
              </div>

              {onColorByTraitChange && (
                <button
                  type="button"
                  onClick={() => onColorByTraitChange(!colorByTrait)}
                  aria-pressed={colorByTrait}
                  title="Shade people by their dominant accepted trait category"
                  className={`min-h-10 rounded-lg border px-3 text-xs font-semibold flex items-center gap-1.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#05224C] ${
                    colorByTrait
                      ? 'border-[#05224C] bg-[#05224C] text-white shadow-2xs'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Palette aria-hidden="true" className="w-3.5 h-3.5" />
                  <span>Colour by trait</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onDensityChange(density === 'compact' ? 'comfortable' : 'compact')}
                aria-label={`Card size: ${density}. Switch to ${density === 'compact' ? 'comfortable' : 'compact'}.`}
                title={`Switch to ${density === 'compact' ? 'Comfortable' : 'Compact'} cards`}
                aria-pressed={density === 'comfortable'}
                className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#05224C]"
              >
                <SlidersHorizontal aria-hidden="true" className="w-4 h-4 text-slate-500" />
                <span className="capitalize">{density}</span>
              </button>

              <button
                type="button"
                onClick={handleFitToScreen}
                title="Fit Tree to Viewport"
                aria-label="Fit tree to viewport"
                className="min-h-10 px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium flex items-center gap-1 transition shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#05224C]"
              >
                <Maximize2 className="w-3.5 h-3.5 text-slate-600" />
                <span>Fit</span>
              </button>

              <div className="flex items-center bg-white border border-slate-300 rounded-lg overflow-hidden shadow-2xs">
                <button
                  type="button"
                  onClick={handleZoomOut}
                  title="Zoom out"
                  aria-label="Zoom out"
                  className="min-h-10 min-w-10 flex items-center justify-center text-slate-600 hover:bg-slate-100 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#05224C]"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-1.5 text-[11px] font-mono font-medium text-slate-600 min-w-[36px] text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  title="Zoom in"
                  aria-label="Zoom in"
                  className="min-h-10 min-w-10 flex items-center justify-center text-slate-600 hover:bg-slate-100 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#05224C]"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleResetZoom}
                  title="Reset to 100%"
                  aria-label="Reset zoom to 100 percent"
                  className="min-h-10 min-w-10 flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 border-l border-slate-200 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#05224C]"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleCenterOnMe}
                title="Center Tree on You"
                aria-label="Center tree on you"
                className="min-h-10 px-3 rounded-lg bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-medium flex items-center gap-1.5 transition shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#05224C]"
              >
                <Compass className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Center</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* Main Content Area */}
      {layoutStyle === 'hierarchy' ? (
        <div className="p-3 sm:p-6 bg-white overflow-auto max-h-[75vh]">
          <FamilyLineageHierarchy
            tree={tree}
            onSelectNode={onSelectNode}
            colorByTrait={colorByTrait}
            activeTraitCategory={activeTraitCategory}
            spotlightPersonIds={spotlightPersonIds}
          />
        </div>
      ) : (
        /* Interactive Diagram Canvas with floating mobile controls inside canvas */
        <div className="relative">
          {/* Mobile quick tip inside diagram */}
          <div className="sm:hidden border-b border-slate-100 bg-slate-50/60 px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-slate-600">
            <span className="truncate">Tap any card to view or grow that branch</span>
            <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-500 tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
          </div>

          <div
            ref={canvasRef}
            className="relative overflow-auto p-3 pb-20 sm:p-8 min-h-[55dvh] sm:min-h-[520px] max-h-[75dvh] bg-gradient-to-b from-slate-50/70 via-white to-slate-50/40"
          >
            {/* Visual Canvas Inner Container */}
            <div
              ref={contentRef}
              style={{
                transform: `scale(${zoom})`,
                transformOrigin: 'top center',
                transition: 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
              }}
              className="flex flex-col items-center space-y-5 sm:space-y-8 py-2 sm:py-4 mx-auto w-full sm:w-fit min-w-0 max-w-full"
            >
              {/* DYNAMIC ANCESTOR TIERS (+N ... +2, +1) */}
              {ancestorGenerations.map((gen) => {
                const tierNodes = tree.nodes
                  .filter((n) => !n.isExtended && n.generation === gen)
                  .filter(matchesSearch);
                if (tierNodes.length === 0 && searchQuery.trim()) return null;
                const tierTitle =
                  gen === 1 && tierNodes.some((n) => n.relationshipType !== 'parent')
                    ? 'Parents, Aunts & Uncles'
                    : getGenerationTitle(gen);
                return (
                  <div key={`gen-anc-${gen}`} className="flex flex-col items-center space-y-2.5 w-full">
                    <GenerationDivider
                      label={`Generation +${gen} · ${tierTitle}`}
                      accentClass={gen === 1 ? 'text-sky-800' : 'text-slate-500'}
                    />
                    <div className="flex w-full sm:w-auto items-center justify-center gap-2.5 sm:gap-3.5 flex-wrap max-w-4xl">
                      {tierNodes.map((node) => {
                        const hl = getHighlight(node);
                        return (
                          <FamilyTreeNodeCard
                            key={node.personId}
                            node={node}
                            onClick={onSelectNode}
                            density={density}
                            colorByTrait={colorByTrait}
                            highlighted={hl.highlighted}
                            dimmed={hl.dimmed}
                          />
                        );
                      })}
                    </div>

                    {/* Pedigree Branch Drop */}
                    <div className="flex flex-col items-center pt-1">
                      <div className="w-0.5 h-5 sm:h-6 bg-slate-300" />
                      <div className={`w-2 h-2 rounded-full ${gen === 1 ? 'bg-sky-600' : 'bg-slate-400'}`} />
                    </div>
                  </div>
                );
              })}

              {/* TIER 0: YOU (SELF) + SPOUSE/PARTNER + SIBLINGS */}
              <div className="flex flex-col items-center space-y-3.5 w-full">
                <GenerationDivider label="Generation 0 · You & Immediate" accentClass="text-[#05224C]" />

                {/* Central Couple Anchor: You + Spouse/Partner */}
                {(() => {
                  const visibleSpouses = spouses.filter(matchesSearch);
                  const showSelf = matchesSearch(selfNode);
                  return (
                    <div className="flex w-full sm:w-auto items-stretch justify-center gap-2 sm:gap-3 flex-wrap">
                      {showSelf && (() => {
                        const hl = getHighlight(selfNode);
                        return (
                          <FamilyTreeNodeCard
                            node={selfNode}
                            onClick={onSelectNode}
                            isFocused
                            density={density}
                            colorByTrait={colorByTrait}
                            highlighted={hl.highlighted}
                            dimmed={hl.dimmed}
                          />
                        );
                      })()}

                      {showSelf && visibleSpouses.length > 0 && (
                        <div aria-hidden="true" className="flex items-center self-center">
                          <div className="h-0.5 w-2 sm:w-4 rounded-full bg-rose-300" />
                        </div>
                      )}

                      {visibleSpouses.map((node) => {
                        const hl = getHighlight(node);
                        return (
                          <FamilyTreeNodeCard
                            key={node.personId}
                            node={node}
                            onClick={onSelectNode}
                            density={density}
                            colorByTrait={colorByTrait}
                            highlighted={hl.highlighted}
                            dimmed={hl.dimmed}
                          />
                        );
                      })}
                    </div>
                  );
                })()}

                {/* Siblings & Same-Generation Peers Pod */}
                {siblings.length > 0 && (
                  <div className="flex flex-col items-center space-y-2 pt-1">
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                      {siblings.every((s) => s.relationshipType === 'sibling') ? 'Siblings' : 'Siblings & Peers'} · {siblings.length}
                    </span>
                    <div className="flex w-full sm:w-auto items-center justify-center gap-2.5 sm:gap-3 flex-wrap max-w-3xl">
                      {siblings.filter(matchesSearch).map((node) => {
                        const hl = getHighlight(node);
                        return (
                          <FamilyTreeNodeCard
                            key={node.personId}
                            node={node}
                            onClick={onSelectNode}
                            density={density}
                            colorByTrait={colorByTrait}
                            highlighted={hl.highlighted}
                            dimmed={hl.dimmed}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* DYNAMIC DESCENDANT TIERS (-1, -2, -3 ... -N) */}
              {descendantGenerations.map((gen) => {
                const tierNodes = tree.nodes
                  .filter((n) => !n.isExtended && n.generation === gen)
                  .filter(matchesSearch);
                if (tierNodes.length === 0 && searchQuery.trim()) return null;
                const tierTitle =
                  gen === -1 && tierNodes.some((n) => n.relationshipType !== 'child')
                    ? 'Children, Nieces & Nephews'
                    : getGenerationTitle(gen);
                return (
                  <div key={`gen-desc-${gen}`} className="flex flex-col items-center space-y-2.5 w-full">
                    <div className="flex flex-col items-center">
                      <div className="w-0.5 h-5 sm:h-6 bg-slate-300" />
                      <div className={`w-2 h-2 rounded-full ${gen === -1 ? 'bg-emerald-500' : 'bg-teal-500'}`} />
                    </div>

                    <GenerationDivider
                      label={`Generation ${gen} · ${tierTitle}`}
                      accentClass={gen === -1 ? 'text-emerald-800' : 'text-teal-800'}
                    />
                    <div className="flex w-full sm:w-auto items-center justify-center gap-2.5 sm:gap-3.5 flex-wrap max-w-4xl">
                      {tierNodes.map((node) => {
                        const hl = getHighlight(node);
                        return (
                          <FamilyTreeNodeCard
                            key={node.personId}
                            node={node}
                            onClick={onSelectNode}
                            density={density}
                            colorByTrait={colorByTrait}
                            highlighted={hl.highlighted}
                            dimmed={hl.dimmed}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* EXTENDED RELATIVES */}
              {extended.length > 0 && (
                <div className="flex flex-col items-center space-y-2.5 pt-3 w-full">
                  <GenerationDivider label="Extended Kinship" accentClass="text-purple-800" />
                  <div className="flex w-full sm:w-auto items-center justify-center gap-2.5 sm:gap-3.5 flex-wrap max-w-4xl">
                    {extended.filter(matchesSearch).map((node) => {
                      const hl = getHighlight(node);
                      return (
                        <FamilyTreeNodeCard
                          key={node.personId}
                          node={node}
                          onClick={onSelectNode}
                          density={density}
                          colorByTrait={colorByTrait}
                          highlighted={hl.highlighted}
                          dimmed={hl.dimmed}
                        />
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Floating compact canvas HUD on mobile with >=44px touch targets */}
          <div className="sm:hidden absolute bottom-3 right-3 z-20 flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-md backdrop-blur-sm">
            <button
              type="button"
              onClick={handleZoomOut}
              aria-label="Zoom out"
              className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-600 active:bg-slate-100"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleZoomIn}
              aria-label="Zoom in"
              className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-600 active:bg-slate-100"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleFitToScreen}
              aria-label="Fit tree to viewport"
              className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-600 active:bg-slate-100"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleCenterOnMe}
              aria-label="Center tree on you"
              className="flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-[#05224C] text-white active:bg-[#07306b]"
            >
              <Compass className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
