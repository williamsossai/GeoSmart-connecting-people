import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, MapPin, Search, Users } from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import {
  getUserFamilyFs,
  getUserPlacesFs,
  listPublicPlacesFs,
  searchCommunityDiscoveriesFs,
} from '../lib/firestore-repo.ts';
import { searchCommunities } from '../lib/community-search.ts';
import type {
  CommunityDiscovery,
  FamilyMemberWithPerson,
  PlaceTarget,
  PlaceWithConnection,
  PublicPlaceRecord,
} from '../types.ts';

interface ShellSearchPanelProps {
  query: string;
  onClear: () => void;
  onSearchEverywhere: (query: string) => void;
  onOpenFamily: () => void;
  onOpenCommunity: () => void;
  onSelectCommunity?: (communityId: string) => void;
  onOpenPlace: () => void;
  onOpenPlaceTarget?: (target: PlaceTarget) => void;
}

export const ShellSearchPanel: React.FC<ShellSearchPanelProps> = ({
  query,
  onClear,
  onSearchEverywhere,
  onOpenFamily,
  onOpenCommunity,
  onSelectCommunity,
  onOpenPlace,
  onOpenPlaceTarget,
}) => {
  const { currentUser } = useAuth();
  const [loaded, setLoaded] = useState(false);
  const [family, setFamily] = useState<FamilyMemberWithPerson[]>([]);
  const [places, setPlaces] = useState<PlaceWithConnection[]>([]);
  const [publicPlaces, setPublicPlaces] = useState<PublicPlaceRecord[]>([]);
  const [communities, setCommunities] = useState<CommunityDiscovery[]>([]);

  const trimmed = query.trim();

  useEffect(() => {
    if (!trimmed || !currentUser?.uid || loaded) return;
    let cancelled = false;
    Promise.all([
      getUserFamilyFs(currentUser.uid).catch(() => [] as FamilyMemberWithPerson[]),
      getUserPlacesFs(currentUser.uid).catch(() => [] as PlaceWithConnection[]),
      listPublicPlacesFs().catch(() => [] as PublicPlaceRecord[]),
      searchCommunityDiscoveriesFs().catch(() => [] as CommunityDiscovery[]),
    ]).then(([fam, pl, pubPl, comm]) => {
      if (cancelled) return;
      setFamily(fam);
      setPlaces(pl);
      setPublicPlaces(pubPl);
      setCommunities(comm);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [trimmed, currentUser?.uid, loaded]);

  const matchedFamily = useMemo(() => {
    if (!trimmed) return [];
    const q = trimmed.toLowerCase();
    return family
      .filter((m) =>
        `${m.firstName} ${m.lastName} ${m.otherNames || ''} ${m.relationshipType || ''}`
          .toLowerCase()
          .includes(q),
      )
      .slice(0, 5);
  }, [family, trimmed]);

  const matchedPlaces = useMemo(() => {
    if (!trimmed) return [];
    const q = trimmed.toLowerCase();
    const results: Array<{ key: string; name: string; subtitle: string; target: PlaceTarget }> = [];
    const seen = new Set<string>();
    for (const p of publicPlaces) {
      if (
        [p.name, p.district, p.region, p.country, ...p.alternateNames]
          .filter(Boolean)
          .some((part) => part.toLowerCase().includes(q))
      ) {
        const k = `${p.name.toLowerCase()}::${p.country.toLowerCase()}`;
        if (!seen.has(k)) {
          seen.add(k);
          results.push({
            key: `pub-${p.id}`,
            name: p.name,
            subtitle: [p.region, p.country].filter(Boolean).join(', '),
            target: {
              placeId: p.id,
              name: p.name,
              district: p.district || undefined,
              region: p.region || undefined,
              country: p.country || undefined,
              communityId: p.communityId || undefined,
            },
          });
        }
      }
    }
    for (const p of places) {
      if (
        [p.name, p.townCity, p.villageLocality, p.districtLga, p.stateRegion, p.country]
          .filter(Boolean)
          .some((part) => String(part).toLowerCase().includes(q))
      ) {
        const mainName = p.villageLocality || p.townCity || p.name;
        const k = `${mainName.toLowerCase()}::${(p.country || '').toLowerCase()}`;
        if (!seen.has(k)) {
          seen.add(k);
          results.push({
            key: `pl-${p.connectionId}`,
            name: mainName,
            subtitle: [p.stateRegion, p.country].filter(Boolean).join(', '),
            target: {
              name: mainName,
              district: p.districtLga || undefined,
              region: p.stateRegion || undefined,
              country: p.country || undefined,
            },
          });
        }
      }
    }
    return results.slice(0, 5);
  }, [places, publicPlaces, trimmed]);

  const matchedCommunities = useMemo(
    () => (trimmed ? searchCommunities(communities, trimmed, 'all').slice(0, 5) : []),
    [communities, trimmed],
  );

  if (!trimmed) return null;

  const totalMatches = matchedFamily.length + matchedPlaces.length + matchedCommunities.length;

  return (
    <div className="mx-auto w-full max-w-6xl px-3 pt-3 sm:px-6">
      <section
        aria-label="Search results"
        className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-semibold text-gs-muted">
            Results for &ldquo;{trimmed}&rdquo;
          </p>
          <button
            type="button"
            onClick={onClear}
            className="text-[13px] font-bold text-gs-green hover:underline"
          >
            Clear
          </button>
        </div>

        {!loaded ? (
          <p className="text-[14px] text-gs-muted">Searching…</p>
        ) : totalMatches === 0 ? (
          <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[14px] text-gs-muted">
              No matching family, places, or communities found here.
            </p>
            <button
              type="button"
              onClick={() => onSearchEverywhere(trimmed)}
              className="inline-flex min-h-11 items-center gap-1.5 text-[14px] font-bold text-gs-green hover:underline"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>Search everywhere</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-gs-border">
            {matchedFamily.map((m) => (
              <button
                key={`fam-${m.relationshipId}`}
                type="button"
                onClick={onOpenFamily}
                className="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left hover:bg-gs-bg rounded-lg px-2"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Users className="h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
                  <span className="truncate text-[14px] font-semibold text-gs-text">
                    {m.firstName} {m.lastName}
                  </span>
                  <span className="text-[12px] text-gs-muted capitalize">
                    {m.relationshipType}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-gs-muted" aria-hidden="true" />
              </button>
            ))}

            {matchedPlaces.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() =>
                  onOpenPlaceTarget ? onOpenPlaceTarget(p.target) : onOpenPlace()
                }
                className="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left hover:bg-gs-bg rounded-lg px-2"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <MapPin className="h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
                  <span className="truncate text-[14px] font-semibold text-gs-text">{p.name}</span>
                  {p.subtitle && (
                    <span className="truncate text-[12px] text-gs-muted">{p.subtitle}</span>
                  )}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-gs-muted" aria-hidden="true" />
              </button>
            ))}

            {matchedCommunities.map((hit) => (
              <button
                key={`cm-${hit.community.communityId}`}
                type="button"
                onClick={() =>
                  onSelectCommunity
                    ? onSelectCommunity(hit.community.communityId)
                    : onOpenCommunity()
                }
                className="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left hover:bg-gs-bg rounded-lg px-2"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Users className="h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
                  <span className="truncate text-[14px] font-semibold text-gs-text">
                    {hit.community.name}
                  </span>
                  <span className="truncate text-[12px] text-gs-muted">
                    {hit.community.country}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-gs-muted" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
