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