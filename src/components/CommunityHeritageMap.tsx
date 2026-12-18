import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Compass,
  Flag,
  Globe2,
  MapPin,
  Plus,
  ShieldCheck,
  SplitSquareHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  HERITAGE_MAP_VIEWPORTS,
  WORLD_LANDMASS_POLYGONS,
  pickDefaultMapViewport,
  projectLatLngToSvg,
  validateWardOrCommunityOriginText,
  type HeritageViewportId,
} from '../lib/coarse-geo.ts';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import {
  createCommunityHeritageLinkFs,
  deleteCommunityHeritageLinkFs,
  vouchCommunityHeritageLinkFs,
} from '../lib/firestore-repo.ts';
import type {
  CommunityHeritageLink,
  CommunityPublicHeritageLink,
  CommunityVerification,
  CommunityVerificationTier,
  HeritageLinkKind,
  HeritageLinkLevel,
} from '../types.ts';

type DisplayHeritageLink = CommunityHeritageLink | CommunityPublicHeritageLink;

interface CommunityHeritageMapProps {
  communityName: string;
  communityLocationLabel: string;
  links: DisplayHeritageLink[];
  verifications?: CommunityVerification[];
  currentUid?: string;
  communityId?: string;
  canVerify?: boolean;
  isGovSteward?: boolean;
  readOnly?: boolean;
  disputedIds?: Set<string>;
  onRefresh?: (msg?: string) => Promise<void> | void;
  onFlagHeritageLink?: (link: DisplayHeritageLink) => void;
  onOpenDisputeForRecord?: (recordId: string) => void;
  onOpenVerifyModal?: (target: {
    targetCollection: 'verifications';
    targetId: string;
    title: string;
    currentTier: CommunityVerificationTier;
    vouchCount: number;
  }) => void;
}

const LINK_KIND_META: Record<
  HeritageLinkKind,
  { label: string; stroke: string; dot: string; dotClass: string; textClass: string; desc: string }
> = {
  ancestral_origin: {
    label: 'Ancestral origin',
    stroke: 'var(--gs-ochre)',
    dot: 'var(--gs-ochre)',
    dotClass: 'bg-gs-ochre',
    textClass: 'text-gs-warning-fg',
    desc: 'Where founding families or lineages trace roots from',
  },
  sister_community: {
    label: 'Sister community',
    stroke: 'var(--gs-green)',
    dot: 'var(--gs-green)',
    dotClass: 'bg-gs-green',
    textClass: 'text-gs-green',
    desc: 'Related community with shared dialect, clan, or history',
  },
  diaspora_branch: {
    label: 'Diaspora branch',
    stroke: 'var(--gs-text)',
    dot: 'var(--gs-text)',
    dotClass: 'bg-gs-text',
    textClass: 'text-gs-text',
    desc: 'Ward or town association connecting families abroad or in cities',
  },
  historical_route: {
    label: 'Historical migration',
    stroke: 'var(--gs-muted)',
    dot: 'var(--gs-muted)',
    dotClass: 'bg-gs-muted',
    textClass: 'text-gs-muted',
    desc: 'Historic community migration path recorded at ward or town scale',
  },
};

const TIER_LABELS: Record<CommunityVerificationTier, string> = {
  'self-reported': 'Self-reported',
  'community-confirmed': 'Community verified',
  verified: 'Verified',
};

function formatTierClass(tier: CommunityVerificationTier): string {
  if (tier === 'verified') return 'text-gs-success-fg';
  if (tier === 'community-confirmed') return 'text-gs-green';
  return 'text-gs-muted';
}

function formatOriginPlaceLine(link: DisplayHeritageLink): string {
  return [
    link.originWardOrArea,
    link.originPlaceName,
    link.originDistrict,
    link.originRegion,
    link.originCountry,
  ]
    .map((p) => (p || '').trim())
    .filter(Boolean)
    .join(', ');
}

function isFullHeritageLink(link: DisplayHeritageLink): link is CommunityHeritageLink {
  return 'verificationId' in link && 'createdByUid' in link;
}

const SVG_WIDTH = 840;
const SVG_HEIGHT = 440;

export const CommunityHeritageMap: React.FC<CommunityHeritageMapProps> = ({
  communityName,
  communityLocationLabel,
  links,
  verifications = [],
  currentUid,
  communityId,
  canVerify = false,
  isGovSteward = false,
  readOnly = false,
  disputedIds,
  onRefresh,
  onFlagHeritageLink,
  onOpenDisputeForRecord,
  onOpenVerifyModal,
}) => {
  const [kindFilter, setKindFilter] = useState<'all' | HeritageLinkKind>('all');
  const [tierFilter, setTierFilter] = useState<'all' | CommunityVerificationTier>('all');
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const [viewportId, setViewportId] = useState<HeritageViewportId>(() => {
    const pts = links.flatMap((l) => [
      { lat: l.originLat, lng: l.originLng },
      { lat: l.destinationLat, lng: l.destinationLng },
    ]);
    return pickDefaultMapViewport(pts);
  });

  // Add Origin Link modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [originLevel, setOriginLevel] = useState<HeritageLinkLevel>('community');
  const [originPlaceName, setOriginPlaceName] = useState('');
  const [originWardOrArea, setOriginWardOrArea] = useState('');
  const [originDistrict, setOriginDistrict] = useState('');
  const [originRegion, setOriginRegion] = useState('');
  const [originCountry, setOriginCountry] = useState('');
  const [communityWard, setCommunityWard] = useState('');
  const [linkKind, setLinkKind] = useState<HeritageLinkKind>('ancestral_origin');
  const [eraOrPeriod, setEraOrPeriod] = useState('');
  const [storyNote, setStoryNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  useEffect(() => {
    if (links.length === 0) return;
    const pts = links.flatMap((l) => [
      { lat: l.originLat, lng: l.originLng },
      { lat: l.destinationLat, lng: l.destinationLng },
    ]);
    setViewportId((prev) => (prev === 'global' && links.length > 0 ? pickDefaultMapViewport(pts) : prev));
  }, [links.length]);

  const verificationById = useMemo(() => {
    const map = new Map<string, CommunityVerification>();
    for (const v of verifications) {
      map.set(v.id, v);
    }
    return map;
  }, [verifications]);

  const filteredLinks = useMemo(
    () =>
      links.filter((l) => {
        if (kindFilter !== 'all' && l.linkKind !== kindFilter) return false;
        if (tierFilter !== 'all' && l.tier !== tierFilter) return false;
        return true;
      }),
    [links, kindFilter, tierFilter],
  );

  const activeViewport = useMemo(
    () => HERITAGE_MAP_VIEWPORTS.find((v) => v.id === viewportId) || HERITAGE_MAP_VIEWPORTS[0],
    [viewportId],
  );

  const landmassPaths = useMemo(() => {
    return WORLD_LANDMASS_POLYGONS.map((poly) => {
      const d = poly.points
        .map(([lng, lat], idx) => {
          const { x, y } = projectLatLngToSvg(lat, lng, activeViewport, SVG_WIDTH, SVG_HEIGHT);
          return `${idx === 0 ? 'M' : 'L'} ${x} ${y}`;
        })
        .join(' ');
      return { id: poly.id, d: `${d} Z` };
    });
  }, [activeViewport]);

  const destinationPoint = useMemo(() => {
    const first = filteredLinks[0] || links[0];
    if (!first) return null;
    const coords = projectLatLngToSvg(
      first.destinationLat,
      first.destinationLng,
      activeViewport,
      SVG_WIDTH,
      SVG_HEIGHT,
    );
    return {
      ...coords,
      lat: first.destinationLat,
      lng: first.destinationLng,
    };
  }, [filteredLinks, links, activeViewport]);

  const projectedLinks = useMemo(() => {
    return filteredLinks.map((link, index) => {
      const origin = projectLatLngToSvg(
        link.originLat,
        link.originLng,
        activeViewport,
        SVG_WIDTH,
        SVG_HEIGHT,
      );
      const dest = projectLatLngToSvg(
        link.destinationLat,
        link.destinationLng,
        activeViewport,
        SVG_WIDTH,
        SVG_HEIGHT,
      );
      const dx = dest.x - origin.x;
      const dy = dest.y - origin.y;
      const dist = Math.hypot(dx, dy);
      const arcLift = Math.max(24, Math.min(95, dist * 0.25)) * (index % 2 === 0 ? 1 : -0.65);
      const cx = Math.round(((origin.x + dest.x) / 2) * 10) / 10;
      const cy = Math.round(((origin.y + dest.y) / 2 - arcLift) * 10) / 10;
      const pathD =
        dist < 6
          ? `M ${origin.x} ${origin.y} Q ${origin.x + 18} ${origin.y - 24} ${dest.x} ${dest.y}`
          : `M ${origin.x} ${origin.y} Q ${cx} ${cy} ${dest.x} ${dest.y}`;
      return { link, origin, dest, pathD };
    });
  }, [filteredLinks, activeViewport]);

  const livePrivacyCheck = useMemo(() => {
    if (!originPlaceName.trim() && !originWardOrArea.trim() && !communityWard.trim()) {
      return null;
    }
    if (!originPlaceName.trim() || !originCountry.trim()) return null;
    return validateWardOrCommunityOriginText({
      originPlaceName,
      originWardOrArea,
      originDistrict,
      originRegion,
      originCountry,
      communityWard,
    });
  }, [
    originPlaceName,
    originWardOrArea,
    originDistrict,
    originRegion,
    originCountry,
    communityWard,
  ]);

  const resetAddForm = () => {
    setOriginLevel('community');
    setOriginPlaceName('');
    setOriginWardOrArea('');
    setOriginDistrict('');
    setOriginRegion('');
    setOriginCountry('');
    setCommunityWard('');
    setLinkKind('ancestral_origin');
    setEraOrPeriod('');
    setStoryNote('');
    setFormError(null);
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUid || !communityId) return;
    setFormError(null);
    const guard = validateWardOrCommunityOriginText({
      originPlaceName,
      originWardOrArea,
      originDistrict,
      originRegion,
      originCountry,
      communityWard,
    });
    if (!guard.valid) {
      setFormError(guard.reason || 'Origin must name a community or ward only.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createCommunityHeritageLinkFs(currentUid, communityId, {
        originLevel,
        originPlaceName,
        originWardOrArea,
        originDistrict,
        originRegion,
        originCountry,
        communityWard,
        linkKind,
        eraOrPeriod,
        storyNote,
      });
      setSelectedLinkId(created.id);
      setShowAddModal(false);
      resetAddForm();
      await onRefresh?.(
        `Added ${created.originLevel === 'ward' ? 'ward-level' : 'community-level'} heritage link from ${created.originPlaceName}.`,
      );
    } catch (err) {
      setFormError(formatFirestoreUiError(err, 'Could not save this heritage link.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleVouchLink = async (link: CommunityHeritageLink) => {
    if (!currentUid || !communityId) return;
    setBusyId(`vouch_${link.id}`);
    setActionErr(null);
    try {
      await vouchCommunityHeritageLinkFs(currentUid, communityId, link.id, link.verificationId);
      const verif = verificationById.get(link.verificationId);
      const nextCount = (verif?.confirmedByUids.length ?? 0) + 1;
      await onRefresh?.(
        nextCount >= 2 && link.tier !== 'verified'
          ? `Added your vouch for ${link.originPlaceName}. It is now Community verified.`
          : `Added your vouch for ${link.originPlaceName} (${nextCount} of 2 needed).`,
      );
    } catch (err) {
      setActionErr(formatFirestoreUiError(err, 'Could not record your vouch.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteLink = async (link: CommunityHeritageLink) => {
    if (!communityId) return;
    setBusyId(`del_${link.id}`);
    setActionErr(null);
    try {
      await deleteCommunityHeritageLinkFs(communityId, link.id);
      if (selectedLinkId === link.id) setSelectedLinkId(null);
      await onRefresh?.(`Removed heritage origin link from ${link.originPlaceName}.`);
    } catch (err) {
      setActionErr(formatFirestoreUiError(err, 'Could not remove this heritage link.'));
    } finally {
      setBusyId(null);
    }
  };

  const graticuleLat = [-30, 0, 30, 60];
  const graticuleLng = [-90, -45, 0, 45, 90];

  return (
    <div className="space-y-4">
      <section className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-5 space-y-4">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <h2 className="text-[16px] sm:text-[18px] font-bold text-gs-text flex items-center gap-2">
              <Globe2 className="w-5 h-5 text-gs-green shrink-0" />
              <span>Heritage map</span>
            </h2>
            <p className="text-[13px] text-gs-muted leading-relaxed">
              Shows origin and diaspora connections at{' '}
              <span className="font-semibold text-gs-text">community or ward level only</span> — never individual homes, street addresses, or personal locations.
            </p>
          </div>
          {!readOnly && currentUid && communityId && (
            <button
              type="button"
              onClick={() => {
                resetAddForm();
                setShowAddModal(true);
              }}
              className="min-h-11 px-4 py-2 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add origin link</span>
            </button>
          )}
        </div>

        {/* Privacy Guardrail Notice */}
        <div className="rounded-xl border border-gs-border bg-gs-bg p-3 text-[12px] text-gs-muted flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-gs-green shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Locations are rounded to regional community or ward areas (~11 km grid). Street addresses, house numbers, and personal coordinates are blocked.
          </span>
        </div>

        {actionErr && (
          <div
            role="alert"
            className="rounded-xl border border-gs-error-fg/20 bg-gs-error-bg p-3 text-[12px] text-gs-error-fg flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{actionErr}</span>
          </div>
        )}

        {/* Viewport Controls */}
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Map region view">
          {HERITAGE_MAP_VIEWPORTS.map((vp) => {
            const active = vp.id === viewportId;
            return (
              <button
                key={vp.id}
                type="button"
                onClick={() => setViewportId(vp.id)}
                className={`min-h-11 px-3 py-1.5 rounded-xl border text-[12px] font-semibold transition ${
                  active
                    ? 'bg-gs-green text-gs-surface border-gs-green'
                    : 'bg-gs-surface text-gs-text border-gs-border hover:bg-gs-bg'
                }`}
              >
                {vp.label}
              </button>
            );
          })}
        </div>

        {/* Interactive SVG Heritage Cartography */}
        <div className="rounded-2xl border border-gs-border bg-gs-green-tint overflow-hidden">
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            role="img"
            aria-label={`Community and ward-level heritage map for ${communityName}`}
            className="w-full h-auto block select-none"
          >
            <rect x={0} y={0} width={SVG_WIDTH} height={SVG_HEIGHT} fill="var(--gs-green-tint)" />

            {/* Subtle Graticule */}
            {graticuleLat.map((lat) => {
              const p1 = projectLatLngToSvg(lat, activeViewport.minLng, activeViewport, SVG_WIDTH, SVG_HEIGHT);
              const p2 = projectLatLngToSvg(lat, activeViewport.maxLng, activeViewport, SVG_WIDTH, SVG_HEIGHT);
              return (
                <line
                  key={`lat_${lat}`}
                  x1={0}
                  y1={p1.y}
                  x2={SVG_WIDTH}
                  y2={p2.y}
                  stroke="var(--gs-border)"
                  strokeWidth={0.8}
                  strokeDasharray="3 4"
                />
              );
            })}
            {graticuleLng.map((lng) => {
              const p1 = projectLatLngToSvg(activeViewport.maxLat, lng, activeViewport, SVG_WIDTH, SVG_HEIGHT);
              const p2 = projectLatLngToSvg(activeViewport.minLat, lng, activeViewport, SVG_WIDTH, SVG_HEIGHT);
              return (
                <line
                  key={`lng_${lng}`}
                  x1={p1.x}
                  y1={0}
                  x2={p2.x}
                  y2={SVG_HEIGHT}
                  stroke="var(--gs-border)"
                  strokeWidth={0.8}
                  strokeDasharray="3 4"
                />
              );
            })}

            {/* Simplified Continental & Island Landmasses */}
            {landmassPaths.map((poly) => (
              <path
                key={poly.id}
                d={poly.d}
                fill="var(--gs-bg)"
                stroke="var(--gs-muted)"
                strokeOpacity={0.45}
                strokeWidth={1.1}
                strokeLinejoin="round"
              />
            ))}

            {/* Heritage Origin Arcs */}
            {projectedLinks.map(({ link, pathD }) => {
              const meta = LINK_KIND_META[link.linkKind];
              const isSelected = selectedLinkId === link.id;
              return (
                <path
                  key={`arc_${link.id}`}
                  d={pathD}
                  fill="none"
                  stroke={meta.stroke}
                  strokeWidth={isSelected ? 3.2 : 2}
                  strokeOpacity={selectedLinkId && !isSelected ? 0.35 : 0.85}
                  strokeDasharray={link.tier === 'self-reported' ? '6 4' : undefined}
                />
              );
            })}

            {/* Origin Nodes */}
            {projectedLinks.map(({ link, origin }) => {
              const meta = LINK_KIND_META[link.linkKind];
              const isSelected = selectedLinkId === link.id;
              const inFrame =
                origin.x >= -12 &&
                origin.x <= SVG_WIDTH + 12 &&
                origin.y >= -12 &&
                origin.y <= SVG_HEIGHT + 12;
              if (!inFrame) return null;

              return (
                <g
                  key={`node_${link.id}`}
                  role="button"
                  tabIndex={0}
                  aria-label={`${link.originPlaceName}, ${link.originCountry} (${meta.label})`}
                  onClick={() => setSelectedLinkId((prev) => (prev === link.id ? null : link.id))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedLinkId((prev) => (prev === link.id ? null : link.id));
                    }
                  }}
                  className="cursor-pointer"
                >
                  <circle
                    cx={origin.x}
                    cy={origin.y}
                    r={isSelected ? 12 : 9}
                    fill={meta.dot}
                    fillOpacity={0.18}
                  />
                  <circle
                    cx={origin.x}
                    cy={origin.y}
                    r={isSelected ? 6.5 : 5}
                    fill={meta.dot}
                    stroke="var(--gs-surface)"
                    strokeWidth={1.8}
                  />
                  <text
                    x={origin.x}
                    y={origin.y - 10}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={isSelected ? 700 : 600}
                    fill="var(--gs-text)"
                    stroke="var(--gs-surface)"
                    strokeWidth={3}
                    paintOrder="stroke"
                  >
                    {link.originWardOrArea
                      ? `${link.originWardOrArea} · ${link.originPlaceName}`
                      : link.originPlaceName}
                  </text>
                </g>
              );
            })}

            {/* Destination Community Node */}
            {destinationPoint && (
              <g>
                <circle
                  cx={destinationPoint.x}
                  cy={destinationPoint.y}
                  r={14}
                  fill="var(--gs-green)"
                  fillOpacity={0.18}
                />
                <circle
                  cx={destinationPoint.x}
                  cy={destinationPoint.y}
                  r={7.5}
                  fill="var(--gs-green)"
                  stroke="var(--gs-surface)"
                  strokeWidth={2}
                />
                <text
                  x={destinationPoint.x}
                  y={destinationPoint.y + 20}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={700}
                  fill="var(--gs-green)"
                  stroke="var(--gs-surface)"
                  strokeWidth={3.5}
                  paintOrder="stroke"
                >
                  {communityName}
                </text>
              </g>
            )}
          </svg>
          <div className="px-3.5 py-2.5 bg-gs-surface border-t border-gs-border flex flex-wrap items-center justify-between gap-2 text-[11px] text-gs-muted">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1.5 font-semibold text-gs-green">
                <span className="w-2.5 h-2.5 rounded-full bg-gs-green inline-block" />
                <span>{communityName} ({communityLocationLabel || 'Home area'})</span>
              </span>
              {(Object.keys(LINK_KIND_META) as HeritageLinkKind[]).map((k) => (
                <span key={k} className="inline-flex items-center gap-1.5">
                  <span className={`w-2.5 h-2.5 rounded-full inline-block ${LINK_KIND_META[k].dotClass}`} />
                  <span>{LINK_KIND_META[k].label}</span>
                </span>
              ))}
            </div>
            <span>Solid line: verified · Dashed: self-reported</span>
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[12px] font-semibold text-gs-muted mb-1">
              Connection type
            </label>
            <select
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as 'all' | HeritageLinkKind)}
              className="w-full min-h-11 px-3 py-2 text-[13px] border border-gs-border rounded-xl bg-gs-field text-gs-text"
            >
              <option value="all">All connection types ({links.length})</option>
              {(Object.keys(LINK_KIND_META) as HeritageLinkKind[]).map((k) => (
                <option key={k} value={k}>
                  {LINK_KIND_META[k].label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-gs-muted mb-1">
              Verification level
            </label>
            <select
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value as 'all' | CommunityVerificationTier)}
              className="w-full min-h-11 px-3 py-2 text-[13px] border border-gs-border rounded-xl bg-gs-field text-gs-text"
            >
              <option value="all">All verification levels</option>
              <option value="verified">Verified</option>
              <option value="community-confirmed">Community verified</option>
              <option value="self-reported">Self-reported</option>
            </select>
          </div>
        </div>

        {/* Origin Link List */}
        {filteredLinks.length === 0 ? (
          <div className="rounded-xl border border-gs-border bg-gs-bg p-6 text-center space-y-2">
            <Compass className="w-7 h-7 text-gs-muted mx-auto" />
            <p className="text-[14px] font-semibold text-gs-text">
              {links.length === 0
                ? 'No origin links added yet'
                : 'No origin links match these filters'}
            </p>
            <p className="text-[13px] text-gs-muted max-w-md mx-auto">
              {readOnly
                ? 'This community has not published ward or community-level origin links here.'
                : 'Members can map ancestral origins, sister communities, diaspora branches, or migration routes at community or ward level.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredLinks.map((link) => {
              const meta = LINK_KIND_META[link.linkKind];
              const isSelected = selectedLinkId === link.id;
              const full = isFullHeritageLink(link) ? link : null;
              const verif = full ? verificationById.get(full.verificationId) : undefined;
              const isOwn = Boolean(
                full && currentUid && (full.createdByUid === currentUid || verif?.createdByUid === currentUid),
              );
              const vouchCount = verif?.confirmedByUids.length ?? 0;
              const alreadyVouched = Boolean(currentUid && verif?.confirmedByUids.includes(currentUid));
              const canVouch = Boolean(
                !readOnly &&
                  currentUid &&
                  communityId &&
                  full &&
                  verif &&
                  !isOwn &&
                  !alreadyVouched &&
                  link.tier !== 'verified',
              );
              const canVerifyNow = Boolean(
                !readOnly &&
                  canVerify &&
                  full &&
                  verif &&
                  !isOwn &&
                  link.tier !== 'verified' &&
                  onOpenVerifyModal,
              );
              const canDelete = Boolean(
                !readOnly &&
                  full &&
                  communityId &&
                  (isGovSteward || (isOwn && link.tier === 'self-reported')),
              );

              return (
                <article
                  key={link.id}
                  onClick={() => setSelectedLinkId(link.id)}
                  className={`rounded-2xl border p-4 transition cursor-pointer space-y-2.5 ${
                    isSelected
                      ? 'border-gs-green bg-gs-green-tint/40'
                      : 'border-gs-border bg-gs-surface hover:bg-gs-bg/60'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[12px]">
                        <span className={`w-2.5 h-2.5 rounded-full inline-block shrink-0 ${meta.dotClass}`} />
                        <span className={`font-semibold ${meta.textClass}`}>{meta.label}</span>
                        <span className="text-gs-muted">·</span>
                        <span className="text-gs-muted">
                          {link.originLevel === 'ward' ? 'Ward level' : 'Community level'}
                        </span>
                        <span className="text-gs-muted">·</span>
                        <span className={`font-semibold ${formatTierClass(link.tier)}`}>
                          {TIER_LABELS[link.tier]}
                        </span>
                      </div>

                      <h3 className="text-[15px] font-bold text-gs-text">
                        {link.originWardOrArea
                          ? `${link.originWardOrArea}, ${link.originPlaceName}`
                          : link.originPlaceName}{' '}
                        <span className="font-normal text-gs-muted">({link.originCountry})</span>
                      </h3>

                      <p className="text-[12px] text-gs-muted flex items-start gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-gs-muted shrink-0 mt-0.5" />
                        <span>
                          Origin area: {formatOriginPlaceLine(link)}
                          {link.communityWard ? ` → Linked ward in ${communityName}: ${link.communityWard}` : ''}
                        </span>
                      </p>
                    </div>

                    {link.eraOrPeriod && (
                      <span className="text-[12px] font-medium text-gs-muted bg-gs-bg border border-gs-border rounded-lg px-2.5 py-1 shrink-0 self-start">
                        {link.eraOrPeriod}
                      </span>
                    )}
                  </div>

                  {link.storyNote && (
                    <p className="text-[13px] text-gs-text leading-relaxed">{link.storyNote}</p>
                  )}

                  {verif && (
                    <div className="text-[12px] text-gs-muted space-y-1">
                      <p>
                        {link.tier === 'verified'
                          ? `Verified${verif.verifiedByRole === 'field_agent' ? ' by approved field agent' : ' by community leader'}${
                              verif.evidenceNote ? `: ${verif.evidenceNote}` : ''
                            }`
                          : link.tier === 'community-confirmed'
                            ? `Community verified by ${vouchCount} ${vouchCount === 1 ? 'member' : 'members'}`
                            : `${vouchCount} of 2 member vouches needed to mark Community verified`}
                      </p>
                      {isOwn && link.tier !== 'verified' && !readOnly && (
                        <p className="text-gs-muted">
                          Added by you — another member needs to vouch for it.
                        </p>
                      )}
                      {!isOwn && alreadyVouched && link.tier !== 'verified' && !readOnly && (
                        <p className="text-gs-green font-medium">You vouched for this origin link.</p>
                      )}
                    </div>
                  )}

                  {!readOnly && disputedIds?.has(link.id) && (
                    <div
                      className="rounded-xl border border-gs-warning-fg/20 bg-gs-warning-bg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-gs-warning-fg"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="font-semibold inline-flex items-center gap-1.5">
                        <SplitSquareHorizontal className="w-3.5 h-3.5 shrink-0" />
                        <span>Contested — alternative accounts recorded side by side</span>
                      </span>
                      {onOpenDisputeForRecord && (
                        <button
                          type="button"
                          onClick={() => onOpenDisputeForRecord(link.id)}
                          className="text-[12px] font-semibold text-gs-green underline"
                        >
                          View discussion
                        </button>
                      )}
                    </div>
                  )}

                  {(canVouch || canVerifyNow || canDelete || (!readOnly && full && onFlagHeritageLink)) && (
                    <div
                      className="flex flex-wrap gap-2 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {canVouch && full && (
                        <button
                          type="button"
                          disabled={busyId === `vouch_${link.id}`}
                          onClick={() => void handleVouchLink(full)}
                          className="min-h-11 px-4 py-2 rounded-xl border border-gs-border bg-gs-surface hover:bg-gs-bg text-[12px] font-semibold text-gs-green disabled:opacity-50"
                        >
                          {busyId === `vouch_${link.id}` ? 'Saving…' : 'Vouch for link'}
                        </button>
                      )}
                      {canVerifyNow && full && verif && onOpenVerifyModal && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenVerifyModal({
                              targetCollection: 'verifications',
                              targetId: verif.id,
                              title: `Heritage origin: ${link.originPlaceName}`,
                              currentTier: link.tier,
                              vouchCount: verif.confirmedByUids.length,
                            })
                          }
                          className="min-h-11 px-4 py-2 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-[12px] font-semibold"
                        >
                          Verify with note
                        </button>
                      )}
                      {!readOnly && full && onFlagHeritageLink && (
                        <button
                          type="button"
                          onClick={() => onFlagHeritageLink(link)}
                          className="min-h-11 px-3.5 py-2 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-bg text-[12px] font-semibold text-gs-text inline-flex items-center gap-1.5"
                        >
                          <Flag className="w-3.5 h-3.5 text-gs-muted" aria-hidden="true" />
                          <span>Flag correction</span>
                        </button>
                      )}
                      {canDelete && full && (
                        <button
                          type="button"
                          disabled={busyId === `del_${link.id}`}
                          onClick={() => void handleDeleteLink(full)}
                          className="min-h-11 px-3.5 py-2 rounded-full border border-gs-error-fg/20 bg-gs-surface hover:bg-gs-error-bg text-[12px] font-semibold text-gs-error-fg inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{busyId === `del_${link.id}` ? 'Removing…' : 'Remove'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal: Add Community or Ward Heritage Origin Link */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-gs-text/45 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="max-w-lg w-full bg-gs-surface rounded-t-2xl sm:rounded-2xl border border-gs-border overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="px-5 py-4 border-b border-gs-border flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h3 className="font-bold text-[16px] text-gs-text">Add origin link</h3>
                <p className="text-[12px] text-gs-muted mt-0.5">
                  Community or ward level only — never individual houses or streets
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowAddModal(false)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full text-gs-muted hover:text-gs-text hover:bg-gs-field"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateLink} className="p-5 space-y-4 overflow-y-auto">
              {formError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl border border-gs-error-fg/20 bg-gs-error-bg text-[12px] text-gs-error-fg flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              {livePrivacyCheck && !livePrivacyCheck.valid && (
                <div
                  role="alert"
                  className="p-3 rounded-xl border border-gs-warning-fg/25 bg-gs-warning-bg text-[12px] text-gs-warning-fg flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{livePrivacyCheck.reason}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                    Origin level
                  </label>
                  <select
                    value={originLevel}
                    onChange={(e) => setOriginLevel(e.target.value as HeritageLinkLevel)}
                    className="w-full min-h-11 px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-field text-gs-text"
                  >
                    <option value="community">Community / Village / Town</option>
                    <option value="ward">Ward / Quarters / Area</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                    Connection type
                  </label>
                  <select
                    value={linkKind}
                    onChange={(e) => setLinkKind(e.target.value as HeritageLinkKind)}
                    className="w-full min-h-11 px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-field text-gs-text"
                  >
                    {(Object.keys(LINK_KIND_META) as HeritageLinkKind[]).map((k) => (
                      <option key={k} value={k}>
                        {LINK_KIND_META[k].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                    Origin community or town
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={originPlaceName}
                    onChange={(e) => setOriginPlaceName(e.target.value)}
                    placeholder="e.g. Asaba or Kumasi"
                    className="w-full min-h-11 px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-field text-gs-text"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                    Origin country
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={originCountry}
                    onChange={(e) => setOriginCountry(e.target.value)}
                    placeholder="e.g. Nigeria"
                    className="w-full min-h-11 px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-field text-gs-text"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                    Origin ward or quarters (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={originWardOrArea}
                    onChange={(e) => setOriginWardOrArea(e.target.value)}
                    placeholder="e.g. Umuagu Ward"
                    className="w-full min-h-11 px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-field text-gs-text"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                    Origin district (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={originDistrict}
                    onChange={(e) => setOriginDistrict(e.target.value)}
                    placeholder="e.g. Oshimili South"
                    className="w-full min-h-11 px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-field text-gs-text"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                    Origin region or state (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={originRegion}
                    onChange={(e) => setOriginRegion(e.target.value)}
                    placeholder="e.g. Delta State"
                    className="w-full min-h-11 px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-field text-gs-text"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                    Linked ward here (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={communityWard}
                    onChange={(e) => setCommunityWard(e.target.value)}
                    placeholder={`Ward or quarter in ${communityName}`}
                    className="w-full min-h-11 px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-field text-gs-text"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                  Time period (optional)
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={eraOrPeriod}
                  onChange={(e) => setEraOrPeriod(e.target.value)}
                  placeholder="e.g. 1890s migration or 1970s diaspora chapter"
                  className="w-full min-h-11 px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-field text-gs-text"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                  Heritage context (optional)
                </label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={storyNote}
                  onChange={(e) => setStoryNote(e.target.value)}
                  placeholder="Share community or ward history without naming private street addresses or living individuals."
                  className="w-full px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-field text-gs-text"
                />
              </div>

              <p className="rounded-xl border border-gs-border bg-gs-bg p-3 text-[12px] text-gs-muted">
                New origin links start as <span className="font-semibold text-gs-text">Self-reported</span>. Other members can vouch to mark them <span className="font-semibold text-gs-text">Community verified</span>, and leaders or field agents can verify them with a note.
              </p>

              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowAddModal(false)}
                  className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field text-[14px] font-semibold text-gs-text transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || Boolean(livePrivacyCheck && !livePrivacyCheck.valid)}
                  className="w-full sm:flex-1 min-h-11 px-4 py-2 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-[14px] font-semibold disabled:opacity-50 transition"
                >
                  {submitting ? 'Saving…' : 'Save origin link'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
