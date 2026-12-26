# Test cases

Every automated case, by area. Server cases run with `pnpm test`. Browser cases run with `pnpm browser`.

## Accounts, profiles and administration

- Browser: An organizer adds people by name, and someone who signs in registers without typing an email
- Browser: Home, themes, responsive profile creation, private photo, session recovery and logout
- Browser: Organizer review updates access and saves guests
- Browser: Logout clears an open admin tab, including offline and account switch
- Browser: Mobile preview navigation, keyboard return, scroll clearance and private settings
- Browser: Guest photo consent resets after replacement, and removal requires confirmation
- Browser: Production empty state cannot render local match previews
- Browser: Appearance keyboard, system updates, dismissal, persistence and cross-tab sync
- Browser: Slow save keeps focus and position, network recovery preserves draft and photo retry
- Browser: Touch menu opens and closes without clipping at mobile widths
- Browser: Admin role selection, cancellation and failed confirmation recovery
- Browser: Compact sign-in keeps role guidance, keyboard focus and appearance controls usable
- Browser: Failed sign-out from a dirty profile keeps the draft and exposes retry
- Browser: Route focus skips the page outline and keeps keyboard focus on controls
- Browser: Legacy bookmarks become clean paths and support refresh and traversal
- Server: Anonymous, forged and logged-out sessions cannot change protected resources
- Server: Public profile never leaks birth date or private media, replacement revokes previous URL
- Server: Guest creation retries, scoped photo consent and wrong-event writes
- Server: Concurrent approval creates one grant and audit entry, revocation takes effect immediately
- Server: Rejected applicants retain the decision without receiving organizer access
- Server: Non-demo login creates one account per verified Google subject and rotates sessions

## Access rules and broken requests

- Server: Every server action has an access rule, and nobody gets past theirs
- Server: Broken requests are refused politely and never crash the server
- Server: A match place can be cleared by its owner and stays clear
- Server: A repeated auction invitation claim answers once and stops after removal
- Server: Bids follow every price band and equal award points settle in a fixed order
- Server: The email timer waits for settings, survives a failure and never overlaps

## Scoring

- Browser: Guest match survives offline restart and publishes one corrected score to an anonymous reader
- Browser: Two tabs converge without a request loop and a conflicting offline ball remains pending
- Browser: Creator revokes scorer access while online
- Browser: Creator revokes scorer access with an offline draft
- Browser: A lost response after commit leaves exactly one delivery on reload
- Browser: Match controls and correction dialog fit both themes and restore keyboard focus
- Browser: Reuse a private squad, select the XI, retire a batter and share a one-tip dismissal
- Browser: A pending squad save cannot omit a team from creation
- Browser: Player validation, composition and fast keyboard entry recover at a full squad
- Browser: Reordering, renaming and undo preserve captain and bench, later squad edits leave past matches intact
- Browser: Winning penalty rejects further runs in the editor and the recovered score persists
- Browser: Catch on ball 5 shows the next batter as Not out even with zero balls faced
- Browser: Catch on ball 6 shows the next batter as Did not bat even with zero balls faced
- Browser: An older offline winning extra can be reviewed and re-entered without sending invalid changes
- Browser: Both roster forms keep labelled actions reachable by keyboard and touch
- Browser: Late saved squads leave the active player in place at 125% text
- Browser: Pointer feedback keeps hover, open and destructive press distinct
- Browser: A mistaken ball is removed and put back, and a whole over gets its real bowler (website and app)
- Browser: Rain ends a match without a result, and a ball scored offline waits for it to resume (website and app)
- Browser: A run-out keeps its runs, and the scorer says who is out and whether they crossed (website and app)
- Browser: A match from a newer version says so and does not hide the others (website and app)
- Server: Match creation and scoring serialize simultaneous requests without losing correction history
- Server: Anonymous readers, unrelated event scorers, rotating single-use codes and revocation
- Server: Penalties, free hit across a wide, batting and bowling attribution
- Server: Over transition and bowler constraints survive correction replay
- Server: Chase closes on winning delivery and reopens on a historical score correction
- Server: A correction must not transfer an opposing innings delivery to the first team's totals
- Server: A winning penalty ends the chase before a dismissal can count
- Server: Saved squads belong to their creator, while public matches freeze the chosen lineup
- Server: A single completes the chase even when three runs are entered, without mutating history
- Server: A winning boundary of 4 is distinct from completed runs
- Server: A winning boundary of 6 is distinct from completed runs
- Server: An overthrow boundary counts only when the chase is still live at the throw
- Server: A chase with a no-ball penalty counts only the additional completed runs needed
- Server: Lineup captain and opening powerplay must be within the selected lineup and match length
- Server: One-tip catches are opt-in, credit the bowler and respect free hits
- Server: Retirement retains the boundary and is reversed by correction without a phantom wicket
- Server: Replay recalculates strike across overs and rejects illegal bowler or innings shifts
- Server: A regulation tie starts a separate B then A super over with a two wicket ceiling
- Server: A tied super over ends the match and cannot admit another delivery
- Server: Removed balls, moved overs and matches without a result, also at the same moment as a new ball
- Server: Standings give one point each for an abandoned match and leave it out of the net run rate
- Server: A run-out keeps completed runs and dismisses either batter
- Server: Who faces after a run-out follows the ends the batters reached
- Server: Run-outs on extras, and runs that are not boundaries
- Server: Impossible run-outs are refused
- Server: A run-out on the last ball ties, and never follows a winning run
- Server: Retirement and a run-out of the partner on the same ball
- Server: Scorecard, partnerships and career figures name the batter who was out
- Server: Random innings with run-outs equal a separately written scorer
- Server: Corrections cannot orphan super-over deliveries or move the second super-over start
- Server: Wide already wins before additional runs, including duplicate requests and corrections
- Server: NoBall already wins before additional runs, including duplicate requests and corrections
- Server: A penalty that only ties allows a winning six, but a correction cannot retroactively make the penalty win first
- Server: A pre-fix match remains readable, retryable and correctable without rewriting history

## Tournaments

- Browser: An unverified player cannot create tournaments through the UI or API
- Browser: The tournament directory searches, filters and opens an event
- Browser: A mobile player retries a lost response without login, the organizer closes registration and manages the guest photo
- Browser: Team applications become an M2 fixture and the public table follows a scorer correction
- Browser: A reconnect and in-page refresh after closure preserve the unconfirmed entry for a single idempotent check
- Browser: A mobile team draft survives entry changes, offline submission and simultaneous retry without publishing contact data
- Server: Anonymous creation is denied and a verified creator's parallel retries create one event
- Server: Organizers add people without an email or approval, and accounts register with their own email
- Server: An organizer removes a wrong entry with everything it owned, but never one in a match or an auction
- Server: An organizer picks existing players, who are told and can leave, and renames entries
- Browser: An organizer finds existing players, creates guests, fills a team and renames, and a picked player can leave
- Server: Categories are made once, filled with players and copied into the auction
- Browser: An organizer makes categories once, puts players in them, and the auction uses them
- Server: The upgrade links an old entry only to the account that surely made it
- Server: A registered player sees their own entry, and their public photo appears once approved
- Server: Lost entry responses survive closure, with contact uniqueness scoped to event and kind
- Server: Opposite review decisions have one winner and create at most one event guest
- Server: Another verified organizer cannot manage the event or access private guest media
- Server: Fixtures isolate approved teams, serialize kickoff slots and replay points and net run rate
- Server: Revocation removes fixture write access even for the tournament creator
- Server: Aggregate NRR uses the full allocation for all-out teams and excludes knockouts and live innings
- Server: Chase won without a legal delivery assigns points without inventing a run rate

## Auctions

- Browser: Auction invitation, two owners, lost reply, one sale and revoked offline access
- Browser: A completed auction supplies confirmed batting order through scoring and public reload
- Browser: Projector fits 2 franchises live and at close in both themes and 16:9 sizes
- Browser: Projector fits 4 franchises live and at close in both themes and 16:9 sizes
- Browser: Projector fits 8 franchises live and at close in both themes and 16:9 sizes
- Browser: Projector fits 12 franchises live and at close in both themes and 16:9 sizes
- Browser: Twelve-team recap with several purchases stays above the purses
- Browser: No-sale recap reports retention spend without inventing a top purchase
- Browser: Projector animates a bid only once and revalidates consent after interruption
- Browser: A rival bid never rewrites a custom amount during typing
- Server: Only managers configure approved entrants and photo consent is checked on every read
- Server: Single-use codes reject expiry, cross-event reuse and concurrent redemption
- Server: Stale manager actions cannot displace a replacement owner and original receipts are replayable
- Server: A1 spectators, role spoofing and revoked operators cannot act or replay receipts
- Server: A2 two owners bid 45 concurrently, read X response last true
- Server: A2 two owners bid 45 concurrently, read X response last false
- Server: A3 reject low, off-step and over-budget bids, allow spending the last point
- Server: A4 lost bid and sale acknowledgements replay exactly once and reject changed arguments
- Server: A5 bid races close, observe bid acknowledgement last true
- Server: A5 bid races close, observe bid acknowledgement last false
- Server: A6 an interrupted debit rolls back the lot, sale and receipt before retry on a fresh app
- Server: A6 unsold charges nothing, permits re-auction, and finish locks the ledger
- Server: Online enforces bid source and increment changes across skipped thresholds
- Server: Physical enforces bid source and increment changes across skipped thresholds
- Server: Physical concurrent full-purse bids persist once across fresh app and connection pools
- Server: Online concurrent full-purse bids persist once across fresh app and connection pools
- Server: Hybrid concurrent full-purse bids persist once across fresh app and connection pools
- Server: Confirmed auction order survives scoring and duplicate submission without changing earlier fixture snapshots
- Server: Finished auction requires an eligible lineup on each side and never substitutes registered players
- Server: Only verified event managers or admins schedule auction lineups and see selection data
- Server: A guest rename racing lineup confirmation requires review and cannot rewrite a retried snapshot

## Statistics and awards

- Browser: A scorer adds a shot direction and fielder without slowing a basic ball
- Browser: A spectator reads the analysis with a mouse, keyboard and small screens
- Browser: An owner overrides player of the match and a spectator cannot
- Browser: A player shares a code, fills career figures and leaves a match
- Browser: Tournament leaders and awards update, recover and stay read-only for spectators
- Server: Player lines reconcile with the replayed innings, extras and credited dismissals
- Server: A corrected chase changes every derived figure and keeps the run-out off the bowler
- Server: Missing denominators have no rate and best figures prefer wickets, then fewer runs
- Server: Super Over deliveries decide the match without entering player figures
- Server: Same-name players on different teams and in different entries never merge
- Server: Unrecorded shot directions and fielders are counted as missing, never filled in
- Server: Fielders and shot directions are rejected when the delivery cannot have them
- Server: Partnerships follow a retirement and a last batter standing alone
- Server: A partnership counts the balls its batters faced
- Server: Projection and required rate appear only while they mean something
- Server: Award points use published weights and break ties without randomness
- Server: Match award follows corrections, keeps an override and rejects outsiders
- Server: A player code links one place before play, stays private and can be removed
- Server: Tournament leaders, awards and overrides stay scoped to the event
- Server: A signed-in player entry carries into its auction fixture's statistics

## Following, updates, search and sharing

- Browser: A fan follows a team, gets each update and reaches the match
- Browser: Follow buttons survive slow answers and explain a failed load
- Browser: Update choices save, recover and fit every screen
- Browser: Home shows real matches, refreshes the score and survives a lost connection
- Browser: Search finds a team and a public player but no private one
- Browser: Share images download as readable squares for a final and its champion
- Server: One match can have its own overs until its first ball
- Server: Matches of different lengths count their own overs in one table
- Server: An empty hosted database is prepared, and preparing it again changes nothing
- Server: The hosted server is secure behind HTTPS and finishes its work after answering
- Server: A saved auction change reaches people on every server, and nothing else does
- Server: Two servers pass auction changes through Redis. Needs CRIC_TEST_REDIS
- Server: Live auction connections refuse other sites, and close when changes cannot be heard
- Server: A database can be saved, loaded and copied without losing or overwriting anything. Needs Docker
- Server: Images go to the bucket, and permission is still checked on every view
- Server: A bucket that fails changes nothing and never shows a broken page
- Server: Images saved before the bucket was set up are moved once and stay visible
- Server: Only organizers change logos, and everyone sees them wherever teams appear
- Server: Alert emails stay true, stop once settled and cannot be used to flood
- Server: Organizers get one running count of waiting entries, never one alert each
- Server: Administrators hear about an organizer request once, until one of them decides
- Server: Follows are private, repeatable and limited to public targets
- Server: One match gives each follower one message per subject, corrected in place
- Server: A correction that reopens a match withdraws its result
- Server: A withdrawn result reaches its audience and never stays stale elsewhere
- Server: Everything up to the newest shown update can be marked read
- Server: A rejected or repeated delivery sends nothing new
- Server: Player followers lose updates when the profile becomes private
- Server: The public feed lists fixtures only and personal matches stay personal
- Server: Search finds public names and treats wildcards as text
- Server: Followers hear about a signing once and the auction once
- Server: Email needs a configured server and explicit consent
- Server: Failed email is retried later, then stops without leaking the address
- Server: A newer result replaces an email that has not left
- Server: The mail adapter speaks to a real SMTP server

## Home, navigation and design

- Browser: A visitor can finish, undo and replay the home page chase
- Browser: Home fits small and wide screens in both themes without motion
- Browser: The introduction stays above the skyline hedge at any size
- Browser: The ground fills the first screen and the headline stays modest
- Browser: The ground moves gently, rests out of view and respects reduced motion
- Browser: Slower devices keep the scene without motion or blur
- Browser: A first screen shows before the app loads and files arrive compressed
- Browser: Open tournaments show loading, failure, retry and empty states
- Browser: The bar turns to glass on scroll and stays readable
- Browser: Home keeps connection notices and failed actions in view
- Browser: Signed-in navigation stays on one line and sign-out errors are visible
- Browser: Studio exercises real controls without account writes
- Browser: Studio mobile sheet, rapid preferences and reduced motion
- Browser: Desktop tournament hover keeps titles legible and fixture presses keep rows stable
- Browser: Primary actions settle on press and recover without motion when requested
- Browser: Notification popover stays anchored and restores keyboard focus

## Whole season from start to finish

- Browser: A tournament runs from registration to champions with every figure agreeing
- Browser: Screens offer nothing that is outside the first version
- Browser: Saved deliveries sync after a silent network recovery

## Every page, every role and failure paths

- Browser: The sign-in page draws its own ground and never asks for a private photo
- Browser: Google sign-in sends its answer once and explains a failure
- Browser: A Google script that hangs or breaks still ends with a way to retry
- Browser: The Google prompt appears while browsing, keeps the page and respects sign-out
- Browser: The Google prompt never interrupts scoring, forms or a projector
- Browser: Unknown pages, old links, refused events and the skip link lead somewhere useful
- Browser: A server that never answers does not trap a visitor behind the opening screen
- Browser: An answer cut off halfway is a lost connection, never a blank page
- Browser: An administrator is alerted to an organizer request and can open it
- Browser: An organizer is alerted to a registration and can approve it
- Browser: A new player starts public with their photo allowed, and can turn both off
- Browser: A player controls who sees their page and photo
- Browser: A photo is moved, zoomed, turned and flipped, and saved exactly as shown
- Browser: An organizer adds logos that appear on the tournament, lists and auction
- Browser: Two fingers zoom a photo without moving the page
- Browser: A chosen photo is guarded when leaving, and locked while it saves
- Browser: Unusable photos are refused before upload and Escape clears a choice
- Browser: Closing the tab warns about unsaved work, and an ended session returns to sign in
- Browser: A bid appears at once through the socket, and by asking when there is none
- Browser: A rival bid announced while my own bid is being confirmed is not missed
- Browser: Organizers get clear fixture and link messages
- Browser: An organizer gives one match its own overs until it starts
- Browser: Auction setup explains bad prices, then a retained player gets a share image
- Browser: A floor-only room tells owners who bids, and a lost room hides old prices
- Browser: Match setup keeps every entry through missing names, bad rules and lost connections
- Browser: A wrong scorer code is explained and a correction can change the run type
- Browser: Administration recovers from a failed load and long lists keep keyboard focus
- Browser: Updates show their age and matches stay until removal is confirmed
- Browser: Blocked storage does not stop a visitor, and a scorer is told why scoring is off
- Browser: Every page opens cleanly for guest
- Browser: Every page opens cleanly for Player
- Browser: Every page opens cleanly for Other
- Browser: Every page opens cleanly for Super Admin
- Android app in a browser: Live score, scorecard, tournament and saved data without a connection
- Android app in a browser: Tabs, search, appearance and pages that do not exist
- Android app in a browser: An auction moves by itself, with and without the live line
- Android app in a browser: Sign in, profile, privacy, following and updates
- Android app in a browser: A session that ended signs out, and a new account starts empty
- Android app in a browser: Register a player and a team, once each, with and without an account
- Android app in a browser: A player photo, private and public, and leaving a tournament
- Android app in a browser: A quick match from its teams to a corrected score
- Android app in a browser: Balls scored without a connection wait on the phone and are saved once
- Android app in a browser: Two scorers, codes, a changed toss and an unsent ball after signing out
- Android app in a browser: A finished match shows its result and can only be corrected
- Android app in a browser: A phone that cannot read or save, two open screens and an ended session lose no ball
- Android app in a browser: A whole auction in the app, from setup to finish
- Android app in a browser: Two owners bid at the same moment: one leads, the other is told why not
- Android app in a browser: A review closes when a rival bid arrives first
- Android app in a browser: A lost answer never becomes a second bid
- Android app in a browser: The purse is the limit, in the app and on the server
- Android app in a browser: A lost connection during a lot locks bidding until the room is known again
- Android app in a browser: News keeps coming often after the live line is lost for good
- Android app in a browser: An owner who is outbid after a custom bid can bid at once
- Android app in a browser: Outsiders and a revoked owner cannot bid
- Android app in a browser: A floor-only room, and starting the setup again
- Android app in a browser: Match analysis shows known deliveries, follows a new ball and keeps working offline
- Android app in a browser: The owner chooses player of the match once, and a spectator cannot
- Android app in a browser: A linked private player sees career figures that nobody else can
- Android app in a browser: Tournament leaders, awards and pictures from known deliveries
- Android app in a browser: The award follows the last ball and a correction at once, and two organizers cannot overwrite each other
- Android app in a browser: Linking players stays open through a lost connection, and rows are not disabled
- Android app in a browser: An organizer goes from a new tournament to a scheduled match
- Android app in a browser: A request is approved in the app, and two organizers change the same things
- Android app in a browser: An ordinary user and an organizer of another tournament are refused
- Android app in a browser: Deleting a match with a score asks again when the score has grown
- Android app in a browser: Logos are public, and a guest photo needs permission
- Android app in a browser: After an auction squads change and lineups follow
- Android app in a browser: An open form stays through a new registration and an answer for a stranger
- Android app in a browser: The scorer chooses who bats, and corrects it
- Website: The scorer chooses the openers and who comes in after a wicket
- Website: A correction of the runs leaves the batters as they were recorded
- Server rules: Chosen openers and new batters, refused choices, old matches, corrections, retirement and Super Over
- Android app in a browser: A team gets a captain, a vice-captain and a wicketkeeper
- Server: Captains only from the team's own players, before and after an auction, and prices of signed players
- Server: A second organizer is told about a change instead of undoing it
- Server: An invitation or a claimed code during a lot does not refuse the next bid
- Browser: Two organizers change one team list, and the second one decides (website and app)
- Browser: A Follow press before the list has loaded counts
- Server: The organizer marks one match as the final, whatever its name, and its winner is the champion
- Browser: Every page names itself and keeps words whole at twice the text size
- Browser: A title follows a new name, and a refused change keeps the keyboard in place
- Shared rules: An ended auction does not ask anybody to watch
