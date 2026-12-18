import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Plus, Minus } from 'lucide-react';
import { FamilyTreeNodeCard } from './FamilyTreeNodeCard.tsx';
import { getDisplayRelationshipLabel, getGenerationTitle } from '../lib/family-relationships.ts';
import { getNodeTraitHighlightState } from '../lib/family-tree-traits.ts';
import { FamilyLineageHierarchy, FamilyTreeListView } from './FamilyLineageHierarchy.tsx';
import type { FamilyTreeGraph, FamilyTreeNode, TraitCategory } from '../types.ts';

interface FamilyTreeCanvasProps {
  tree: FamilyTreeGraph;
  onSelectNode: (node: FamilyTreeNode) => void;
  layoutStyle: 'canvas' | 'hierarchy' | 'list';
  density?: 'compact' | 'comfortable';
  onDensityChange?: (density: 'compact' | 'comfortable') => void;
  colorByTrait?: boolean;
  onColorByTraitChange?: (enabled: boolean) => void;
  activeTraitCategory?: TraitCategory | 'none' | null;
  spotlightPersonIds?: Set<number> | null;
  externalSearchQuery?: string;
  fitTrigger?: number;
}

const GenerationDivider: React.FC<{ label: string }> = ({ label }) => (
  <div className="flex w-full max-w-md items-center gap-3 px-2">
    <div className="h-px flex-1 bg-gs-border" />
    <span className="shrink-0 text-[10px] font-bold uppercase tracking-[0.12em] text-gs-muted">
      {label}
    </span>
    <div className="h-px flex-1 bg-gs-border" />
  </div>
);

const clampZoom = (val: number) => Math.min(1.8, Math.max(0.45, Math.round(val * 100) / 100));

export const FamilyTreeCanvas: React.FC<FamilyTreeCanvasProps> = ({
  tree,
  onSelectNode,
  layoutStyle,
  density = 'compact',
  colorByTrait = false,
  activeTraitCategory = null,
  spotlightPersonIds = null,
  externalSearchQuery = '',
  fitTrigger = 0,
}) => {
  const [zoom, setZoom] = useState(1);
  const canvasRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pinchStateRef = useRef<{ startDistance: number; startZoom: number } | null>(null);

  const getHighlight = (node: FamilyTreeNode) =>
    colorByTrait
      ? getNodeTraitHighlightState(node, {
          activeCategory: activeTraitCategory,
          spotlightPersonIds,
        })
      : { highlighted: false, dimmed: false };

  const handleZoomIn = () => setZoom((z) => clampZoom(z + 0.15));
  const handleZoomOut = () => setZoom((z) => clampZoom(z - 0.15));

  const handleFitToScreen = useCallback(() => {
    if (!canvasRef.current || !contentRef.current) return;
    const containerWidth = canvasRef.current.clientWidth;
    const contentWidth = contentRef.current.scrollWidth;

    if (containerWidth > 0 && contentWidth > 0) {
      const available = containerWidth - 24;
      const fitRatio = available / contentWidth;
      setZoom(Math.min(1.0, Math.max(0.45, Math.round(fitRatio * 100) / 100)));
    }
  }, []);

  useEffect(() => {
    if (layoutStyle !== 'canvas') return;
    const timer = setTimeout(() => {
      handleFitToScreen();
    }, 150);
    return () => clearTimeout(timer);
  }, [tree, fitTrigger, layoutStyle, handleFitToScreen]);

  // Two-finger pinch-to-zoom touch handlers
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const distance = Math.hypot(dx, dy);
      if (distance > 0) {
        pinchStateRef.current = { startDistance: distance, startZoom: zoom };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStateRef.current) {
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const distance = Math.hypot(dx, dy);
      if (distance > 0 && pinchStateRef.current.startDistance > 0) {
        const nextZoom = clampZoom(
          pinchStateRef.current.startZoom * (distance / pinchStateRef.current.startDistance),
        );
        setZoom(nextZoom);
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchStateRef.current = null;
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

  const searchLower = externalSearchQuery.trim().toLowerCase();
  const matchesSearch = (node: FamilyTreeNode) => {
    if (!searchLower) return true;
    const name = `${node.firstName} ${node.lastName} ${node.otherNames || ''} ${node.anchorName || ''} ${node.coAnchorName || ''}`.toLowerCase();
    const rel = getDisplayRelationshipLabel(node).toLowerCase();
    const origin = (node.placeOfOrigin || '').toLowerCase();
    return name.includes(searchLower) || rel.includes(searchLower) || origin.includes(searchLower);
  };

  if (layoutStyle === 'hierarchy') {
    return (
      <FamilyLineageHierarchy
        tree={tree}
        onSelectNode={onSelectNode}
        searchQuery={externalSearchQuery}
      />
    );
  }

  if (layoutStyle === 'list') {
    return (
      <FamilyTreeListView
        tree={tree}
        onSelectNode={onSelectNode}
        searchQuery={externalSearchQuery}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="relative bg-gs-surface rounded-2xl border border-gs-border overflow-hidden">
        {/* Top-right 44x44 circular zoom buttons */}
        <button
          type="button"
          onClick={handleZoomIn}
          aria-label="Zoom in"
          className="absolute right-2 top-2 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          aria-label="Zoom out"
          className="absolute right-2 top-[60px] z-20 flex h-11 w-11 items-center justify-center rounded-full border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          <Minus className="h-5 w-5" aria-hidden="true" />
        </button>

        <div
          ref={canvasRef}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          className="relative overflow-auto p-3 pr-14 pb-6 sm:p-8 min-h-[350px] max-h-[68dvh] bg-gs-surface touch-pan-x touch-pan-y"
        >
          <div
            ref={contentRef}
            style={{
              transform: `scale(${zoom})`,
              transformOrigin: 'top center',
              transition: 'transform 0.16s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
            className="flex flex-col items-center space-y-5 sm:space-y-7 py-2 mx-auto w-full sm:w-fit min-w-0 max-w-full"
          >
            {/* DYNAMIC ANCESTOR TIERS (+N ... +2, +1) */}
            {ancestorGenerations.map((gen) => {
              const tierNodes = tree.nodes
                .filter((n) => !n.isExtended && n.generation === gen)
                .filter(matchesSearch);
              if (tierNodes.length === 0 && searchLower) return null;
              const tierTitle =
                gen === 1 && tierNodes.some((n) => n.relationshipType !== 'parent')
                  ? 'Parents, Aunts & Uncles'
                  : getGenerationTitle(gen);
              return (
                <div key={`gen-anc-${gen}`} className="flex flex-col items-center space-y-2.5 w-full">
                  <GenerationDivider label={tierTitle} />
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

                  {/* Connector stem */}
                  <div className="flex flex-col items-center pt-0.5" aria-hidden="true">
                    <div className="w-0.5 h-5 bg-gs-border" />
                    <div className="w-2 h-2 rounded-full bg-gs-muted" />
                  </div>
                </div>
              );
            })}

            {/* TIER 0: YOU + SPOUSE/PARTNER + SIBLINGS */}
            <div className="flex flex-col items-center space-y-3 w-full">
              <GenerationDivider label="You & Immediate" />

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
                        <div className="h-0.5 w-3 rounded-full bg-gs-green/50" />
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

              {siblings.length > 0 && (
                <div className="flex flex-col items-center space-y-2 pt-1 w-full">
                  <span className="text-[10px] font-bold text-gs-muted uppercase tracking-wider">
                    {siblings.every((s) => s.relationshipType === 'sibling') ? 'Siblings' : 'Siblings & Peers'}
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
              if (tierNodes.length === 0 && searchLower) return null;
              const tierTitle =
                gen === -1 && tierNodes.some((n) => n.relationshipType !== 'child')
                  ? 'Children, Nieces & Nephews'
                  : getGenerationTitle(gen);
              return (
                <div key={`gen-desc-${gen}`} className="flex flex-col items-center space-y-2.5 w-full">
                  <div className="flex flex-col items-center" aria-hidden="true">
                    <div className="w-0.5 h-5 bg-gs-border" />
                    <div className="w-2 h-2 rounded-full bg-gs-green" />
                  </div>

                  <GenerationDivider label={tierTitle} />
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
              <div className="flex flex-col items-center space-y-2.5 pt-2 w-full">
                <GenerationDivider label="Extended Family" />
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
      </div>

      <p className="text-[13px] text-gs-muted">
        Pinch to zoom. Tap a person to open their profile.
      </p>
    </div>
  );
};
