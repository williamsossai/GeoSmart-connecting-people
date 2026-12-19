import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Minus, Maximize2, Minimize2 } from 'lucide-react';
import { FamilyTreeNodeCard } from './FamilyTreeNodeCard.tsx';
import { getDisplayRelationshipLabel, getGenerationTitle } from '../lib/family-relationships.ts';
import { getNodeTraitHighlightState } from '../lib/family-tree-traits.ts';
import { FamilyLineageHierarchy, FamilyTreeListView } from './FamilyLineageHierarchy.tsx';
import type { FamilyTreeGraph, FamilyTreeNode, TraitCategory } from '../types.ts';

export interface ChartViewportSnapshot {
  zoom: number;
  scrollLeft: number;
  scrollTop: number;
  filterKey: string;
  isFullScreen: boolean;
}

interface FamilyTreeCanvasProps {
  tree: FamilyTreeGraph;
  sourceTree?: FamilyTreeGraph;
  activeFilterKey?: string;
  activeFilterLabel?: string | null;
  onSelectNode: (node: FamilyTreeNode) => void;
  layoutStyle: 'canvas' | 'hierarchy' | 'list';
  isFullScreen?: boolean;
  onFullScreenChange?: (fullScreen: boolean) => void;
  fullScreenHeaderControl?: React.ReactNode;
  savedViewportRef?: React.MutableRefObject<ChartViewportSnapshot | null>;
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

const clampZoom = (val: number, minZoom = 0.45) =>
  Math.min(2.0, Math.max(minZoom, Math.round(val * 100) / 100));

export const FamilyTreeCanvas: React.FC<FamilyTreeCanvasProps> = ({
  tree,
  sourceTree,
  activeFilterKey = 'own',
  activeFilterLabel = null,
  onSelectNode,
  layoutStyle,
  isFullScreen: controlledFullScreen,
  onFullScreenChange,
  fullScreenHeaderControl,
  savedViewportRef,
  density = 'compact',
  colorByTrait = false,
  activeTraitCategory = null,
  spotlightPersonIds = null,
  externalSearchQuery = '',
  fitTrigger = 0,
}) => {
  const [internalFullScreen, setInternalFullScreen] = useState(false);
  const isFullScreen =
    layoutStyle === 'canvas' &&
    (controlledFullScreen !== undefined ? controlledFullScreen : internalFullScreen);

  const initialSavedViewport =
    layoutStyle === 'canvas' &&
    savedViewportRef?.current &&
    savedViewportRef.current.isFullScreen === isFullScreen &&
    savedViewportRef.current.filterKey === activeFilterKey
      ? savedViewportRef.current
      : null;

  const [zoom, setZoom] = useState(() => initialSavedViewport?.zoom ?? 1);
  const restoredSigRef = useRef<string | null>(
    initialSavedViewport ? `${activeFilterKey}|${isFullScreen}|${fitTrigger}` : null,
  );
  const canvasRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pinchStateRef = useRef<{ startDistance: number; startZoom: number } | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const lastTouchDoubleTapAtRef = useRef<number>(0);

  const setFullScreen = useCallback(
    (next: boolean) => {
      if (savedViewportRef) {
        savedViewportRef.current = null;
      }
      restoredSigRef.current = null;
      if (controlledFullScreen === undefined) {
        setInternalFullScreen(next);
      }
      onFullScreenChange?.(next);
    },
    [controlledFullScreen, onFullScreenChange, savedViewportRef],
  );

  const minZoom = isFullScreen ? 0.3 : 0.45;

  const getHighlight = (node: FamilyTreeNode) =>
    colorByTrait
      ? getNodeTraitHighlightState(node, {
          activeCategory: activeTraitCategory,
          spotlightPersonIds,
        })
      : { highlighted: false, dimmed: false };

  const handleZoomIn = () => setZoom((z) => clampZoom(z + 0.15, minZoom));
  const handleZoomOut = () => setZoom((z) => clampZoom(z - 0.15, minZoom));

  const getFitZoom = useCallback((): number => {
    if (!canvasRef.current || !contentRef.current) return 1;
    const containerWidth = canvasRef.current.clientWidth;
    const containerHeight = canvasRef.current.clientHeight;
    const contentWidth = contentRef.current.scrollWidth;
    const contentHeight = contentRef.current.scrollHeight;

    if (containerWidth > 0 && contentWidth > 0) {
      const availableW = Math.max(120, containerWidth - 28);
      const fitW = availableW / contentWidth;
      let fitRatio = fitW;
      if (isFullScreen && containerHeight > 0 && contentHeight > 0) {
        const availableH = Math.max(160, containerHeight - 36);
        const fitH = availableH / contentHeight;
        fitRatio = Math.min(fitW, fitH);
      }
      return Math.min(1.0, Math.max(minZoom, Math.round(fitRatio * 100) / 100));
    }
    return 1;
  }, [isFullScreen, minZoom]);

  const handleFitToScreen = useCallback(() => {
    if (!canvasRef.current || !contentRef.current) return;
    if (savedViewportRef) {
      savedViewportRef.current = null;
    }
    restoredSigRef.current = null;
    setZoom(getFitZoom());
  }, [getFitZoom, savedViewportRef]);

  const handleSelectNode = useCallback(
    (node: FamilyTreeNode) => {
      if (savedViewportRef && layoutStyle === 'canvas') {
        savedViewportRef.current = {
          zoom,
          scrollLeft: canvasRef.current?.scrollLeft ?? 0,
          scrollTop: canvasRef.current?.scrollTop ?? 0,
          filterKey: activeFilterKey,
          isFullScreen,
        };
      }
      onSelectNode(node);
    },
    [savedViewportRef, layoutStyle, zoom, activeFilterKey, isFullScreen, onSelectNode],
  );

  const handleDoubleTapZoom = useCallback(() => {
    const fitZoom = getFitZoom();
    setZoom((current) => {
      if (current < 0.95) {
        return 1;
      }
      if (current <= 1.15) {
        return fitZoom < 0.92 ? fitZoom : 1.35;
      }
      return fitZoom < 0.95 ? fitZoom : 1;
    });
  }, [getFitZoom]);

  useEffect(() => {
    if (layoutStyle !== 'canvas') return;
    const sig = `${activeFilterKey}|${isFullScreen}|${fitTrigger}`;
    const snap = savedViewportRef?.current;
    if (
      snap &&
      restoredSigRef.current === sig &&
      snap.isFullScreen === isFullScreen &&
      snap.filterKey === activeFilterKey
    ) {
      setZoom(snap.zoom);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          if (canvasRef.current) {
            canvasRef.current.scrollLeft = snap.scrollLeft;
            canvasRef.current.scrollTop = snap.scrollTop;
          }
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        if (raf2) cancelAnimationFrame(raf2);
      };
    }

    restoredSigRef.current = null;
    if (savedViewportRef) {
      savedViewportRef.current = null;
    }
    const timer = setTimeout(() => {
      handleFitToScreen();
    }, 150);
    return () => clearTimeout(timer);
  }, [tree, fitTrigger, layoutStyle, isFullScreen, activeFilterKey, handleFitToScreen, savedViewportRef]);

  useEffect(() => {
    if (!isFullScreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFullScreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullScreen, setFullScreen]);

  const isInteractiveTarget = (target: EventTarget | null) =>
    Boolean((target as HTMLElement | null)?.closest('button, a, input, select'));

  // Two-finger pinch-to-zoom + single-finger double-tap zoom touch handlers
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      touchStartPosRef.current = null;
      lastTapRef.current = null;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const distance = Math.hypot(dx, dy);
      if (distance > 0) {
        pinchStateRef.current = { startDistance: distance, startZoom: zoom };
      }
    } else if (e.touches.length === 1) {
      touchStartPosRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        moved: false,
      };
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
          minZoom,
        );
        setZoom(nextZoom);
      }
    } else if (e.touches.length === 1 && touchStartPosRef.current && !touchStartPosRef.current.moved) {
      const dx = e.touches[0].clientX - touchStartPosRef.current.x;
      const dy = e.touches[0].clientY - touchStartPosRef.current.y;
      if (Math.hypot(dx, dy) > 12) {
        touchStartPosRef.current.moved = true;
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchStateRef.current = null;
    }

    if (e.touches.length === 0 && e.changedTouches.length === 1) {
      const start = touchStartPosRef.current;
      touchStartPosRef.current = null;
      if (!start || start.moved || isInteractiveTarget(e.target)) {
        lastTapRef.current = null;
        return;
      }

      const touch = e.changedTouches[0];
      const now = Date.now();
      const prev = lastTapRef.current;
      if (
        prev &&
        now - prev.time < 320 &&
        Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) < 40
      ) {
        lastTapRef.current = null;
        lastTouchDoubleTapAtRef.current = now;
        handleDoubleTapZoom();
      } else {
        lastTapRef.current = { time: now, x: touch.clientX, y: touch.clientY };
      }
    }
  };

  const handleTouchCancel = () => {
    pinchStateRef.current = null;
    touchStartPosRef.current = null;
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() - lastTouchDoubleTapAtRef.current < 500) return;
    if (isInteractiveTarget(e.target)) return;
    handleDoubleTapZoom();
  };

  // Group nodes into dynamic generational bands
  const selfNode = tree.self;
  const includeSelf = tree.nodes.some((n) => n.isSelf || n.personId === selfNode.personId);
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
        activeFilterKey={activeFilterKey}
        activeFilterLabel={activeFilterLabel}
        onSelectNode={onSelectNode}
        searchQuery={externalSearchQuery}
      />
    );
  }

  if (layoutStyle === 'list') {
    return (
      <FamilyTreeListView
        tree={tree}
        sourceTree={sourceTree}
        activeFilterKey={activeFilterKey}
        onSelectNode={onSelectNode}
        searchQuery={externalSearchQuery}
      />
    );
  }

  const visibleAncestorTiers = ancestorGenerations
    .map((gen) => ({
      gen,
      nodes: tree.nodes
        .filter((n) => !n.isExtended && n.generation === gen)
        .filter(matchesSearch),
    }))
    .filter((tier) => tier.nodes.length > 0);

  const visibleSpouses = spouses.filter(matchesSearch);
  const visibleSiblings = siblings.filter(matchesSearch);
  const showSelf = includeSelf && matchesSearch(selfNode);
  const hasTierZero = showSelf || visibleSpouses.length > 0 || visibleSiblings.length > 0;

  const visibleDescendantTiers = descendantGenerations
    .map((gen) => ({
      gen,
      nodes: tree.nodes
        .filter((n) => !n.isExtended && n.generation === gen)
        .filter(matchesSearch),
    }))
    .filter((tier) => tier.nodes.length > 0);

  const visibleExtended = extended.filter(matchesSearch);
  const hasAnyVisibleNode =
    visibleAncestorTiers.length > 0 ||
    hasTierZero ||
    visibleDescendantTiers.length > 0 ||
    visibleExtended.length > 0;

  const emptyMessage = searchLower
    ? 'No family members match your search.'
    : activeFilterKey === 'group:in_memory'
      ? 'No family members are recorded as In memory yet.'
      : 'No family members in this grouping yet.';

  const chartSurface = (
    <div
      className={`relative bg-gs-surface overflow-hidden ${
        isFullScreen
          ? 'flex-1 flex flex-col min-h-0'
          : 'rounded-2xl border border-gs-border'
      }`}
    >
      {/* Top-right 44x44 chart controls */}
      {hasAnyVisibleNode && (
        <div className="absolute right-2 top-2 z-20 flex flex-col gap-2">
          {!isFullScreen && (
            <button
              type="button"
              onClick={() => setFullScreen(true)}
              aria-label="View chart in full screen"
              title="Full screen"
              className="flex h-11 w-11 items-center justify-center rounded-full border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Zoom in"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Zoom out"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
          >
            <Minus className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      )}

      <div
        ref={canvasRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onDoubleClick={handleDoubleClick}
        className={`relative overflow-auto ${
          isFullScreen
            ? hasAnyVisibleNode
              ? 'flex-1 p-4 pr-16 pb-10 sm:p-8'
              : 'flex-1 p-6 flex items-center justify-center'
            : hasAnyVisibleNode
              ? 'p-3 pr-14 pb-6 sm:p-8 min-h-[350px] max-h-[68dvh]'
              : 'p-6 min-h-[220px] flex items-center justify-center'
        } bg-gs-surface touch-pan-x touch-pan-y`}
      >
        {!hasAnyVisibleNode ? (
          <p className="text-center text-[13px] text-gs-muted max-w-xs">{emptyMessage}</p>
        ) : (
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
              {visibleAncestorTiers.map(({ gen, nodes: tierNodes }, idx) => {
                const tierTitle =
                  gen === 1 && tierNodes.some((n) => n.relationshipType !== 'parent')
                    ? 'Parents, Aunts & Uncles'
                    : getGenerationTitle(gen);
                const hasMoreBelow =
                  idx < visibleAncestorTiers.length - 1 ||
                  hasTierZero ||
                  visibleDescendantTiers.length > 0;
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
                            onClick={handleSelectNode}
                            density={density}
                            colorByTrait={colorByTrait}
                            highlighted={hl.highlighted}
                            dimmed={hl.dimmed}
                          />
                        );
                      })}
                    </div>

                    {hasMoreBelow && (
                      <div className="flex flex-col items-center pt-0.5" aria-hidden="true">
                        <div className="w-0.5 h-5 bg-gs-border" />
                        <div className="w-2 h-2 rounded-full bg-gs-muted" />
                      </div>
                    )}
                  </div>
                );
              })}

              {/* TIER 0: YOU + SPOUSE/PARTNER + SIBLINGS / PEERS */}
              {hasTierZero && (
                <div className="flex flex-col items-center space-y-3 w-full">
                  <GenerationDivider label={showSelf ? 'You & Immediate' : 'Your Generation'} />

                  {(showSelf || visibleSpouses.length > 0) && (
                    <div className="flex w-full sm:w-auto items-stretch justify-center gap-2 sm:gap-3 flex-wrap">
                      {showSelf && (() => {
                        const hl = getHighlight(selfNode);
                        return (
                          <FamilyTreeNodeCard
                            node={selfNode}
                            onClick={handleSelectNode}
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
                            onClick={handleSelectNode}
                            density={density}
                            colorByTrait={colorByTrait}
                            highlighted={hl.highlighted}
                            dimmed={hl.dimmed}
                          />
                        );
                      })}
                    </div>
                  )}

                  {visibleSiblings.length > 0 && (
                    <div className="flex flex-col items-center space-y-2 pt-1 w-full">
                      <span className="text-[10px] font-bold text-gs-muted uppercase tracking-wider">
                        {visibleSiblings.every((s) => s.relationshipType === 'sibling')
                          ? 'Siblings'
                          : showSelf
                            ? 'Siblings & Peers'
                            : 'Same Generation'}
                      </span>
                      <div className="flex w-full sm:w-auto items-center justify-center gap-2.5 sm:gap-3 flex-wrap max-w-3xl">
                        {visibleSiblings.map((node) => {
                          const hl = getHighlight(node);
                          return (
                            <FamilyTreeNodeCard
                              key={node.personId}
                              node={node}
                              onClick={handleSelectNode}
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
              )}

              {/* DYNAMIC DESCENDANT TIERS (-1, -2, -3 ... -N) */}
              {visibleDescendantTiers.map(({ gen, nodes: tierNodes }, idx) => {
                const tierTitle =
                  gen === -1 && tierNodes.some((n) => n.relationshipType !== 'child')
                    ? 'Children, Nieces & Nephews'
                    : getGenerationTitle(gen);
                const hasTierAbove =
                  idx > 0 || hasTierZero || visibleAncestorTiers.length > 0;
                return (
                  <div key={`gen-desc-${gen}`} className="flex flex-col items-center space-y-2.5 w-full">
                    {hasTierAbove && (
                      <div className="flex flex-col items-center" aria-hidden="true">
                        <div className="w-0.5 h-5 bg-gs-border" />
                        <div className="w-2 h-2 rounded-full bg-gs-green" />
                      </div>
                    )}

                    <GenerationDivider label={tierTitle} />
                    <div className="flex w-full sm:w-auto items-center justify-center gap-2.5 sm:gap-3.5 flex-wrap max-w-4xl">
                      {tierNodes.map((node) => {
                        const hl = getHighlight(node);
                        return (
                          <FamilyTreeNodeCard
                            key={node.personId}
                            node={node}
                            onClick={handleSelectNode}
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
              {visibleExtended.length > 0 && (
                <div className="flex flex-col items-center space-y-2.5 pt-2 w-full">
                  <GenerationDivider label="Extended Family" />
                  <div className="flex w-full sm:w-auto items-center justify-center gap-2.5 sm:gap-3.5 flex-wrap max-w-4xl">
                    {visibleExtended.map((node) => {
                      const hl = getHighlight(node);
                      return (
                        <FamilyTreeNodeCard
                          key={node.personId}
                          node={node}
                          onClick={handleSelectNode}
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
          )}
      </div>
    </div>
  );

  if (isFullScreen && typeof document !== 'undefined') {
    return createPortal(
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Full screen family tree chart"
        className="fixed inset-0 z-50 flex flex-col bg-gs-bg"
      >
        <div className="flex items-center justify-between gap-2 border-b border-gs-border bg-gs-surface px-3 py-2 shrink-0">
          <div className="min-w-0 flex-1">
            {fullScreenHeaderControl || (
              <span className="text-[14px] font-bold text-gs-text truncate">
                {activeFilterLabel || 'Family tree'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {hasAnyVisibleNode && (
              <button
                type="button"
                onClick={handleFitToScreen}
                className="inline-flex min-h-11 items-center justify-center rounded-full border border-gs-border bg-gs-surface px-3.5 text-[13px] font-semibold text-gs-text hover:bg-gs-field transition focus-visible:outline-2 focus-visible:outline-gs-green"
              >
                Fit
              </button>
            )}
            <button
              type="button"
              onClick={() => setFullScreen(false)}
              aria-label="Exit full screen"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-gs-green px-3.5 text-[13px] font-bold text-white hover:opacity-95 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              <Minimize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Exit</span>
            </button>
          </div>
        </div>

        {chartSurface}

        <div className="border-t border-gs-border bg-gs-surface px-3.5 py-2 text-[12px] text-gs-muted shrink-0">
          Pinch, double-tap, or use + / − to zoom. Tap any person to open their profile.
        </div>
      </div>,
      document.body,
    );
  }

  return (
    <div className="space-y-3">
      {chartSurface}

      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] text-gs-muted">
          Pinch to zoom. Tap a person to open their profile.
        </p>
        {hasAnyVisibleNode && (
          <button
            type="button"
            onClick={() => setFullScreen(true)}
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold text-gs-green hover:bg-gs-green-tint transition focus-visible:outline-2 focus-visible:outline-gs-green"
          >
            <Maximize2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Full screen</span>
          </button>
        )}
      </div>
    </div>
  );
};
