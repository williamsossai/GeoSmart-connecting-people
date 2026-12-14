# GeoSmart Brief

## Purpose
GeoSmart starts with something people want for themselves, a private
family tree and heritage record. Later releases let consenting families
link to a community and contribute anonymized, aggregated statistics for
planning. Release 1 is only the personal and family stage.

## Release 1 scope
- Sign-in and a private personal profile
- Home place (one primary) and residence place
- Family tree builder with stories, photos and voice notes
- Invitations to relatives with per-branch permissions
- Privacy dashboard, data export and full deletion

## Out of scope for Release 1
Community directories, statistics, GIS or maps of potential, projects,
funding, payments, DNA or genetic data, public profiles, advertising.

## Data model
- Person: id, owner account (if any), display name, status (living or
  deceased), origin notes, skills, visibility
- Relationship: person A, person B, type (parent, child, spouse,
  sibling, other), confidence (confirmed, unconfirmed)
- Branch: a set of people owned and permissioned by one account
- Place link: person id, kind (home or residence), country, region,
  district, village or town, name as the family calls it
- Story: text, voice note or photo, attached to a person, visibility
- Consent record: who consented to what, when, revocable
- Invitation: from account, to contact, branch, permission level, status

## Non-negotiable privacy rules
1. Everything is private by default. Nothing is visible to anyone but
   its owner unless the owner explicitly shares it.
2. Living relatives who have not joined appear only as minimal
   placeholders (first name or initials, relationship). Richer details
   require that person's consent.
3. Deceased ancestors may carry richer records.
4. Each branch has one owner. Others see it only through explicit
   permissions: view, add, or edit.
5. A person can export all their data and delete their account and
   data completely.
6. No data is sold, shared with third parties, or used for advertising.
7. One primary home place per person. Residence is separate and is only
   ever used at country or city level.
8. No DNA or genetic data.
9. Log all sharing and permission changes in an audit trail visible to
   the owner.

## Working rules for the agent
- Follow this brief. If a request conflicts with the privacy rules, say
  so and propose an alternative.
- Use synthetic sample data only.
- Build one slice at a time. Do not add features not requested.
- Explain any change that touches data storage, permissions or security
  rules.
- The interface must work on low-end phones and slow connections, with
  simple language and large touch targets.

## Release 2 scope: Community
- Communities (village, clan, association) that families can link to
- Steward tools to approve members and records and to resolve disputes
- Verification tiers: self-reported, community-confirmed, verified
- Community activation threshold
- Community directory and member register (opt-in)
- Heritage map at community level
- Community profile page and notice board
- Dispute and correction tools

## Out of scope for Release 2
Statistics or dashboards for planners, GIS or potential mapping, project
pipeline, funding, payments, institutional accounts, DNA or genetic data.

## Added data model
- Community: id, name, country, region, district, description, status
  (forming or active), activation threshold (configurable), rules text
- Membership: person, community, member type (resident or extended),
  status (pending, confirmed, left), vouchers, consent record
- Steward: person, community, role, appointed by, date. A community has
  several stewards, and sensitive actions need two to agree.
- Verification: record, tier (self-reported, community-confirmed,
  verified), who confirmed, evidence note, date
- Directory entry: person or organisation, listing fields, listed (yes or
  no, opt-in), verification tier
- Notice: community, author, text, status, moderation state
- Dispute: target record, reason, status, steward decision, outcome,
  audit trail. Alternative accounts may be recorded side by side.

## Added privacy rules
10. Linking a family to a community is voluntary and revocable. Personal
    and family records remain owned by the person.
11. Community data is visible only to confirmed members of that
    community, never to other communities or the public, unless the
    community's stewards and the person both choose otherwise.
12. Directory listing is opt-in, field by field. Nothing is listed by
    default.
13. Residents and extended members are always labelled and counted
    separately, and never merged into one population figure.
14. Before a community reaches its activation threshold, the directory,
    notice board and any member counts stay locked. Members keep their
    personal and family tools.
15. Any count shown to members is hidden when it is below the minimum
    group size. The activation threshold must never be lower than that
    minimum.
16. Leaving a community removes the person from its register, directory
    and counts, without deleting their personal or family records.
17. Stewards act under published rules, and every steward action is
    logged and visible to the other stewards.
18. Disputed lineage, clan or land claims are shown as contested, with
    alternative accounts allowed, never silently overwritten.