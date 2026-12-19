# GeoSmart UI/UX Screen Recipes

Addendum to the GeoSmart UI/UX Design Principles. Draft, updated 19 December 2026.

## 1. Purpose of this addendum

The Design Principles say what GeoSmart should feel like. This addendum says what each main screen contains, what its one main action is, and what must not appear on it. Treat each recipe as a limit as well as a list: if something is not in the recipe, it does not belong on the screen.

This addendum amends the Design Principles in three ways:

1. **Profile moves out of the bottom bar.** It sits behind the user's avatar in the header.
2. **Messages stay in the header,** not the bottom bar.
3. **Governance, Prosperity and Community analytics are split in two.** A read-only, plain-language view of these topics is part of everyday Discover (Level 1). The tools for managing them stay hidden for stewards and platform administrators only (Level 3).

Everything else in the Design Principles still applies, including section 8 (Functional and Technical Protection).

## 2. The navigation shell

### Bottom bar (mobile)

Four destinations, always visible, each with an icon and a label:

1. Home
2. Family
3. Community
4. Discover

On tablet and desktop, the same four destinations appear as a left sidebar. The header stays the same.

### Header

- **Left:** the user's avatar. Tapping it opens the profile menu.
- **Centre:** a search bar on Home, Family and Community. On Discover the search bar sits in the page body instead, and the header has only the avatar and the icons.
- **Right:** a Messages icon and a Notifications icon, each with a count badge when something is new.

On deeper screens (a person, a place, a community, a conversation) the avatar is replaced by a Back button.

### Profile menu (behind the avatar)

- View profile
- Connections, with a count of waiting requests
- Settings
- Communities I manage (only for community stewards)
- Admin tools (only for platform administrators)

Ordinary users see three entries. Community stewards see four, and platform administrators see up to five. Editing the profile happens on the profile itself, one section at a time, and Help is inside Settings. The menu opens as a panel from the left, over a dimmed screen, with the user's photo and name at the top.

Hiding a menu item is not access control. Every administrative action must still be enforced by the existing backend security rules.

### Settings

Settings opens from the profile menu. It has a card with the user's photo, name and a "View profile" link, then five rows: **Account** (email, password, sign-in and account deletion), **Privacy** (opens "Who sees what"), **Notifications**, **Language and text size**, and **Help**. A "Sign out" button sits at the bottom.

### Search rule

The search bar looks and sits the same everywhere. Only its placeholder text changes, so the user always knows what it searches:

- Home: "Search GeoSmart" (everything)
- Family: "Search your family"
- Community: "Search communities"

If a scoped search finds nothing, show a link: "Search everywhere", which opens Discover with the same words.

## 3. Rules that apply to every screen

- **One main action per screen.** It is the most obvious control on the screen.
- **At most three sections above the fold** on a small phone.
- **No menu with more than five items.**
- **Nothing runs off the screen.** Chip rows, filters and card rows fit within the screen width. Where there is not enough room, they wrap onto a second line or become a single filter button.
- **A section appears only when it has content.** Empty sections are replaced by a single invitation to contribute or explore.
- **Every list has an empty state** that suggests the next useful action.
- **Plain labels.** Use the words in the table below instead of internal terms.
- **Trust labels on information** that people might act on: *Official record*, *Open data*, *Estimated* or *Community verified*.
- **No technical messages.** Never show Firebase, database or permission error text to ordinary users.
- **Real data only.** Every screen reads from the existing application logic and data sources. No mock data.

### Plain-language labels

- Governance becomes **Leadership and decisions**.
- Development needs become **What the community needs**.
- Prosperity becomes **Opportunities**.
- Community analytics becomes **Community insights** (stewards only).
- Verification management becomes **Verification** (stewards and platform administrators only).

## 4. Home

**Purpose:** a personal starting point, not a dashboard.

**Main action:** the next-step card when there is one; otherwise "Share an update".

**Contains, in order:**

1. Header with search ("Search GeoSmart").
2. A short personal greeting.
3. **Next-step card.** One suggested action at a time, such as "Add your place of origin" or "Add your first family member". It disappears when there is nothing left to suggest.
4. **Your place** card, with a one-tap link to the user's place of origin.
5. A compose bar: "Share an update with your family or community".
6. The activity feed: updates from family and communities.
7. One row of suggestions (people or communities), no more.

**Must not appear:** administrative tools, analytics, long lists of shortcuts, or more than one suggestion row.

**Empty state:** new users see the next-step card, the Your place card and the compose bar. The feed shows "Updates from your family and communities will appear here" with a button to Discover.

## 5. Family

**Purpose:** the family tree, family members and family life in one place. This is the personal hook of GeoSmart and should be the most polished screen.

**Main action:** a floating "+ Add family member" button on the Members and Tree views. The Updates view uses its compose bar, and the Traits view uses "Add my traits".

**Contains, in order:**

1. Header with search ("Search your family").
2. A segmented control with four views: **Members, Tree, Updates, Traits.** Members is the default on mobile.
3. **Members:** a simple list like a chat list. Each row has a photo, name, relationship and place of origin. The place name is a link to that place.
4. **Tree:** the family tree. A three-way toggle switches between Chart (the tree diagram, with pinch to zoom), Lineage (the user's direct line, from grandparents to the user) and List (an outline that opens and closes branch by branch). Tap a person to open their profile. There is no separate add box; the Add family member button is the only way to add people.
5. **Updates:** the family wall and upcoming family events. Filters: All, Posts, Photos, Voice, Events and Stories. They wrap onto a second line or become one filter, and never scroll sideways. Tapping the upcoming-event card opens the events list. Stories are a type of post. Family groups appear in Messages as group chats.
6. **Traits:** what the family has in common, from traits relatives chose to share. Each trait shows who shares it and whether the user shares it too. The main action here is "Add my traits".
7. A small badge when the user has suggested edits from relatives waiting for review.

**Relative profile:** opening a person from the family opens their profile with a "Message" button as the main action and an "In common with you" card showing the traits you both chose to show.

**Must not appear:** community feeds, analytics, administrative tools.

**Empty state:** "Start your family tree. Add yourself, then a parent or a child." with the Add family member button.

## 6. Community

**Purpose:** the user's communities and what is happening in them.

**Place and community stay separate.** The Place page describes the place and holds one card, "Join Orba Community" or "Open Orba Community". The community's own updates, chat, members and decisions live only here. The Community tab shows only the groups the user has joined.

**Main action:** "Find a community" for users who have none; "Share an update" for those who do.

**Contains, in order:**

1. Header with search ("Search communities").
2. **Your communities:** a list in the style of a chat list. Each row has the community's name, place, latest activity and an unread count.
3. **Activity:** a combined feed from the user's communities.
4. A link, "Find more communities", which opens Discover with the search bar focused. Discover has no Communities chip. Its search also returns communities, and every Place page has its community card.

**Inside a community page:**

- Header with name, place and a Join or Joined button.
- Tabs: **Updates, People, Resources, About.** Leadership and decisions is a section inside About, so all four tabs fit on a phone screen. Updates is the default for members and About is the default for visitors. The Updates tab opens with a compose bar, a "Community chat" row that opens the group chat in Messages, a pinned announcement if there is one, and the community's posts.
- Stewards see a "Manage community" button. Ordinary users never see it.

**People tab:** a search bar, a "Show" filter, and a list of members. Each row has a photo, name, a role label for leaders (such as Chairperson or Secretary) and a status: a Connect button, "Connected", or a "Family" label for relatives. Only members who chose to be visible are listed. Join requests and member management are in "Manage community", not in this tab.

**Resources tab:** a filter (All, Documents, Contacts, Opportunities) and a list of cards. Each card shows its type, who posted it or its trust label, a title, a short description and one action: Open for a document, "I'm interested" for an opportunity from the community's place, or Message for a verified community contact. Enquiries about opportunities go to those verified contacts. Stewards add resources from "Manage community".

**Manage community (stewards only):** a "Waiting for you" card lists items needing a decision, each with a count: join requests and resources waiting for approval. Below it are five rows: **Members and requests** (approve, decline, verify and remove), **Community information** (name, photo, about and place), **Updates** (announcements and posts), **Resources** (documents, contacts and opportunities) and **Leadership and decisions** (leaders and polls). Community insights are not a row. They appear only when the community is large enough to keep people anonymous, and a note says so until then.

**Join requests:** a Requests and Members switch, and one card per request with the person's photo, name and where they say they are from. Each card has an "Also verify as from \<place>" tick box, an Approve button and a Decline button. Verified members receive the Community verified label. Declined people are not told. Every management action is enforced by the backend rules, not just by hiding the button.

**Management detail screens (stewards only):**

- **Members:** the Members side of the Requests and Members switch. A search bar and a list where each person shows their role label and a "Community verified" label where it applies, with a more menu (verify, set a role, remove). An "Invite people" button is the main action. A note says removing someone takes them out of the community and does not delete their account.
- **Community information:** a form with the community photo, name, about text and the linked place (read-only), a Joining choice ("People can ask to join" or "By invitation only"), and a Save button.
- **Updates:** a switch between Announcements and Posts. "New announcement" is the main action. Each announcement has Pin or Unpin, Edit and Remove. The Posts side lists members' posts for removal.
- **Resources:** the same filter as the Resources tab, an "Add resource" button, and cards with a status label (Published, or Waiting for approval). A card waiting for approval has Approve and Send back buttons. Published cards have Edit and Remove.
- **Leadership and decisions:** a Leaders card (role, Edit, "+ Add leader") and a Polls card (open poll, See results, Close poll), with "New poll" as the main action. A new leader shows "Waiting for approval" and appears on the community page only after approval.

### Stewards

Communities are run by stewards. Stewards are the people who run a community. Platform administrators manage GeoSmart itself.

- **Who creates a community:** only a platform administrator can create or activate a community and grant the steward role. Nobody can grant it to themselves. Anyone can still create a group, which is an informal chat.
- **Pilot:** the platform administrator creates the pilot communities and invites each steward by email. The request flow below is built but hidden behind a switch, which is off.
- **At least two stewards** are needed before a community can approve opportunities, publish leaders, remove members or hand over stewardship. Every grant, removal and handover is logged.
- **Verified by GeoSmart:** the community page shows this badge next to its name once a vetted steward is in place. A community that is not active yet shows as Pending.

**Start or steward a community (when the switch is on):** a two-step form. Step 1: choose Start a new one or Join as a steward, the kind (Community, Clan, Association or Other), the name, the place, and why you are the right steward. Step 2: at least one proof document, two referees, a declaration and “Send request”. The form appears in only three places: when a Discover search finds no community, on a Place page with no community yet, and on a community page (“Are you a steward of this community?”, which goes to the current stewards and the platform administrator). It never appears in the bottom bar, on Home, in the profile menu or in Settings. Applicants need a verified email and a profile with a place of origin. If they are not eligible, the screen says what is missing.

**Your request (applicant):** the community name, a status (Pending, More information needed, Approved or Declined), a short timeline, the reviewer’s message, “Add information” and “Withdraw request”.

**Steward requests (platform administrators, under Admin tools):** a Pending, Needs info and Decided filter and a list of requests. A request shows a warning if a community already exists for that place. The review screen shows the applicant, the request details, the evidence and the referees, with the actions Approve, Ask for more information and Decline. **Invite a steward** asks for an email address, the community and an optional message, and the person becomes a steward only after accepting. Requests and evidence are visible only to the applicant and the reviewers.

**Must not appear:** the full list of every community on the platform (that belongs in Discover), or administrative tools for ordinary users.

**Empty state:** "You haven't joined a community yet. Explore communities near your place of origin." The screen shows a simple icon, that sentence and a "Find a community" button that opens Discover. If the user has no place of origin set, the button reads "Add your place of origin" instead.

## 7. Discover

**Purpose:** let people find things they did not know to look for. Discover is a browsable feed of discoveries, not just a search box.

**Main action:** opening a card. Discover has no add or create button.

**Contains, in order:**

1. A search bar in the page body, searching everything.
2. A row of chips: **For you, Places, People, Opportunities.** For you is the default. All four fit on the screen without sideways scrolling. Needs appear as the "Needs support" type of ask under Opportunities, and Leadership appears on each Place page.
3. **Spotlight:** one large card, such as a Place of the week or a community milestone.
4. **Places for you:** the user's place of origin, places their family connects to, and places near them.
5. **People you may know:** friends, colleagues and neighbours who are not relatives and not yet connected, each with the reason shown (for example "Also from Orba", "Same workplace" or "Connected to people you know"). Only people who have chosen to be visible.
6. **What the community needs:** top needs raised for a place, shown as anonymised totals.
7. **Opportunities and resources:** resources and opportunities for investment and development.
8. **Leadership and decisions:** who leads a place, announcements, polls, meetings.
9. **Did you know?** Short stories about history, culture and landmarks.

Each row shows full cards side by side and has a "See all" link. Nothing runs off the edge of the screen. A new user sees at most three or four rows. More appear as there is more content for that user.

**Card rules:** every card opens one place, community or person page. No card opens a settings screen.

**Finding communities:** there is no Communities chip, because a community belongs to a place. Communities are found through Place pages (each has one community card) and through search, which also returns communities. "Find a community" and "Find more communities" open Discover with the search bar focused.

**Opportunity cards show:** the place, the resource or opportunity in plain words, one line on the potential, a trust label, and a simple action such as "Learn more" or "I'm interested".

**The three views:**

- **Places:** a small map with pins and a "See map" button, a "Places for you" list (each place with one fact; the user's own place is marked), and area chips such as Enugu State, Udenu and Nsukka that wrap onto a second line.
- **People:** a "Your connections" row with a count of waiting requests; a note that only people who chose to be visible appear; **People you may know** (with the reason shown, a Connect button and a Dismiss button); a **Possible relatives** row; and a **Not on GeoSmart yet?** card with an Invite button. Suggestions come from shared places, communities and mutual connections. Phone contacts are not uploaded, and users can switch off being suggested.
- **Opportunities:** one "Type of ask" filter (All, Needs support, Open to investment, Skills wanted, Partnership) and a list of opportunity cards, each with a type tag, a trust label and an "I'm interested" button.

**Must not appear:** management tools, raw statistics for groups too small to be anonymous, or exact locations of sensitive land or resources without community approval.

**Empty states:** an empty row becomes an invitation, such as "Help describe your place" or "Tell us what your community needs".

## 8. The Place page

**Purpose:** everything GeoSmart knows about a village, town or region, with honest labels on how well each fact is known.

**Main action:** "I'm from here" (or "Connected" once chosen).

**Reached from:** Discover, a person's place of origin, a family member's origin, a community's place, search results, and the Your place card on Home. Place names are links everywhere they appear.

**Contains, in order (each section only if it has content):**

1. Header: map or photo, name, where it sits (Town, Region, Country).
2. Quick facts strip: population (estimate), region, number of people connected on GeoSmart.
3. About and history.
4. People and families from here, with an optional, anonymous "Common traits of people from here" summary that appears only when enough people have chosen to share their traits.
5. **Community card:** one card, "Join Orba Community" or "Open Orba Community", linking to the community. The community's own activity is not repeated on the Place page.
6. What is here: services and infrastructure.
7. What the community needs.
8. Resources and opportunities.
9. Leadership and decisions.
10. Stories and "Did you know?"

**New pages** may show only the header, quick facts, About, and a "Help describe this place" card.

**Facts and sources:** each fact is stored with its source, licence, date retrieved, confidence and who verified it. Each fact displays one trust label: *Official record, Open data, Estimated* or *Community verified*. Community members may suggest corrections; the place's approver approves them.

**Consent:** the place's approver approves what is published about land, resources and leaders before it becomes public.

**Backend note:** place facts would be a new collection. Under section 8 of the Design Principles, this needs approval and its own security rules before it is built. It must not alter existing collections.

## 9. Profile (behind the avatar)

**Purpose:** a meaningful personal identity that is not an intimidating form.

**Main action:** on the user's own profile, "Edit" (one section at a time). On someone else's profile, "Connect", or "Message" for a relative, whose profile also shows an "In common with you" card.

**Contains, as collapsible sections:**

1. Photo, name, a one-line summary and verification status.
2. About me (biography).
3. Place of origin and where I live.
4. Family connections.
5. Connections (the people the user has connected with).
6. Communities.
7. Interests and traits. Traits are chosen by the person and never guessed by the app. Each person decides who can see them.
8. Life highlights, including optional work and school. These are used only to suggest people you may know, and only if the person allows it.

**Rules:**

- A completeness prompt asks for one missing item at a time. It also appears on Home as the next-step card.
- Each section has its own visibility setting, so users control who sees what.
- Editing opens one section, not the whole profile.

### Connections and connection types

There are three kinds of link between people, and each unlocks different things:

- **Family:** formed through the family tree, by adding a relative or confirming a possible relative. The person appears in the Family tab and sees profile sections shared with family.
- **Connection:** formed by request and acceptance, from People you may know, search or a profile. Friends, colleagues and neighbours are all connections. The person appears in the Connections list and sees profile sections shared with connections.
- **Community member:** formed by joining a community. It is not a personal link between individuals.

How connecting works:

1. The user taps Connect. An optional screen asks "How do you know them?" with Friend, Colleague, Neighbour or Other, plus an optional message. It can be skipped.
2. The button changes to "Requested", and the other person gets a notification with Accept and Ignore. People who are ignored are not told.
3. After acceptance, each appears in the other's Connections list, the button becomes "Message", and the person disappears from suggestions.
4. If a suggested person turns out to be a relative, confirming that moves them into Family instead of Connections.

**Connections list:** it opens from four places: the profile menu (with a count of waiting requests), the top of Discover's People view, the "New message" picker in Messages, and the Connections row on the Profile. Connection requests also arrive as notifications, so the user never has to go through the Profile to reach them. It has search, a "Show" filter by label, a requests row with a count, and one row per person with their label, place and a Message button. Relatives are not listed here.

**Connection profile:** opening a connection shows their photo and name, a "Connected" status, the private label you gave them (only you can see it), and a Message button as the main action. An "In common with you" card shows shared places, communities, mutual connections and shared traits. Below it are only the sections the person chose to show to connections. Sections they did not share are not shown at all, not even as locked rows. The more menu has Change label and Remove connection. For someone you are not yet connected to, the main button reads Connect, and after you ask it reads Requested.

**Visibility:** each profile section can be shown to Everyone, Family and connections, Family, or Only me, each wider than the one after it. "Connections" alone is not an option, because relatives are not connections and would be locked out. A "Who sees what" screen in Settings lists every section with its audience, and tapping one opens a "Who can see this?" screen with the four choices, a link to preview the profile as others see it, and a Save button. New sections start as Family only, and the Connections section starts as Only me. A “Privacy tools” row under the sections opens four tools: Sharing history, Consent records, Branch permissions and Blocked relatives. The overview also has a switch, "Suggest me to people who may know me".

## 10. Messages and notifications

**Messages (header icon):** a list of conversations in the style of a chat list, with a floating "New message" button. That button opens a picker with a search bar, a "New group" row, then the user's connections and family. Tapping a person opens a chat with them. Group chats for families and communities appear in the same list.

**Chat screen:** a back button, the person's photo and name with their label, and a more menu. Messages from the other person sit on the left in white bubbles, and the user's own messages sit on the right in green bubbles, each with a time. A date marker separates days. At the bottom, a bar replaces the main tab bar, with an attach button, a text box reading "Write a message" and a send button.

**Group chat:** the same screen, with a group icon and the member names in the header. Each message from someone else shows the sender's name and a small photo.

**Building a group:** from the New message picker, "New group" opens a screen where the user ticks several people from their connections and family. The people ticked appear as chips at the top, and tapping a chip removes that person. A "Next" button shows how many people are selected. The next step names the group: an optional group photo, a required group name, and the list of members with a remove button on each. The person who creates the group is its admin and can add or remove people later. A "Create group" button finishes. Adding and removing members after creation is not yet designed.

**Notifications (header icon):** a single list, newest first. Each item opens the screen it refers to. Examples: connection requests, family suggestions to review, community announcements and, for stewards and platform administrators, join requests, steward requests and items waiting for approval.

## 11. States and feedback

- **Loading:** show a placeholder layout for the screen. Disable buttons while an action is in progress so it cannot be submitted twice.
- **Success:** a short message such as "Family member added" or "Saved".
- **Error:** plain words and a next step, such as "We couldn't save that. Check your connection and try again." Never show technical text.
- **Empty:** one sentence and one button.
- **Slow connections:** show text first, load images afterwards, and keep screens usable without them.

## 12. Privacy rules for the interface

- People appear in Discover only if they have chosen to be visible.
- Statistics about needs and communities are anonymised totals, and hidden when the group is too small to protect individuals.
- Opportunities about land and resources need community approval before publication.
- GeoSmart provides information and introductions. It does not take payments or arrange deals inside the app in the first release.
- Opportunity enquiries go to verified community contacts.
- Traits are chosen by each person and shown only to the audience they choose. Place-level trait summaries are anonymous and appear only for groups large enough that no one can be picked out.
- People suggestions use shared places, communities and mutual connections. Phone contacts are not uploaded, and users can switch off being suggested.
- The "How do you know them?" label is visible only to the person who sets it.
- Who can see each profile section, who can read a conversation, and every management action are enforced by the backend rules, not only by hiding things in the screens.

## 13. Instructions for Google AI Studio

Build one step at a time, in this order:

1. The navigation shell: bottom bar, header, avatar menu, search behaviour.
2. Home.
3. Family.
4. Community, including its management tools.
5. Discover.
6. The Place page.
7. Profile and privacy.
8. Connections, then Messaging, then Settings and notifications, then a final review. The prompt for each step is in the document "GeoSmart Build Prompts for Google AI Studio".

For each step:

- Read the existing implementation first and keep its data connections.
- Use real application data. No mock data.
- Do not change Firebase authentication, Firestore collections, document structures or security rules without explaining why and getting approval.
- Do not add navigation destinations or sections that this addendum does not list.
- Use only the colours in section 14, and the same hex values on every screen. Do not introduce other colours without approval.
- Test on small, standard and large phones, a tablet and a desktop.
- Check the screen against the Design Quality Checklist and report any item that fails.

## 14. Colour palette

GeoSmart uses one deep green for its main actions, warm neutrals for surfaces, and an ochre accent for attention. Every screen uses these values and no others, except where a design system replaces them later.

| Role | Colour | Used for |
| --- | --- | --- |
| Primary green | `#1F6B4F` | Active tab, main buttons, avatar, spotlight and next-step cards, links |
| Green tint | `#E6F0EB` | Place links, tags, avatar backgrounds |
| Text on green | `#D5E8DF` and `#E6F0EB` | Labels and body text on green cards |
| Page background | `#FAF8F3` | Behind every screen |
| Surface | `#FFFFFF` | Cards, bottom bar |
| Border | `#E4DFD3` | Card outlines, dividers |
| Field background | `#EFEBE2` | Search bars, segmented controls |
| Text | `#1B1F1D` | Headings and body text |
| Muted text | `#5E655F` | Captions, timestamps, inactive tabs |
| Accent ochre | `#B45309` | Notification badges, unread counts |
| Success | `#1B6B3A` on `#E3F2E8` | Saved, joined, added |
| Warning | `#7A3B06` on `#FBEBD9` | Items waiting for review or approval |
| Error | `#B3261E` on `#FBE9E7` | Actions that failed, fields to correct |

Rules for using them:

- One green action per screen: the main button or floating button.
- Ochre is for counts and items that need attention, never for decoration.
- No gradients.
- Success, warning and error messages always carry an icon and words, so colour is never the only signal.
- Text and background pairs are designed for at least 4.5:1 contrast. This is an estimate and must be checked with a contrast tool before launch.
- Dark mode is not decided yet.

## 15. Decisions

**Decided**

- **Opportunities are for everyone.** Community members, diaspora members, and outside investors and partners all use the same cards. Each card carries a tag for the type of ask (Needs support, Open to investment, Skills wanted, Partnership). "I'm interested" asks whether the person is a community member, a diaspora member, or an investor or partner, and sends the enquiry to the place's verified community contacts.
- **Pilot places are in Enugu.** The first three Place pages are Orba, Eha Ndiagu and Obollo Afor, built by hand. The data pipeline is automated afterwards, using what the hand-built pages teach.
- **Steward tools appear in two places.** A "Manage community" button sits inside each community, and a "Communities I manage" entry sits in the profile menu, for stewards only. Task notifications (join requests, suggested edits, opportunities awaiting approval) open the relevant management screen.
- **Interim approver.** samsonossai4life@gmail.com approves what is published on the Orba, Eha Ndiagu and Obollo Afor pages until community approvers are named. This can be changed later.
- **The Community tab stays,** for the groups the user has joined. The Place page holds one card that links to the community instead of repeating it.
- **Common traits live in four places:** the Profile (where traits are chosen), the Family tab's Traits view, a relative's profile ("In common with you"), and an optional anonymous summary on the Place page.
- **People suggestions** include friends, colleagues and neighbours who are not relatives, each with the reason shown, plus an invitation for people who are not on GeoSmart yet.
- **Three kinds of link:** Family (through the family tree), Connection (by request and acceptance) and Community member (by joining). Connecting offers an optional "How do you know them?" label, and the Profile has a Connections list.
- **New profile sections start as Family only.** Nothing is visible more widely until the person chooses it.
- **Older family features:** Events live inside the Updates view, next to the upcoming-event card. Stories are a type of post in Updates. Family groups live in Messages, after the build confirms what Family Groups are.
- **Community stewards are vetted.** Only a platform administrator creates or activates a community and grants the steward role. For the pilot, the administrator creates the communities and invites the stewards, and the request flow stays hidden behind a switch that is off.

**Still open**

- Which community approver replaces the interim approver for each place, and which spellings and alternate names each place is known by.
- Data sources for the first Place pages. Proposed: GeoNames, WorldPop, geoBoundaries (licence checked per country) and OpenStreetMap (kept in its own table, with attribution). Not to be used: GADM and other non-commercial datasets. Licences to be confirmed with a lawyer before launch.
- Whether to add optional work and school fields to the profile. They are needed for "Same workplace" suggestions.
- Not yet designed: adding and removing members after a group is created, the Posts side of the Updates management screen, and the forms for a new announcement, a new poll and a new resource.
