# GeoSmart UI/UX Design Principles

> For AI assistants: read this file before you generate, change or refactor any interface in this project. Follow it on every task.

Permanent Interface Design and Experience Guidelines. Version 2, updated 19 December 2026.

**Project:** GeoSmart 2.0

**Document type:** Foundational UI/UX Design Constitution

**Status:** Mandatory design guidance for all interface development

**Companion documents:** "GeoSmart UI/UX Screen Recipes" says what each screen contains. "GeoSmart Build Prompts for Google AI Studio" gives the build steps. This document sets the principles that both follow. Where the Screen Recipes carry newer detail, update this document to match.

## 1. Design vision

GeoSmart should deliver a simple, intuitive, welcoming and engaging digital experience that connects people to their identity, families, communities and places.

The interface should combine:

- The simplicity and familiarity of WhatsApp.
- The personal identity and networking experience of LinkedIn.
- The accessibility and discoverability of modern social platforms.
- The structured information and place and community intelligence unique to GeoSmart.

GeoSmart must establish its own identity. It should take inspiration from these platforms without copying their branding, layouts or proprietary design elements.

**Core design philosophy: Make complex things feel simple.**

A user should not need technical knowledge, extensive instructions or training to understand and navigate GeoSmart.

## 2. Six non-negotiable design principles

### 2.1 Simplicity first

- Every screen has a clear purpose and **one main action**.
- Avoid overcrowding screens with information and actions.
- Use plain, understandable language.
- Avoid unnecessary menus, buttons, labels and navigation layers. No menu has more than five items.
- A section appears only when it has content. An empty section becomes a single invitation to contribute or explore.
- Prioritise the most frequently used actions.
- Hide advanced functionality until it becomes relevant.
- Avoid presenting technical or administrative concepts to ordinary users.

A user should be able to understand what to do next without having to think too hard.

### 2.2 Familiar user experience

Take inspiration from WhatsApp and LinkedIn.

From WhatsApp:

- Simple and predictable navigation.
- Familiar icons and interaction patterns.
- Chat-style lists for conversations and for the user's communities.
- Minimal visual distractions.
- Easy access to important actions.
- Excellent mobile usability.

From LinkedIn:

- Personal profile pages made of simple sections.
- People discovery and connections.
- Activity feeds.
- Groups and communities.
- Content publishing and sharing.
- Professional and personal identity.

Do not reproduce either platform. Adapt their usability principles to GeoSmart's unique purpose.

### 2.3 Mobile-first design

GeoSmart is designed primarily for smartphone users.

Requirements:

- Responsive layouts.
- Bottom navigation for the primary mobile destinations.
- Touch-friendly buttons and controls, at least 44 px.
- Readable typography and proper spacing.
- Simple forms.
- **Nothing runs off the screen.** Chip rows, filters and card rows fit within the screen width. Where there is not enough room, they wrap onto a second line or become a single filter button.
- Consistent behaviour across mobile, tablet and desktop.

Desktop provides an expanded experience without a different navigation philosophy.

### 2.4 Progressive disclosure

Do not expose every feature at once. Organise functionality into three levels.

**Level 1: Everyday experience**

- Home, Family, Community, Discover (the four main tabs).
- Profile, Connections and Settings, through the avatar menu.
- Messages and notifications, through the header icons.
- Read-only, plain-language views of leadership, needs and opportunities, inside Discover and Place pages.

**Level 2: Contextual functionality**

- Edit a profile section, add family members, manage connections.
- Join communities, share updates, send messages.
- Express interest in opportunities.
- Choose who can see each part of a profile.

**Level 3: Advanced functionality**

- Community management: members and requests, community information, updates, resources, leadership and decisions, insights.
- Platform administration, verification and approvals.
- Community insights and advanced reporting.

Show Level 3 only to users whose role needs it, and only when they are doing the related work.

### 2.5 Consistency

Every screen follows the same design language. Keep consistent:

- Colours, typography and spacing.
- Button styles, iconography and cards.
- Navigation and the look of the search bar.
- Form controls and modal windows.
- Loading, empty, error and success states.

Do not introduce new visual styles arbitrarily.

### 2.6 Privacy and trust by design

- **People decide who sees what.** Each profile section has an audience: Everyone, Family and connections, Family, or Only me. New sections start as Family only.
- **Only people who chose to be visible** appear in discovery and suggestions. Suggestions use shared places, communities and mutual connections. Phone contacts are never uploaded.
- **Statistics are anonymous.** Totals about a community are shown only when the group is large enough that no one can be picked out.
- **Approval before publication.** Nothing public about land, resources or leaders appears until the place's approver approves it.
- **Trust labels** show how well a fact is known: Official record, Open data, Estimated, or Community verified. Only people can award Community verified. Communities are run by vetted stewards, and a community page shows Verified by GeoSmart once one is in place.
- **Private labels stay private.** The label a person gives a connection is visible only to them.
- **Honest limits.** Sections a viewer may not see are not shown at all, not even as locked rows.
- **Never expose** Firebase errors, database details or internal messages to ordinary users.

## 3. Core application navigation

GeoSmart uses one simple, predictable structure.

**Bottom bar (phones), always visible on main screens:** Home, Family, Community, Discover. On tablet and desktop the same four destinations appear as a left sidebar.

**Header:**

- Left: the user's avatar. Tapping it opens the profile menu. On deeper screens a Back button replaces it.
- Centre: a search bar on Home, Family and Community, with a placeholder that says what it searches. On Discover the search bar sits in the page body.
- Right: a Messages icon and a Notifications icon, each with a count badge.

**Profile menu (a panel from the left):** View profile, Connections (with a count of waiting requests), Settings (which includes Help), Communities I manage (community stewards only), Admin tools (platform administrators only).

### Home

A personal starting point, not a dashboard: a greeting, one next-step suggestion, a link to the user's place, a compose bar, the activity feed, and one suggestion row.

### Family

The personal hook of GeoSmart. Four views: Members, Tree (with Chart, Lineage and List views), Updates, and Traits (what the family has in common, from traits people chose to share).

### Community

The communities the user has joined, as a chat-style list with a combined activity feed. A community page has Updates, People, Resources and About, with stewards seeing a Manage community button. A community belongs to a place, so the Place page only links to it and never repeats its content.

### Discover

A browsable feed of discoveries, with four chips that fit on the screen: For you, Places, People, Opportunities. Communities are found through Place pages and search.

### Places

Every place has a page: facts with trust labels, people from there, what is there, what the community needs, opportunities, leadership and decisions, and one card linking to its community.

### Profile and connections

Every person has a profile made of collapsible sections, each with its own audience. There are three kinds of link between people: Family (through the family tree), Connection (by request and acceptance) and Community member (by joining). Relatives are never listed in Connections.

### Messaging

Private conversations and group chats, reached from the header icon. They work like a familiar chat app. Posts to an audience are called Updates and are separate from Messages.

## 4. Visual design language

Establish a clean, contemporary and trustworthy visual identity.

### General appearance

- Clean and uncluttered.
- Modern but not unnecessarily decorative.
- Welcoming and human-centred.
- Professional without feeling corporate or intimidating.
- Consistent use of whitespace and a clear visual hierarchy.
- Subtle borders and shadows. Rounded cards (16 px) and controls.
- No gradients.

### Colours

Use these values on every screen and no others, defined once as design tokens.

| Role | Colour | Used for |
| --- | --- | --- |
| Primary green | `#1F6B4F` | Active tab, main buttons, avatar, links |
| Green tint | `#E6F0EB` | Place links, tags, avatar backgrounds |
| Text on green | `#D5E8DF`, `#E6F0EB` | Labels and body text on green cards |
| Page background | `#FAF8F3` | Behind every screen |
| Surface | `#FFFFFF` | Cards, bottom bar |
| Border | `#E4DFD3` | Card outlines, dividers |
| Field background | `#EFEBE2` | Search bars, segmented controls |
| Text | `#1B1F1D` | Headings and body text |
| Muted text | `#5E655F` | Captions, timestamps, inactive tabs |
| Accent ochre | `#B45309` | Badges and counts only |
| Success | `#1B6B3A` on `#E3F2E8` | Saved, joined, added |
| Warning | `#7A3B06` on `#FBEBD9` | Items waiting for review or approval |
| Error | `#B3261E` on `#FBE9E7` | Failed actions, fields to correct |

One green action per screen. Ochre is for counts and attention, never decoration. Success, warning and error always carry an icon and words. Contrast pairs are designed for at least 4.5:1 and must be checked with a tool before launch.

### Typography

- Use a highly readable modern font. The system font is the default.
- Maintain a clear hierarchy between headings, subtitles and body text.
- Avoid unnecessarily large headings.
- Ensure adequate contrast and text that scales.
- Keep paragraphs short and readable.

### Icons

- Use one consistent icon library.
- Prefer familiar, universally recognisable icons.
- Provide a text label or an accessible name wherever an icon's meaning may not be obvious.

## 5. User experience requirements

Every interaction is predictable and straightforward.

### Plain language

Use everyday words: Leadership and decisions (not governance), What the community needs (not development needs), Opportunities (not prosperity), Community insights (not analytics).

### Forms

- Ask only for information that is necessary.
- Break lengthy forms into sections, and edit one section at a time.
- Use sensible defaults.
- Provide clear validation messages and preserve entered information when validation fails.

### Feedback

Every important action gives feedback in clear language, for example "Saved", "Connection request sent", "Family member added", "Community joined", or a plain explanation when something fails.

### Empty states

An empty screen is one sentence and one button that guides the user to a useful action: add a family member, find a community, add a place of origin.

### Loading states

Show a placeholder layout, disable buttons while an action is running, and never allow the same action to be submitted twice.

### Error handling

Errors are understandable and actionable. Never expose Firebase errors, database details or internal technical messages.

## 6. Role-based experience

**Ordinary users:** personal identity, family, connections, community participation, discovery and opportunities.

**Community stewards:** a Manage community button inside their community and a Communities I manage entry in the profile menu. Tools cover members and requests, community information, updates, resources, and leadership and decisions. Community insights appear only when the community is large enough to keep people anonymous. Only a platform administrator can create or activate a community or grant the steward role, so nobody can make themselves a community's owner. A community needs at least two stewards before it can approve opportunities, publish leaders, remove members or hand over stewardship.

**Platform administrators:** an Admin tools entry in the profile menu, for user management, community oversight, platform configuration, verification and system monitoring.

Administrative functionality never clutters the everyday experience of ordinary users. Hiding a button is not access control. Always enforce permissions through the backend security rules.

## 7. Design for real people

GeoSmart is for people of different ages, backgrounds, digital literacy and places. Therefore:

- Avoid complicated terminology and do not assume advanced digital skills.
- Make navigation self-explanatory and important actions easy to find.
- Support accessible font sizes and provide clear instructions.
- Design for varying internet speeds and device capabilities: show text first, load images afterwards.

The experience should work for someone on a basic smartphone as well as someone on a modern desktop.

## 8. Functional and technical protection

Visual improvements must never compromise existing application functionality. This is a critical requirement.

Before changing an existing screen or component:

1. Examine the current implementation.
2. Understand the existing user journey.
3. Identify connected components and dependencies.
4. Understand existing data structures and backend interactions.
5. Preserve working functionality.
6. Implement the redesign.
7. Test the affected functionality.

Do not unnecessarily modify Firebase authentication, Firestore collections, document structures, security rules, existing API integrations, database relationships, user permissions or business logic.

Do not replace working functionality with static demonstrations or mock data. All interfaces stay connected to real application logic and data sources.

When a backend change is genuinely necessary, including any new collection, explain why, propose it, and obtain approval before making it. Rules about who can see what, who can read a conversation, and who can manage a community are enforced in the backend rules, not only in the screens.

## 9. Responsive design standards

Every new or redesigned screen is tested at widths of 360, 390 and 430 px, a tablet (768 px) and a desktop (1280 px). Ensure:

- No unintended horizontal scrolling.
- No overlapping elements, inaccessible buttons or clipped content.
- Properly responsive cards and layouts.
- Consistent navigation.
- Readable content at every size.

Mobile is the primary design reference.

## 10. Continuous design improvement

This document guides all future interface development. Whenever a feature is introduced or a screen is modified:

1. Consult this document and the Screen Recipes first.
2. Assess whether the design follows the principles.
3. Check whether the feature can be made simpler.
4. Reuse existing design components.
5. Maintain consistency with the rest of the application.
6. Consider the ordinary user's experience before administrative convenience.
7. Check accessibility, responsiveness and privacy.
8. Verify that existing functionality remains intact.

Do not introduce new navigation destinations, design patterns or visual conventions without considering their effect on the whole experience. If an existing screen conflicts with these principles, identify the problem and recommend an improvement. Do not redesign unrelated parts of the application.

## 11. Design quality checklist

Before a screen is complete, ask:

- Is its purpose immediately clear, with one main action?
- Can a first-time user understand it?
- Is it uncluttered?
- Is the navigation familiar and predictable?
- Does it follow the GeoSmart design language and colours?
- Does it fit the screen at every width, with nothing running off it?
- Is the information easy to read?
- Are loading, empty, success and error states handled?
- Does it respect user permissions, with the rules enforced in the backend?
- Does it respect people's chosen audiences, and show nothing a viewer may not see?
- Do facts people might act on carry a trust label?
- Does it preserve existing application functionality?
- Is it using real application data, with no sample content?

If an important requirement is not satisfied, improve the implementation before calling the work complete.

## 12. The ultimate design test

Every GeoSmart design decision must answer three questions:

1. **Is it simple?** Can an ordinary user understand and use it without assistance?
2. **Is it useful?** Does it help people connect with their identity, families, communities, places or opportunities?
3. **Is it consistent?** Does it feel like part of one coherent GeoSmart experience?

If a feature adds complexity without meaningful value, reconsider its presentation or placement.

## Final directive to Google AI Studio

Treat this document as the permanent UI/UX design authority for GeoSmart. Refer to it whenever you generate, modify, refactor or improve interfaces. Do not interpret it as permission to rebuild the application architecture or remove existing functionality. Prioritise simplicity, consistency, usability, accessibility, privacy and mobile-first design.

**GEOSMART: Connecting People, Families, Communities and Places.**
