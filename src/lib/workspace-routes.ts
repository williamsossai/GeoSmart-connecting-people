export type WorkspaceSection =
  | 'overview'
  | 'profile'
  | 'family'
  | 'community'
  | 'discover'
  | 'place'
  | 'connections'
  | 'settings'
  | 'messages'
  | 'notifications';

export type PrimaryTabSection = 'overview' | 'family' | 'community' | 'discover';

export type FamilySubView =
  | 'overview'
  | 'tree'
  | 'wall'
  | 'traits'
  | 'groups'
  | 'invitations'
  | 'stories'
  | 'events';

export interface WorkspaceRoute {
  section: WorkspaceSection;
  familyView: FamilySubView;
}

export const primaryTabSections: Array<{
  id: PrimaryTabSection;
  label: string;
}> = [
  { id: 'overview', label: 'Home' },
  { id: 'family', label: 'Family' },
  { id: 'community', label: 'Community' },
  { id: 'discover', label: 'Discover' },
];

export const isPrimaryTabSection = (section: WorkspaceSection): section is PrimaryTabSection =>
  section === 'overview' || section === 'family' || section === 'community' || section === 'discover';

export const getWorkspacePath = (section: WorkspaceSection, familyView: FamilySubView = 'overview') => {
  if (section === 'overview') return '/';
  if (section === 'family' && familyView === 'tree') return '/family/tree';
  if (section === 'family' && familyView === 'wall') return '/family/wall';
  if (section === 'family' && familyView === 'traits') return '/family/traits';
  if (section === 'family' && familyView === 'groups') return '/family/groups';
  if (section === 'family' && familyView === 'invitations') return '/family/invitations';
  if (section === 'family' && familyView === 'stories') return '/family/stories';
  if (section === 'family' && familyView === 'events') return '/family/events';
  return `/${section}`;
};

export const getWorkspaceRoute = (pathname: string): WorkspaceRoute => {
  const parts = pathname.split('/').filter(Boolean);
  const section = parts[0] as WorkspaceSection | undefined;

  if (
    section === 'profile' ||
    section === 'family' ||
    section === 'community' ||
    section === 'discover' ||
    section === 'place' ||
    section === 'connections' ||
    section === 'settings' ||
    section === 'messages' ||
    section === 'notifications'
  ) {
    return {
      section,
      familyView:
        section === 'family' && parts[1] === 'tree'
          ? 'tree'
          : section === 'family' && parts[1] === 'wall'
            ? 'wall'
            : section === 'family' && parts[1] === 'traits'
              ? 'traits'
              : section === 'family' && parts[1] === 'groups'
                ? 'groups'
                : section === 'family' && parts[1] === 'invitations'
                  ? 'invitations'
                  : section === 'family' && parts[1] === 'stories'
                    ? 'stories'
                    : section === 'family' && parts[1] === 'events'
                      ? 'events'
                      : 'overview',
    };
  }

  return { section: 'overview', familyView: 'overview' };
};
