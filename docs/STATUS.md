# The projector between two sets

CRIC-101 • Candidate 79ade08 on main. This is the second part of CRIC-96, in the light design the founder chose. When the last new player of a set is closed, the projector keeps the sale for 8 seconds, shows the finished set for 20 seconds and then a break with the next set, until the next player is presented. Nobody has to press anything. Also fixed: with animations switched off on the computer, the red message for a lost connection and the grey price never appeared.

Checks • Unit tests for when a set is finished, and all website auction journeys. The screens were measured with 2, 8 and 12 teams, long names, both themes and two sizes. The complete runs are on the pull request.

Gaps • Not tried on a real projector. The next set follows the organizer's order, so the auctioneer can still choose another one.

Next • The founder reviews the pull request. Open places for owners wait for a squad size.

# The app notices silence as fast as the website

CRIC-100 • Candidate 2e533be on CRIC-98. Where a network blocks live connections, the app took up to 15 seconds to see that the server is silent. Now it takes about 8, like the website. Found while trying app 0.6.0 on a virtual phone.

Checks • On a virtual phone, version 0.6.0 updated 0.5.0, removed a delivery and put it back, ended a match without a result and added an auction set. When the server fell silent, the price turned grey and every bid button was locked, and both came back alone. The new test fails with the old waiting time.

Gaps • Not tried on a real phone or with a real Google account.

Next • The founder merges the pull requests in order, updates the server, then installs app 0.6.0.

# A whole event, checked by a second scorer

CRIC-98 • Candidate 62e17ea on CRIC-99. A test plays a complete event through the real server: 100 players in five sets, 8 owners, an auction with a re-auction, 15 matches with corrections, rain and a Super Over, a marked final and the awards. A separately written ledger and scorer checks every purse, ball, table and award. App version is now 0.6.0.

Checks • 47 different random events match in every number. Eight faults put in on purpose were all caught. Complete server tests.

Gaps • Screens, phones and live connections are not part of the rehearsal. Powerplays, bowler limits, retirement and last man standing are not either, because tournament matches do not have them.

Next • The founder merges the pull requests in order, updates the server, then installs app 0.6.0.

# Fixes after an independent review

CRIC-99 • Candidate b2cc8e2 on CRIC-96. An independent reviewer tried to break the changes from CRIC-90 to CRIC-96 and proved five faults. A removed delivery could come back into the other side's innings. "All sets" ignored the organizer's order. A started final could not lose its mark in a league. Some older matches could not end without a result. Followers kept reading that a match ended after it got a new time. All are fixed, each with its own test.

Checks • Complete server tests. The complete runs are on the pull request.

Gaps • The reviewer did not use the app or a phone.

Next • The rehearsal with 100 players, then one new app file.

# The projector and the owner's view

CRIC-96, first part • Candidate 47a14cf on CRIC-95. When the server falls silent, the projector shows a wide red message with the time of the last answer and dims the price and the purses. That takes about 8 seconds instead of 14. Owners see a grey price and locked buttons, also in the app. Beside the purse they read how many players they have and how far they can bid, counted with the increments.

Checks • The limit is compared with trying every amount. Website and app journeys stop the server's answers without closing the connection. The complete runs are on the pull request.

Gaps • Open places are not shown, because an auction has no squad size. The screens for a finished set and a break wait for the founder's choice between two pictures.

Next • A full rehearsal with 100 players.

# The auction set manager

CRIC-95 • Candidate e6fc1c7 on CRIC-94. Categories are called sets. The organizer puts them in order, fills them with several players at once and can give a set its own opening price, before and during the auction. A set keeps its name and price once one of its players was presented, and a presented player keeps the set. A player can have a playing role that is separate from the set. A checklist names what is missing before the auction starts. Set changes never refuse a bid. Database version 18 only adds.

Checks • Server tests with simultaneous changes and upgrades while people watch, website and app journeys. The complete runs are on the pull request.

Gaps • Not tried on a real phone or with an installed older app. An auction has no squad size, so the checklist only says that a match needs two players on each side.

Next • The projector and the owner's view.

# Seeing failures and what changed

CRIC-94 • Candidate 4d4d93d on CRIC-97. A page that crashes says so and can be tried again, instead of an empty screen, on the website and in the app. Deliveries that wait on the device are never touched. `/v1/health` says whether the server, its database and the live connection work, without reasons or addresses. The administration page shows emails that did not leave, with Send again. The activity log shows old and new values in words.

Checks • Server tests including eight new ones. New website and app journeys cover crashes, a missing page file, stuck emails and unsent deliveries. The complete runs are on the pull request.

Gaps • Send again was tried with a stand-in mail server only. Player sets, awards and logos have no old and new values yet. The app's error page was not tried on a phone.

Next • The auction set manager.

# Named pages and whole words in large text

CRIC-97 • Candidate 1082adc on CRIC-93. The browser tab, the history and screen readers now get the name of each page, for example "Comets v Ravens · Cric360". Before, every page was called "Cric360". With text at twice its size on a phone, words are no longer cut in two. "Matches" stands once above the list, also in the app. An ended auction says "Auction ended" instead of "Lot 8 · Watch only". After a refused change the keyboard stays on the button beside the message.

Checks • 21 pages were measured at four sizes before and after. A new journey checks titles, whole words and sideways scrolling on 15 pages. The home journeys and the changed app journeys pass. The complete runs are on the pull request.

Gaps • Measured with larger page text in Chrome, not with the text setting of a real phone. No new colors or layouts, the look stays as it is.

Next • The auction set manager and visible failures.

# The organizer marks the final

CRIC-93 • Candidate 61e83a0 on CRIC-92. "This is the final" in the match form names the match whose winner is the champion, whatever its stage is called and in every tournament format. A tournament has at most one. Without a mark, the earlier rule still applies: one decided match named Final. The website and the app do the same.

Checks • All server tests pass, the Redis one included, with two organizers marking different matches at the same moment. The changed website and app journeys pass. The complete website and app runs are on the pull request.

Gaps • The database gets version 17, one new column that older versions of the website ignore. No separate review, the change is small. Not tried on a real phone.

Next • The auction set manager, visible failures and the visual pass.

# Correct a wrong bowler, a mistaken delivery or an abandoned match

CRIC-92 • Candidate 720bf9d on CRIC-88. The scorer can give a whole over to the bowler who really bowled it, remove a delivery recorded by mistake and put it back. The organizer can end a match without a result, for example because of rain, and resume it later. Each side then gets one point and the net run rate does not change. The website and the app do the same.

Checks • All server tests pass, the Redis one included. The changed website and app journeys pass. The complete website and app runs are on the pull request. An independent reviewer compared about 3,500 states of random matches with a match built only from the deliveries that count, and 10,130 changes of older matches with the earlier rules, without a difference. The review found nine defects, none of them a wrong score or a lost delivery. All nine are fixed.

Gaps • App 0.5.0 cannot open a match with a removed delivery, a moved over or no result. Not tried on a real phone.

Next • One match marked as the final.

# Auction sets that work in order

CRIC-88 • Candidate c2086a6 on CRIC-89. The chosen set stays chosen after every sale and after a reload. "Draw random" takes only players of that set who have not been offered yet. Unsold players wait until the auctioneer presses "Re-auction unsold". The auctioneer sees how many players of each set are waiting, sold and unsold, and which set comes next. The projector and the owners see the current set. The website and the app do the same.

Checks • All 161 server tests, the Redis one included, all website journeys and all app journeys pass. The pictures were reviewed on phone and desktop.

Gaps • If the auction is reset while the auctioneer's screen is asleep, that screen can keep the old set until another is chosen. Not tried on a real phone or with a screen reader.

Next • Corrections of a score: another bowler, a mistaken delivery and an abandoned match.

# Automatic checks for every pull request

CRIC-89 • Candidate 655d04b on CRIC-91. GitHub now checks types, generated contracts, the production build, known security problems, all server tests on PostgreSQL 16 and 17 with Redis, every website journey and every app journey. `all-checks` is the one name to require before a merge. The same checks run every night.

Checks • In a clean copy with nothing installed before, all server, website and app tests passed. Broken types, stale contracts, a broken test, a wrong lockfile and a forgotten journey file each turned the checks red. The first runs on GitHub start with this pull request.

Gaps • Merges are not blocked yet. The founder approved that for when the checks have proved reliable on GitHub. The older "Trusted attribution" check never starts, because GitHub restricts its kind of trigger on public repositories. The app has 11 known package problems, 2 of them high, with low practical exposure. They are listed every night and do not fail the checks.

Next • Auction sets.

# Edits, bids and follows that no longer overwrite each other

CRIC-91 • Candidate cee971d on CRIC-90. When two organizers change the same detail, the second one is told what it says now and decides whether to replace it. Changes to different details are both kept. Inviting someone or answering a claim during a sale no longer refuses the next bid. Following a tournament or team before the page has finished loading is no longer lost. The website and the app do the same.

Checks • All 153 server tests, the Redis one included, all website journeys and all app journeys pass. An independent review found defects in how older apps and late answers were handled. They are fixed and have tests.

Gaps • After such a refusal on the website, the keyboard focus returns to the page instead of the message. If the entry was deleted meanwhile, "Replace with mine" closes the form without a reason. An app from before this change does not ask, it still replaces the detail. Tried in browsers only.

Next • Auction sets.

# Run-outs with completed runs, either batter and crossing

CRIC-90 • Candidate ca5e358 on CRIC-87. A run-out keeps the runs completed before it. The scorer says which batter was out and whether the two had crossed on the unfinished run, and sees who is on strike next. This works with wides, no-balls, byes and leg byes, and in corrections, on the website and in the app.

Checks • All website journeys, all app journeys and all server tests pass, the Redis one included. An independent reviewer replayed 4,697 random matches with 17,842 run-outs against a separate scorer without a difference, and 27,203 changes of older matches gave the same score as before. The review found two defects, both fixed. One app test depended on how many matches the player already had. The test was corrected and its file passes.

Gaps • App 0.5.0 cannot read a match with the new kind of run-out, so scorers and spectators need the next app file. Tried in browsers only so far.

Next • Edits that no longer overwrite each other, then auction sets.

# Every squad on the tournament page, with its captain

CRIC-87 • Candidate ee5ec29 on main. The tournament page lists the players of every team right after the fixtures, with the price each was sold for. The organizer names a captain, a vice-captain and a wicketkeeper there, on the website and in the app. Everybody who can see the page sees them.

Checks • All 125 website journeys, all 37 app journeys and all 139 server tests that need no Redis pass. The Redis test was skipped here. One app journey first failed because a loading sign was announced twice to screen readers. That is fixed and its file passes again. New tests cover an outsider, a player of another team, one player in two roles, a renamed player and a player who left.

Gaps • The database gets one more column, version 16, by itself at the next start. App 0.5.0 keeps working and does not show the roles until a newer file is installed. Tried in a browser only so far.

Next • Auction sets, automatic checks for pull requests and complete run-outs, each in its own pull request.

# The scorer chooses every batter

CRIC-85 • Candidate f391034 on main. The scorer names the two openers and everyone who comes in after a wicket or a retirement, on the website and in the app. The lineup is only a list now. The first ball after a change stores who came in, so scoring without a connection and corrections keep working. Matches scored before keep their order and figures.

Checks • All 125 website journeys, all 36 app journeys and all 138 server tests, Redis included, pass on this commit. New tests cover openers, new batters, refused choices, corrections, old matches, retirement and a Super Over. An independent reviewer compared 3,000 random matches with a separate scorer, and 50,143 changes under the old and new rules, without a difference. That ran one commit earlier, before a small fix to corrections: correcting the runs no longer records batters nobody chose. The website and app screens for choosing were checked by eye at phone size.

Gaps • The app needs a new file, version 0.5.0. Version 0.4.0 cannot open a match in which the batters were chosen. Tried in a browser and on a virtual phone only, not on a real one.

Next • Founder approves the plan of the next phase. Three independent reviewers assessed scoring, auctions and release safety without changing anything.

# Missing pages and private profiles on the website

CRIC-84 • Candidate 3cac6f6 on CRIC-82. An address that does not exist now says so to guests too, instead of asking them to sign in. A private player page has a title and a way on. No change to the API, the database or the app, which already did both.

Checks • The complete, statistics and all other website journey files pass; the others ran before the last change, to the width of two buttons. The journey for unknown pages now covers guests, and checks that every member page still asks a guest to sign in. Before this, all 130 server tests passed with Redis and all 35 app journeys passed on CRIC-82. The app also opened the live site on an Android 14 virtual phone.

Gaps • Google sign-in in the app, an auction on two real phones and a photo upload from the app to the live site need the founder's phone.

Next • The founder tests the APK, then merges in order.

# Organizer pages in the Android app

CRIC-82 • Candidate 1080841 on CRIC-83. Organizers create and run a tournament in the app: entries, teams, players, categories, guest photos, logos, fixtures, lineups, squads after the auction, and deleting. Administrators review requests and manage accounts. One change to the API: a guest's name can change without repeating the photo permission. The app is version 0.4.0.

Checks • All 35 app journeys pass on the complete app, seven of them new for organizers. All 129 server tests that can run without Redis pass, one is skipped. Every website journey file passes on the complete code. An independent reviewer found four important and nine small problems. All but one are fixed. On an Android 14 virtual phone: created a tournament, uploaded a logo with the phone's photo picker, scheduled a match at the right time, scored a wicket, and opened the award window and the auctioneer desk. The app did not crash.

Gaps • Tried on a virtual phone only, not a real one. Android can close the app while the photo picker is open, and then the photo has to be chosen again. When two organizers edit the same player list, the last one wins, now with a warning. Suspending an account was opened but not confirmed. TalkBack is untested.

Next • The founder tests the APK, then merges in order.

# Statistics, analysis and sharing in the Android app

CRIC-83 • Candidate 174adf2 on CRIC-81. The app shows tournament statistics, careers and match analysis, lets organizers choose awards and link players, and shares pictures of results, awards, standings, champions and auction sales. No change to the API or the database. The app gains one library, `expo-sharing`.

Checks • Six app journeys in a phone-sized browser, with figures compared to known deliveries. The website's statistics, sharing and tournament journeys pass. The website's pictures were compared before and after the move and are the same. An independent reviewer found eight problems. All are fixed, the important ones with a test. On an Android 14 virtual phone: the charts and figures match the balls entered, Hindi and long names fit in the pictures, and the phone's share window opens with the picture.

Gaps • Tried on a virtual phone only, not a real one. TalkBack is untested. Pictures can only be shared, not saved by a button of their own.

Next • Organizer pages, then one APK for the founder.

# Auction in the Android app

CRIC-81 • Candidate 977344e on CRIC-80. Franchise owners join with a code and bid, the auctioneer runs the auction, and organizers set it up, all in the app. No change to the API or the database.

Checks • Ten app journeys in a phone-sized browser: a whole auction, two bids at the same moment, a rival bid during a review, a lost answer, the purse limit, a lost connection, a live line that never returns, being outbid after a custom amount, outsiders and a revoked owner, and a floor-only room. The website's auction journeys pass. An independent reviewer found two problems, both fixed and tested. On an Android 14 virtual phone: claimed a team with a typed code, reviewed and sent bids, was outbid during a review, bid a custom amount, left the app and came back, and saw the sale and the right purse.

Gaps • Tried on a virtual phone only, not a real one or with several phones at once. TalkBack is untested. The projector page opens the website.

Next • Statistics, analysis and sharing, then the organizer pages.

# Score a match in the Android app

CRIC-80 • Candidate b01b8d9 on CRIC-79. People create a quick match, record the toss, name every bowler and score ball by ball in the app. They correct any ball, share scoring with a code, and keep scoring without a connection. Tournament organizers reach it from the match on the tournament page. The rules for offline balls moved to `packages/contracts`, so the website and the app act the same. No change to the API or the database.

Checks • Five new app journeys in a phone-sized browser, all earlier app journeys, and the website's scoring, tournament, statistics and account journeys. On a virtual phone with Android 14 and a throwaway database: toss, bowler, balls, and a ball scored with the server unreachable that survived closing the app and arrived once.

Gaps • Not tried on a real phone. Leaving players on the bench when creating a quick match, linking players and deleting a quick match still need the website. TalkBack and low-end speed are untested. An independent reviewer read this change and reported six findings that matter and two small ones for scoring. All are fixed: a failed storage read no longer counts as "nothing saved", two open screens share one copy, a full phone still sends its balls, an ended session is renewed before scoring is refused, and the scorecard offers "Join as scorer". The fixes were tested in a browser, not on a phone.

Next • Auction, organizer pages and insights in the app, then one APK for the founder.

# Register from the Android app, with a photo • Version 0.3.0

CRIC-79 • Candidate 927e38f on main after CRIC-78. People register a player or a team in the app, with or without an account, and organizers add both directly. Players choose, cut, replace and remove their photo, and can leave a tournament. The rules for a team list moved to `packages/contracts`, so the website and the app give the same answers. No change to the API or the database.

Checks • Seven app journeys in a phone-sized browser, two of them new, and 44 website journeys for tournaments, team lists and accounts. On a virtual phone with Android 14 and a throwaway database: choosing, cutting, uploading and removing a drawn picture, a private photo shown to its owner, and a team entered with the on-screen keyboard. That run found that uploading always failed on a phone although it passed in the browser, and it is fixed. The app asks for no camera or storage permission. Lint and Expo's own check passed.

Gaps • Not tried on a real phone or against the live photo storage. TalkBack, low-end speed and very large photos are untested. This change had no independent review.

Next • Scoring in the app, then one APK with sign-in, registration and scoring for the founder to test.

# Sign in with Google inside the Android app • Version 0.2.0

CRIC-78 • Candidate b31507c on main after CRIC-77. The app signs people in with their Google account and keeps the server's normal session. New in the app: sign-in, settings, the player profile with unsaved-change protection, profile privacy, public player pages, following tournaments, teams and players, the Following list on Home, and updates with their choices. The top bar shows unread updates and the account. The choices for playing styles moved to `packages/contracts`, so both read the same ones. No change to the API, the database or what the website shows.

Checks • Five app journeys in a phone-sized browser against a throwaway database, two of them new. On a virtual phone with Android 14 and a demonstration account: signing in, following, staying signed in after the app was closed, the keyboard, leaving with unsaved changes and signing out. That run found that the keyboard covered the open field and that discarding changes did not leave the page, and both are fixed. The website's profile tests, lint and Expo's own check passed.

Gaps • Nobody has signed in with a real Google account in the app yet. The virtual phone has no Google Play services, and the Google Cloud project first needs an Android client. Renewing the session through Google after twelve hours is untested for the same reason. A private player photo shows as an initial in the app. TalkBack, low-end speed and updating over version 0.1.0 are untested. This change had no independent review.

Next • The founder adds the Android client in Google Cloud, installs version 0.2.0 over the old one and signs in. Registration with a photo follows.

# The Android app can be installed • First signed APK, tried on a virtual phone

CRIC-77 • Candidate 599f492 on main after CRIC-76. `pnpm apk` builds one signed file for sharing without a store, for 64-bit and 32-bit phones with Android 7 or later. It asks for internet access only and refuses to finish with the wrong signature or an address other than the live site. The signing key stays in the private folder. Running on Android showed faults that the browser could not: the auction page closed the app, the tails of large letters were cut, and the phone's own buttons did not follow the theme. All are fixed. No change to the website, API or database.

Checks • On a virtual phone with Android 14: every kind of page in light or dark, larger text, the Back button, a lost connection and a start without one. An auction from a throwaway database moved over the live line, also after the app returned from the background. The app's 3 browser journeys, lint and Expo's own check passed.

Gaps • The virtual phone used a build for computers' processors. The shared file itself has not been opened on a real phone. TalkBack, low-end speed and an update over an installed version are untested. Changing the phone's text size while the app is open returns it to Home. This change had no independent review.

Next • The founder installs the APK on a real phone. Sign-in follows.

# The Android app looks like the website • Both change together from now on

CRIC-76 • Candidate 656a18e on main after CRIC-75. Every screen of the app was drawn again after the current website at phone size, in light and dark: the ground and the practice chase on Home, the match list, tournament cards, tournament page, scorecard and auction stage. It has the website's top bar, floating bottom bar, letters, colours and team shields. Search, a list of auctions and the player of the match are new in the app. The website looks and works as before. Its practice chase, team shields and the wording of the scoreboard and auction stage moved to `packages/contracts`, so the app reads the same ones. No change to the API or database.

Checks • The pages were compared with the website side by side at 390 px. The app's 3 journeys passed in a phone-sized browser against a throwaway database, with contrast and names for screen readers. The Android bundle builds, 2.9 MB, and Expo's own check passed 20 of 20. Lint, build and 129 server cases passed and the Redis one was skipped. The full Chrome run passed 123 of 124 cases. The other, about a ball scored offline on an old lineup, failed once while eight suites shared the machine, and its file then passed, 14 cases.

Gaps • The app has not run on Android, so a real phone, TalkBack, enlarged text, the Back button and low-end speed are untested. Sign-in, follow, notifications, registration, scoring, bidding, match analysis, statistics and sharing as a picture are only on the website. This change had no independent review and Firefox was not run again.

Next • Founder approval to install the Android tools, then an APK on a real phone. Sign-in follows.

# The Android app begins with everything a spectator needs

CRIC-75 • Candidate a3bbdf7 on main after CRIC-74. `apps/android` holds a native app built with Expo and React Native. It shows live scores, scorecards, fixtures, tables, teams and auctions in the approved V7 look, in light and dark. Auctions move at once over the live line, and by asking the server when that line is unavailable. The last answer stays on the phone, is shown without a connection and is never called live. Scorecard and auction calculations moved from the website to `packages/contracts`, so both use the same ones. No change to the API or database.

Checks • The app was opened only in a phone-sized browser, never on Android. There, 3 journeys passed against a throwaway database, including lost connections, contrast and names for screen readers. The Android bundle builds, 2.8 MB, and Expo's own check passed 20 of 20. Website: lint, build, 129 server cases with the Redis one skipped, and all 124 Chrome cases passed.

Gaps • No APK has been built, because the Android tools are not installed. A real phone, TalkBack, enlarged text, the Back button and low-end speed are untested. Sign-in, scoring, bidding, notifications and search for teams and players are not in the app. This change had no independent review and Firefox was not run again.

Next • Founder approval to install the Android tools, then an APK on a real phone. Sign-in follows.

# The tournament page shows who plays for whom • Names change there too

CRIC-74 • Candidate d6372ce on main after CRIC-73. Each team on the tournament page opens to its players. After an auction these are the players it signed, and the rest stand under "Players without a team". Without an auction they are the names the team registered. Organizers rename players and teams there, and edit a team's own list. No database change.

Checks • Lint, build and 129 server cases passed and the Redis one was skipped. The full Chrome run passed 123 of 124 cases. The other found a button that now appears twice. That test and one that searched the page too early were corrected, and the tournament file passed twice more, 14 cases. Firefox passed it before the last wait was added. The page was checked by eye at phone and laptop size.

Gaps • Real phones are untested. The page does not follow an auction live, it needs a refresh. Two tests failed once while three suites shared the machine and passed alone. This change had no independent review.

Next • Founder review, then a practice match on two phones.

# The scorer names every bowler • No two overs in a row

CRIC-73 • Candidate 4944130 on main after CRIC-72. Scoring starts with no bowler chosen, at the first ball and after every over, and the scoring buttons wait until one is named. The bowler of the last over is greyed out with the reason, and the server refuses them too. When a bowler limit leaves nobody else, the same bowler may continue so the match can finish. No database change.

Checks • Lint, build and 128 server cases passed and the Redis one was skipped. The full Chrome run passed 122 of 123 cases. The other was a waiting time in the test helper, corrected, and the seven files that score passed again. Firefox passed the quick match, journey and rules files, 16 cases, and one case there cannot run because Firefox ignores simulated paste data. The screens were checked by eye at phone and laptop size.

Gaps • Real phones are untested. A bowler named by mistake cannot be changed after the first ball of the over. This change had no independent review.

Next • Founder review of the open pull requests in order, then a practice match on two phones.

# Tournaments can be corrected • Edit, delete and set the auction up again

CRIC-72 • Candidate d47991a on main after CRIC-71. Organizers change the name, format and default overs. The creator, while still an organizer, or an administrator deletes a tournament with everything in it after typing its name. An auction can be set up again until its first player is presented. One added column, no data change.

Checks • Lint, build and 127 server cases passed and the Redis one was skipped. They include a reset beside a presented player, and a deletion beside a second deletion, a ball, a registration and a new guest. A full Chrome run passed 120 of 122 cases. The two failures were fixed, and the auction, tournament, journey and complete files passed again. Firefox passed 14 auction and 13 tournament cases. An independent review by reading found ten points, all handled.

Fixed on the way • In the auction room a price that changed while the auctioneer typed could join the new digits to the old price.

Gaps • Real phones, real email and photo removal from the live bucket are untested.

Next • CRIC-73, the scorer picks each bowler and nobody bowls two overs in a row.

# The player's face leads the auction screen • Smaller name, shorter shade

CRIC-71 • Candidate 6e92055 on main after CRIC-70. The player's name on the projector and in the auction room is smaller, and the dark shade reaches only as high as the name needs instead of covering half the photo. On a phone the projector photo is taller. Styles only.

Checks • Lint, build and 124 server cases passed and the Redis one was skipped. All 14 Chrome files passed, 121 cases, and the auction file passed in Firefox, 14 cases. A check keeps a long name out of the upper 72 percent of the projector photo. The screens were checked by eye with short and long names at projector, laptop and phone size.

Gaps • Checked with a drawn portrait, not real photos. A photo taken from very close can still have its chin behind the name.

Next • CRIC-72, editing and deleting a tournament and resetting an auction that has not started.

# Matches can be corrected • Edit and delete at any stage

CRIC-70 • Candidate e01cf82 on main after CRIC-69. An organizer changes the time and stage of a match at any moment, and its teams, lineups, knockout setting and overs until the first ball. New teams clear the toss and have their lineups checked again. A match can be deleted, also with a score, after an extra confirmation that names the score that was seen. Standings and statistics follow. The creator of a quick match can delete it. No database change.

Checks • Lint, build and 124 server cases passed and the Redis one was skipped. All 14 Chrome files passed, 121 cases. In Firefox the auction, tournament, journey, quick match and rules files and the match editing case gave 42 passes, and one case there cannot run because Firefox ignores simulated paste data. The pages were checked by eye at phone and laptop size. An independent review by reading found eight points, mostly dead ends after a deletion. Seven are fixed.

Gaps • A player who took a match off their statistics can be linked again if the organizer changes the teams away and back. Real phones and real email are untested.

Next • CRIC-71, the larger player photo on the auction screen. CRIC-72, editing and deleting a tournament and resetting an auction that has not started.

# Squads after the auction • Locked while it runs, open when it ends

CRIC-69 • Candidate 2a4b2bd on main after CRIC-68. From the first player presented until the auction ends, the players and teams page and the server refuse renames, removals and team lists. Changes then happen in the auction room. When it has ended, the organizer sees every player with team and price, filters them, moves and removes players, changes prices, and adds existing or new players. Lineups of a scheduled match can be replaced before its first ball, and a match that names someone who left the team says so. No database change.

Checks • Lint, build and 122 server cases passed and the Redis one was skipped. All 14 Chrome files passed, 119 cases. In Firefox the auction, tournament, journey, quick match and rules files gave 39 passes, and one case there cannot run because Firefox ignores simulated paste data. The pages were checked by eye at phone and laptop size. An independent review by reading found nine points, the main one that balls scored offline on an old lineup could count for other players. All nine are fixed.

Gaps • A player who was in the auction can leave a team but not the tournament, because the auction record names them. Real phones are untested.

Next • Founder runs a practice tournament from auction to toss with two phones.

# Toss • It decides who bats first

CRIC-68 • Candidate 3c2a859 on main after CRIC-67. Before the first ball the scorer records who won the toss and whether they bat or bowl. That side's innings comes first in the score, the chase, the Super Over, the points table and the statistics. The toss can be changed until the first ball, or skipped, and then the first team bats first as before. Existing matches are unchanged. No database change.

Checks • Lint, build and 121 server cases passed and the Redis one was skipped. All 14 Chrome files passed, 117 cases. In Firefox the rules, quick match, tournament, journey and auction files gave 37 passes. One case there cannot run, because Firefox ignores simulated paste data. It covers pasting player names, which this does not change. The toss was checked by eye at phone and laptop size. An independent review found one serious case, a wicket form left open while another device changed the toss, and five small points. All are fixed, except that a page left open from before the deployment needs a reload. It also compared 3,000 random matches with the same match played the usual way round, and every result, table and player line agreed.

Gaps • The toss needs a connection. Scoring after it still works offline. Real phones are untested.

Next • Squad editing after the auction, CRIC-69.

# Faster auction desk • One tap per bid, corrections and late players

CRIC-67 • Candidate ffccd40 on main after CRIC-66. In a physical or hybrid auction the auctioneer taps a team to record the next bid at once. The last bid can be undone or corrected to another team or a lower amount. An organizer adds players to a running auction and puts any player into any team at any price, also after the auction. The database moves to version 15.

Checks • Lint, build and 117 server cases passed and the Redis one was skipped. All 14 Chrome files passed, 114 cases. In Firefox the auction and journey files passed, 16 cases. The upgrade from the version on main ran twice on a throwaway database without data in it. The desk was checked by eye at phone and laptop size. An independent review by reading found no purse or permission defect and eleven smaller points. Ten are fixed.

Gaps • A player taken out of a team gets no notification. Matches already scheduled keep their lineups after a squad change. Real phones are untested.

Next • Founder runs a practice auction with two phones.

# Player categories • Made once, then assigned

CRIC-66 • Candidate 4414170 on main after CRIC-65. Player categories are saved in the tournament. An organizer creates, renames and deletes them on the players and teams page, and ticks the players for each one. Auction setup shows them and copies them, and they are fixed from then on. The database moves to version 14, which adds one table and one column.

Checks • Lint, build and 114 server cases passed and the Redis one was skipped. All 14 Chrome files passed, 113 cases. In Firefox the tournament, journey and auction files passed, 24 cases. The upgrade from the version on main ran twice on a throwaway database and kept its entry. The pages were checked by eye on a phone-sized screen. An independent review by reading found the server side sound and seven points, the main one that saving an outdated list could undo another change. All seven are fixed.

Correction • One earlier server run had stopped during its database setup, because the reset script did not know the new table. The script is fixed and the results above are from complete runs.

Next • Founder creates categories for the January tournament, then tries an auction with a bid on two phones.

# Players and teams • One page

CRIC-65 • Candidate 5ed4e4c on main after CRIC-64. An organizer manages players and teams on one page. A finder lists names from their own tournaments, and public profiles once two letters are typed. A new name becomes a guest player. Someone picked by profile joins at once with their public photo, is told, and can leave until they are in an auction. Players and teams can be renamed, and a team is filled from the same finder. There is no database change.

Checks • Lint, build and 113 server cases passed and the Redis one was skipped. All 14 Chrome files passed, 112 cases. In Firefox the tournament, journey and auction files passed, 23 cases. The page was checked by eye on a phone-sized screen before the last spacing changes. An independent review by reading found no exposed email or private profile and no way around access. It found that removing the record of someone who left allowed adding them again. That is fixed with nine smaller points.

Correction • The CRIC-64 entry says 119 Chrome cases. The right number is 111, and all passed.

Accepted • Someone who registered without signing in can also be picked by profile, which gives two entries. Leave stays visible once an auction exists and then explains why it is refused. After a rename, repeating a lost request is refused but adds nobody twice. Keeping the focus while the list reorders was not tested.

Next • CRIC-66 lets an organizer create auction categories separately and assign players to them.

# Tournament entries • Own entry and photo

CRIC-64 • Candidate d70f7ec on main after CRIC-63. Someone who has registered sees their status instead of Register, and the registration link shows their entry instead of the form. An approved player shows the photo of their own profile if it is public, on the tournament page and in the auction. A photo the organizer may share comes first. The database moves to version 13, which records the account behind an entry.

Checks • Lint, build and 112 server cases passed and the Redis one was skipped. All 14 Chrome files passed, 119 cases. In Firefox the tournament, journey and auction files passed, 22 cases. The pages were checked by eye on a phone-sized screen. An independent review by reading found no exposed private photo or email, and eight points. All but one are fixed.

Accepted • An entry sent in the minute between the upgrade and the new server may lack its photo.

Limit • Old entries are linked only when one account has the email and the name agrees. Others need to be removed and entered again to show the profile photo.

Next • Founder checks the registered player on the live site.

# Tournament entries • Remove a mistake

CRIC-63 • Candidate f96b758 on main after CRIC-62. An organizer can remove an approved or rejected player or team after confirming. The guest record with its photo, or the team logo and its followers, go too. An entry in a scheduled match or an auction stays, and the message says why.

Live site • The founder merged CRIC-61 and CRIC-62. Vercel built both, and the new form is on the live site.

Checks • Lint, build and 110 server cases passed and the Redis one was skipped. In Chrome the tournament and journey files passed, 10 cases. In Firefox the tournament file passed, 7 cases. The other browser files were not repeated. The dialog was checked by eye on a phone-sized screen. One server run reported a cut connection from the hosted test's cleanup. The test now handles it, and four more runs were clean. There was no independent review.

Next • Founder tries an auction with a bid on two phones and makes a first backup.

# Tournament entries • Less typing

CRIC-62 • Candidate 7c19510 on main after CRIC-61. An organizer adds players and teams by name, without an email or a second approval, also while registration is closed. Someone signed in registers with the account's own email, and signing in from a registration link returns to it. Team players are optional and can be edited later. A match still needs two on each side. Someone whose entry was rejected can enter again. The database moves to version 12.

Checks • Lint, build and 109 server cases passed and the Redis one was skipped. All 14 Chrome files ran before the review fixes. 113 cases passed, and one failed because it expected the old email field. It is updated. After the fixes the tournament, journey, auction and statistics files passed, 27 cases. In Firefox the tournament and journey files passed, 10 cases. Forty entries from version 11 came through the upgrade unchanged. An independent review found eight points. Six are fixed.

Accepted • If an organizer's role changes while the form is open, the message after adding can be wrong. If a login expires while the form is open, the person must sign in and type again.

Gaps • An added player cannot be removed. Real phones are untested.

Next • Founder checks adding players on the live site.

# Database • Backup, restore and copy

CRIC-61 • Candidate 6f80824 on main after CRIC-60. Three commands save the database to a file, load a file, and copy one database into another. The link is asked for without showing it. A database with data is replaced only after its name is typed, and is saved first. Loading is one transaction that counts every row.

Live site • CRIC-60 worked. The founder merged it, Vercel built it, and a check from outside found the auction socket open, Redis connected and other sites refused.

Checks • 108 server cases passed and the Redis one was skipped. Synthetic data came back identical after a save, a load and a copy. The local development data came through Postgres 16, 17 and 18 with the same checksum each time. A damaged file, a missing row, an older Postgres and a missing confirmation changed nothing. The prompts were tried in a real terminal.

Gaps • Not tried against Neon or a server that needs TLS. No independent review.

Next • Founder makes a first backup of the live database.

# Hosting • Merges reach the live site again

CRIC-60 • Candidate d2ce5d8 on main after CRIC-59. Vercel skipped the builds of CRIC-58 and CRIC-59, so the live site still ran CRIC-57. The skip rule read VERCEL_ENV. The likely reason is that the project does not expose that variable, which only the founder can confirm in the project settings. The rule now names the main branch and reads no variable.

Checks • The live page, its files and the commit statuses confirmed the skipped builds. The branch patterns were tried with a local copy of the matching library. No application code changed, so its tests were not repeated.

Next • After the merge, check that Vercel builds main, that the auction socket answers and that a bid shows on two devices.

# Auction room • Live updates over WebSocket

CRIC-59 • Candidate 05d4a0f on main after CRIC-58. An open auction room hears about a saved change at once and then reads the room through the normal request. Redis carries the news between servers. Without a connection the room asks every 1.5 seconds, as before. Scores, matches and alerts keep their set intervals.

Checks • Lint, builds and 108 server cases passed, one of them against a temporary local Redis with two servers, a cut Redis connection and a fresh start. All 14 Chrome files passed, 110 cases, before the review fixes. After them the auction, journey and account files passed again, 29 cases. In Firefox the auction and journey files passed, 15 cases. With 200 viewers on two hosted builds and one Redis on one computer, the news arrived in 32 ms at the median and 85 ms at the 99th percentile. An independent review found six problems. Five are fixed. The sixth is accepted: a plain request that offers HTTP/2 over HTTP gets 404, which browsers never send.

Gaps • Sockets on Vercel itself, Redis over TLS and real phones are untested. The audit reports five warnings in vitest, a test tool that was already here. Packages used on the live site have none.

Next • Founder creates a Redis database, sets REDIS_URL in Vercel and redeploys, then tries an auction on two devices.

# Sign-in • Drawn ground

CRIC-58 • Candidate 9aaab30 on main after CRIC-57. The sign-in panel uses the home page's own drawing, at night in both themes. It no longer needs the private photo, which was missing on the hosted site.

Checks • Lint, build and 105 server cases passed. In Chrome the account, home, complete and component files passed, 61 cases. In Firefox the account and home files passed, 26 cases. The panel was checked by eye at three widths. There was no independent review.

Hosting • The founder deployed CRIC-57 to Vercel and Neon and confirmed Google sign-in. From outside, the public pages, the API, secure cookies and refusal of demo accounts were checked. Signed-in work on the hosted site is still to be tested by the founder.

Next • Founder tests the hosted site signed in. Agree on database backups before real tournament data is entered.

# Hosting • Ready for Vercel and Neon

CRIC-57 • Candidate 93f87df on main after CRIC-56. The app can run on Vercel with a Neon database in Singapore. The build creates or updates the tables before a new version goes live. Emails and deleted images are handled after a request, because a hosted server runs no timers. Demo accounts never work there. Failures are logged without personal data. The sharp update clears all three high security warnings. Uploads are limited to 4 MB, below Vercel's limit.

Checks • Lint, build, 105 server cases and 107 Chrome cases passed. Vercel's own build tool made the site locally, and the result ran against an empty database with HTTPS headers. One auction check costs about 4 ms of processing. There was no independent review.

Limits • Not deployed yet. Neon, Google sign-in on the live address and real email are unverified. Auction screens ask every 1.5 seconds, so large auctions can pass the free request limit. The sign-in photo is private and does not appear on the hosted site.

Next • Founder merges, creates the Neon and Vercel projects and sets the variables. Then check the live site together.

# Tournaments • Overs for a single match

CRIC-56 • Candidate 872a00f on main after CRIC-55. The tournament's overs are now a default. Organizers can choose another number when scheduling a match and change it until the first ball. Match cards show the number when it differs. A note warns about net run rate when the match counts in a points table.

Checks • Lint, build, 103 server cases and 107 Chrome cases passed. After a final layout change to the popup, the affected Chrome cases passed again. In Firefox the tournament, auction and journey files and the fixture and logo cases passed. There was no independent review.

Limits • Rain-shortened matches and revised targets are not covered. Followers are not alerted when overs change. League and round robin tournaments still have no knockout matches, so a final there counts in the table.

Next • Founder reviews CRIC-56.

# Alerts, sign-in and photos • Second review fixes

CRIC-55 • Candidate 5a2c080 on CRIC-54. The hourly email limit holds when requests arrive together, and an alert that was already handled no longer blocks the next email. A late Google script cannot replace a newer one. Leaving while a photo is still opening asks first. Removing an organizer waits for a registration in progress.

Checks • This is the full check of CRIC-51 to CRIC-55 together. Lint, build, 101 server cases and 106 Chrome cases passed. In Firefox the complete, tournament, engagement and account files passed, 53 cases, and the touch case is skipped there. There was no independent review.

Limits • Safari and real phones were not tested. If two tabs save the profile, the last one wins, including its privacy choices.

Next • Founder merges CRIC-50 to CRIC-55 in order, then provides a bucket if S3 is wanted.

# Images • Optional bucket storage

CRIC-54 • Candidate ced11fb on CRIC-53. Photos and logos can be kept in a private S3 bucket, or a service with the same interface. The database keeps the owner, the permission and the image ID. The server still checks permission on every view. Without bucket settings, images stay in PostgreSQL as before. A command moves images saved earlier, and replaced or removed images are deleted from the bucket.

Checks • Lint, build and 101 server cases passed. Three new cases use the real S3 client against a local stand-in, including failures. In Chrome the account, tournament, auction and component files and the image cases passed. There was no independent review.

Limits • Not tried against a real bucket, because that needs the founder's account. If the server stops between saving a file and saving the record, an unused file can stay in the bucket.

# Logos • Tournaments and teams

CRIC-53 • Candidate ea51b2a on CRIC-52. Organizers can add a logo to a tournament and to each approved team, with the same editing as photos. A logo is shown whole first, on white. Logos appear on the tournament, in lists, search, matches, scorecards and the auction room, where franchises are the same teams. Initials return if a logo is missing or cannot load.

Checks • Lint, build, 98 server cases and 105 Chrome cases passed. In Firefox the logo and photo cases and the tournament, engagement, auction and component files passed. The new pages were checked by eye in both themes. There was no independent review.

Limits • Auction owners and people who register a team cannot add a logo themselves. Shared images still use names only.

# Profiles • Public by default

CRIC-52 • Candidate b904df9 on CRIC-51. A new player starts with a public page and a public photo, and can turn either off. The photo choice is kept when the photo is replaced or the page is hidden for a while. Existing profiles keep their page setting and the permission given for a saved photo.

Checks • Lint, build and 97 server cases passed. The upgrade was run twice on a disposable database with existing profiles, and saved choices stayed. In Chrome the complete, account and tournament files passed, 47 cases. In Firefox the player and photo cases passed, 7 cases. There was no independent review.

Limits • There is no age check. Birth date and email stay private.

# Alerts and sign-in • Review fixes

CRIC-51 • Candidate 457d6da on CRIC-50. Review comments on CRIC-47 to CRIC-49 are fixed. A Google script that hangs, breaks or belongs to an older client can be retried. Alert emails carry the latest count, are dropped once read or settled, and reach a person at most once an hour. A removed organizer no longer gets entry counts.

Checks • Lint, build and 97 server cases passed. In Chrome the complete, account, engagement and home files passed, 57 cases. In Firefox the Google and alert cases passed, 6 cases. There was no independent review.

Limits • Email was tested without a real mail service. A failed Google prompt on a public page is not reported to operators.

# Photos • Crop before upload

CRIC-50 • Candidate d956308 on main. Player and guest photos are cropped to one square before upload. People can drag, zoom, pinch, turn, flip and reset. Files up to 20 MB and 50 megapixels are accepted, because only the cropped square leaves the device.

Checks • Lint, build, 96 server cases and 101 Chrome cases passed. In Firefox the account, component and tournament files and the photo cases passed, 28 cases. A Firefox failure under load was traced to a mouse release outside the window. The crop case then passed 20 times in a row under the same load. There was no independent review.

Limits • Safari and real phones were not tested. Photos saved earlier are unchanged. Review comments on CRIC-47 to CRIC-49 about stalled Google loading and outdated emails are open.

Next • Founder review, then the open review comments.

# Alerts • Tournament entries

CRIC-49 • Candidate 08cf6b6 on CRIC-48. Organizers of a tournament are told when a team or player registers. Each tournament has one alert with a running count, which goes quiet once every entry is reviewed.

Checks • Lint, build, 96 server cases and 100 Chrome cases passed. In Firefox the complete, tournament and engagement files passed, 35 cases. There was no independent review.

Limits • People who register are still not told whether their entry was approved.

Next • Founder review after CRIC-48.

# Alerts • Organizer requests

CRIC-48 • Candidate 5230f51 on CRIC-47. Every administrator is told when somebody asks for organizer access. The alert opens administration. Once one administrator decides, it is marked read for the others. The founder found this gap while using the app.

Checks • Lint, build, 95 server cases and 99 Chrome cases passed. In Firefox the complete, account and engagement files passed, 42 cases. There was no independent review.

Limits • Requests made before this change do not create an alert. They are listed in administration. Tournament organizers are still not told about new team or player registrations.

Next • Founder review after CRIC-47.

# Sign-in • Google

CRIC-47 • Candidate d5ab60b on main. The founder confirmed that a real Google login works locally. The Google button no longer sits in a white box in dark mode, fills the panel and has a heading above it. Signed-out visitors on public pages are offered the Google account already in their browser. Nobody is signed in without choosing.

Checks • Lint and build passed. 94 server cases passed. 98 Chrome cases passed, one of them on rerun after a fault in the test stand-in was corrected. In Firefox the home, account and complete files passed, 46 cases. The button was checked with the real Google frame in both themes.

Limits • The prompt was tested with a stand-in because it needs a browser with a signed-in Google account. There was no independent review.

Next • Founder tries the prompt, then the first administrator is set up.

# Tests • Every action and page

CRIC-46 • Candidate f12e142 on CRIC-45. New server cases check all 50 server actions against signed-out visitors, unrelated members and forged requests, and send broken data to them. New browser cases cover failure paths and open every page as a guest, player, organizer and administrator. docs/TEST_CASES.md lists every case.

Checks • Lint and build passed. 94 server cases passed. 96 browser cases passed in Chrome with the standard command. In Firefox 95 of 96 passed, with the same Chrome-only case as before. The first 17 new browser cases also passed three times in a row. Tests now reach 98 percent of server lines and 94 percent of screen statements.

Found • The standard browser command failed seven cases because most files shared one database. Each file now gets its own. Two product defects were found and fixed. An answer cut off halfway blanked the page, and a server that never answered left the opening screen from CRIC-45 in place. The lighter mode also skips the opening shot now, and the opening screen tells screen readers that it is loading.

Limits • Google sign-in was tested with a stand-in, not a real account. Safari, real phones, a real mail server and heavy traffic were not tested. There was no independent review.

Next • Founder review after the nine earlier pull requests.

# Home • Slow phones

CRIC-45 • Candidate 9509ee4 on CRIC-44. A sky, ground and panel show at once while the app downloads. Scripts and styles are sent compressed and the photo is sent as WebP. Devices with two or fewer cores, 2 GB of memory or less, a data saver setting or slow measured frames keep the full scene without motion or blur. Cloud tops are no longer cut. A small button on Home pauses the motion and remembers the choice.

Checks • Lint, build, 88 integration cases and 77 Chrome journeys passed. In Firefox 76 of 77 passed, with the same Chrome-only case as before. A simulated phone with a processor six times slower and a 1.6 Mbps network showed its first view after 1.0 second instead of 4.0. Home downloaded about 400 KB instead of 2,400 KB. After the pause button was added, the home, engagement, sign-in and integration suites ran again. An automatic review of the motion change led to the pause button and to resting as soon as the ground leaves view. There was no independent review.

Limits • These are simulations. No low-end phone was used. The hosting setup must also send the compressed files.

Next • Founder review after the eight earlier pull requests.

# Home • Gentle motion

CRIC-44 • Candidate f54b0f5 on CRIC-43. One six flies over the ground when Home opens, without changing the demo score. After that clouds drift, palms sway and fielders shift slowly. Stars twinkle in the dark theme. The auction figures step up as they scroll into view. Motion rests when the ground is out of view and is off for people who ask for less motion.

Checks • Lint, build, 88 integration cases and 75 Chrome journeys passed. Two Chrome journeys first failed under heavy load. One waited for scroll-linked motion to finish, which the test helper now ignores. The other ran out of time and passed when run again. In Firefox 74 of 75 passed, with the same Chrome-only case as before. Chrome held 60 frames a second. Motion on Home used about 36 percent of one core in Firefox without a graphics card, down from 55 percent in the first version. There was no independent review.

Limits • There is no on-page pause button. Safari, battery use and physical devices were not checked.

Next • Founder review after the seven earlier pull requests.

# Navigation • Glass after scrolling

CRIC-43 • Candidate 0300c7c on CRIC-42. At the top of every page the menu rests on the page without a pane. The glass fades in with the first scroll and leaves again at the top. The light glass is clearer than before, so page colors show through. The phone menu stays glass because content is always under it.

Checks • Lint, build, 88 integration cases and 74 Chrome journeys passed. In Firefox 73 of 74 passed, with the same Chrome-only case as before. Phone menu labels keep 4.5:1 contrast over pure black and white. There was no independent review.

Limits • Safari, physical devices and blur cost on older phones were not checked.

Next • Founder review after the six earlier pull requests.

# Home • Full ground and smaller type

CRIC-42 • Candidate 11234cc on CRIC-41. The cricket ground now fills the whole first screen and runs behind the scoring panel. It grows on tall and wide screens. Large type is smaller across the app. The Home headline on a 1366 pixel laptop went from 96 to about 60 pixels.

Checks • Lint, build, 88 integration cases and 74 Chrome journeys passed. In Firefox 73 of 74 passed, with the same Chrome-only case as before. A new test checks ground coverage and headline size on six screen sizes. There was no independent review.

Limits • Safari and physical devices were not checked.

Next • Founder review after the five earlier pull requests.

# Navigation • Glass bars

CRIC-41 • Candidate a4f0621 on CRIC-40. The top bar and the phone menu are rounded glass panes that float over the page and blur it. Light and dark themes have their own tint. The top bar is clearest over the sky on Home. People who ask their device for less transparency get a solid bar.

Checks • Lint, build and 88 integration cases passed. All 73 Chrome journeys passed, two after their tests were updated. One still expected the solid bar and the other stopped waiting before a slow save finished. In Firefox 72 of 73 passed, with the same Chrome-only case as before. A new check keeps phone menu labels at 4.5:1 contrast or better over pure black and white. There was no independent review.

Limits • Blur cost on older phones, Safari and physical devices were not measured.

Next • Founder review after the four earlier pull requests.

# Typeface • Google Sans Flex

CRIC-40 • Candidate 201cd86 on CRIC-39. Google Sans Flex replaces Inter and Barlow Condensed. The founder chose it from six fonts shown on the home and scoring screens, after rejecting Archivo. Text uses its normal width. Scores, prices, navigation and share images use a 68 percent width of the same font files.

Checks • Lint, build, 88 integration cases and 73 Chrome journeys passed. In Firefox 72 of 73 passed. The other uses Chrome-only controls, as before. Home, scoring, a live auction and a champion image were viewed at desktop or phone width. There was no independent review.

Next • Founder review after the three earlier pull requests.

# Integrated check • Registration to champions

CRIC-39 • Candidate e92b522 on CRIC-38. One browser journey uses four separate sessions. Guests register, the organizer approves them, teams bid in a hybrid auction and the squads become lineups. A match is scored offline, synced and corrected, then a final decides the champions. The test compares purses, standings, tournament totals, a linked player career, updates and the shared champion image, and checks that public responses carry no registration details. Tournaments without an auction and standalone matches keep their own journeys. A second test checks that main screens offer nothing outside the first version.

Fixed • If the session check failed and the network returned without a browser event, saved deliveries stayed on the device until the tab was reopened. The page now checks again every five seconds. An auction test that clicked faster than the repeat-tap guard allows now uses the keyboard.

Checks • Lint, contracts, build, 88 integration cases and 73 Chrome journeys passed. Three integration cases timed out when run beside fourteen browser suites, then all 88 passed twice alone. In Firefox 72 of the same 73 journeys passed. The other simulates pasting and typing with Chrome-only controls, so that behavior is unverified in Firefox.

Limits • This change had no separate independent review. Safari needs system packages that are not installed. Android, push, a real email provider, real Google sign-in, physical devices, screen readers, production load, the community pilot and deployment remain unverified.

Next • Founder review, then launch preparation led by the founder.

# M6 • Follows, updates and sharing

CRIC-38 • Candidate 6e1a97b on 78dbb74. Signed-in people follow tournaments, teams and public players. They get one update for each fixture, first ball, result, signing and finished auction, in the bell and on an Updates page with choices. A corrected result replaces the earlier message, and a reopened match withdraws it. Home and Matches show real fixtures from tournaments and refresh every 20 seconds. Demo content appears only in a demo session that has no real fixtures. Teams and Search use real names. Results, player of the match, auction signings, standings and champions can be saved as an image drawn on the device.

Checks • Lint, contracts, build, 88 integration cases and 70 Chrome journeys passed. The six new journeys also passed in Firefox. The version 7 to 8 upgrade, a repeat run, rollback and reapplication kept existing rows. Email was tested against a local SMTP server only. Independent QA scored six matches while followers changed their choices and two mail workers ran, with no deadlock or duplicate. QA reported fourteen issues, one of them high: a withdrawn result reached people it should not and could stay out of date. All were fixed and checked by CTO-01 without a second independent review. A warm feed request over 400 finished matches fell from about 95 ms to 19 ms.

Limits • Email stays off until the operator sets a mail server. No real provider has delivered a message. There is no Android app, so there is no push. The first feed request after a restart took about 550 ms with that data. Quick matches outside a tournament are not listed. Champions need exactly one decided knockout match named Final. Safari, physical devices, screen readers and a real phone share sheet remain unverified.

Next • Founder review. Merge the statistics pull request first.

# M5 • Statistics, analysis and awards

CRIC-37 • Candidate e02f81c on 27d798c from b71109f. Finished and live scorecards have an Analysis view with score by over, runs per over, partnerships, shot directions, projection and required rate. Scorers can add a fielder and a shot direction, and a basic ball still takes one tap. Tournaments have leaders and awards. Each finished match recommends a player of the match, and the owner or organizer can choose another. A signed-in player can share a player code, so matches linked before the first ball count in their career figures with competition, season and format filters. Everything is replayed from accepted deliveries, so a correction changes the figures without a separate update.

Checks • Lint, contracts, build, 74 integration cases and 64 Chrome journeys passed. The version 6 to 7 upgrade, a repeat run, rollback and reapplication kept existing rows in a disposable database. Independent QA compared 6,000 generated matches with separate sums over the replayed deliveries and found no difference, then checked four by hand. The sums share the product's replay. QA found no authorization or privacy defect and reported fourteen issues. Thirteen were fixed and checked by CTO-01 without a second independent review. The fourteenth is the season rule below.

Limits • Matches played before this change have no fielder or shot data and nothing is guessed for them. Accounts cannot be linked after the first ball and existing guests are not merged. A season is the calendar year in UTC, so a match just after midnight on 1 January in India files under the previous season. Individual deliveries in the charts have no keyboard equivalent. The over table covers over totals. Long 50-over matches, physical devices, screen readers and other browser engines remain unverified.

Next • Founder review and merge. Engagement continues on a stacked branch.

# Home redesign

CRIC-36 • Local candidate cdb4951 from 64b1065. Home opens on a drawn neighbourhood ground, afternoon in the light theme and floodlit in the dark theme. Visitors can play a 21 from 12 chase with undo and replay. It runs in the page and saves nothing. Below it are labelled demo matches and standings, open tournaments from the API with loading, failure and empty states, and an auction section. API, access, bidding and match scoring are unchanged. Navigation is clear over the Home sky, then navy after scrolling and on other pages. Dialogs, menus, notifications, tooltips and toasts share one scoreboard style. CRIC-35 merged in PR 12. Run `pnpm demo`.

Checks • Lint, build, 59 integration cases and 59 Chrome journeys passed, seven of them new for Home and navigation. Axe reported no tagged violations on 51 views. Independent QA found no scoring errors or blockers and reported ten defects: text over the hedge on very wide screens or with large text, a weak focus ring, forced colors, score wrapping, silent wickets, tournament loading states, an organizer link, end-of-match wording, load shift and small phones. Nine were fixed and checked by CTO-01 without a second independent review. The tenth is partly fixed. A second QA review of navigation and popups found seven more, including Home covering connection notices and bid buttons stacking at 320px. All were fixed and checked by CTO-01 without another independent review. Axe also passed on 33 captured popups at three sizes.

Limits • At 360×640 and smaller the ground is off screen while the whole keypad is visible. Load layout shift on Home at 1280px is 0.17 against 0.06 on Matches. Text typed while a first player profile is still saving is lost when the save completes. This was reproduced on 64b1065 and is not fixed here. Real matches do not appear on Home yet. Physical devices, screen readers and other browser engines remain unverified.

Next • Founder review. No push, deployment or M5.

# M1 to M4 • Premium website pass

CRIC-35 • Local candidate 7859d35. Tournaments and auctions are searchable card directories with filters that survive Back. Tournament pages open on a matchday header with fixtures, standings, teams and players in columns. Scorecards, matches, teams, registration, quick match, settings, account, guests and administration share one card surface, sticky header and footer. No API, access, bidding or scoring rules changed. Run `pnpm demo`.

Checks • Lint, contracts, build, 59 integration cases and 52 Chrome journeys passed. A new journey covers directory search, filters and Back. Auction rooms and the projector match the CRIC-34 layout element by element in five views at three sizes. Axe reported no tagged violations on 51 views. 18 routes at 1280px and 390px and 17 views at 320px had no sideways overflow. Independent Design and QA found no functional break or private data exposure across M1 to M4. Their new defects were fixed and checked by CTO-01, without a second independent review.

Limits • A rejected bid message in the auction room stays until dismissed, even after the next player starts. This predates the change. Admin tab labels wrap at 320px with 125% text. Home, matches and teams still show labelled demo data. QA did not exercise admin suspension, role changes, photo upload or offline scoring by hand. Real Google sign-in, physical devices, screen readers, other browser engines and production load remain unverified.

Accepted • The founder accepted the CRIC-34 and CRIC-35 redesigns on 2026-12-25 and requested a pull request covering CRIC-32 to CRIC-35. Unverified behavior above stays open.

Next • Founder review and merge. No deployment or M5.

# M4 • Auction redesign

CRIC-34 • Local candidate d9218a3 from bc34cd9. The projector shows the player, leading franchise and price together above a purse strip, then closes with top purchases, spend, unsold count and each team's players. Auctioneers see bid history, floor bidding and Close lot together at 1280×720. Owners get one bid action with purse and balance on a phone. API, bidding rules and lineup confirmation are unchanged. Run `pnpm demo` and open `/auction`.

Checks • Lint, contracts, build, 59 integration cases, 41 core Chrome journeys and 10 auction journeys passed. Independent Design, Testing and QA reproduced and retested defects across three rounds. Fixed a covered bid button on short phones, a double tap that left the room, an offline banner that displaced the projector and a recap overflow with 12 teams. Review also caught and removed an amount reset that could extend a partly typed bid. Eight simultaneous bid rounds each committed one bid and eight close races kept exact budgets. Axe scans reported no tagged violations on 17 screens before the final small fixes. The last fixes to the floor team select, increments list and amount focus passed the automated suites without another independent review.

Limits • At 320px with 125% text the owner scrolls to the bid button. Twelve-team recaps shorten squads to one line. Very long names shorten beside nine-digit prices. Repeated taps more than 500 ms apart count as separate actions. No sponsor artwork, team crests or player statistics exist in the data, so none are shown. Physical phones, a venue projector, screen readers, other browser engines and production load remain unverified.

Accepted • Founder accepted this redesign on 2026-12-25 with CRIC-35.

# M4 • Auction lineup correction

CRIC-33 • Local candidate a78e21c from 574748b. The earlier implementation scheduled both sides with registration names after the auction. New fixtures now use ordered tournament entry IDs validated against sales and retentions. The server checks the reviewed names and preserves the confirmed snapshot through scoring and replay. Run `pnpm demo`, sign in as the verified organizer and open Schedule fixture in a completed auction tournament. The first 15 players per side start selected in acquisition order. Bench or reorder before confirming both sides. The match engine requires 2–15 distinct display names per team.

Checks • Lint, contract generation, build and 59 integration cases passed. Of 21 auction tests, seven were added for three bidding modes and four fixture scenarios. The browser run passed 41 existing core journeys and two auction journeys including one new end-to-end test of seven deliveries and a reloaded public scorecard. The V5 to V6 upgrade, repeat migration, M4 rollback and reapplication preserved a pre-existing fixture in a disposable database. Independent QA checked six API process restarts across physical, online and hybrid modes, a lost fixture acknowledgment and a concurrent guest rename. The stale review returned 409 with no new fixture. A refreshed confirmation and later replay preserved the intended names.

Interaction • Independent Design reviewed both themes at 320, 360, 390, 768, 1280 and 1440px. Touch, keyboard, reduced motion, short squad guidance, order and focus recovery passed. Four scoped axe scans reported no tagged violations. At 320px with enlarged text, scroll or Tab to reach confirmation. Eight review openings in local Chrome 156 at 390px took 23–32 ms from click to the second animation frame callback with no observed long tasks or layout shifts.

Next • Founder review. Scheduling waits for a started auction to finish. Fixture creation without an auction is unchanged. Existing cards remain frozen, including any incorrect fixtures made on an earlier build. No automatic squad supplementation. Physical devices, screen readers, other engines, database process crashes and production load remain unverified. Prior auction policy and presentation decisions and the independent hover follow-up remain open. No merge, publication, deployment or M5.

# M4 • Local auction review

CRIC-32 • Candidate 0d8c43a on the M3 PR head 9192ea5. Run `pnpm demo` and open `/auction`. Use separate browser profiles for each demo role. The organizer creates a room from approved entries, assigns roles and can retain players. A conductor presents and closes lots. Owners and floor operators bid according to mode. Projector reads use public state.

Verification • Lint, generated contracts, build, PostgreSQL migration and rollback, 52 integration checks including 14 auction cases and 42 Chrome journeys passed. The first shared browser fixture affected two M1 checks. The runner now uses separate disposable databases for the 41 existing journeys and the auction journey. Independent QA reproduced a delayed invite replacing a newer owner. The fixed request returns 409 and the new owner can still bid. Replayed bids and simultaneous closes produce one committed action. A failed debit rolls back settlement. QA also checked offline revocation, budget errors, an unsold recall and live photo permission changes.

Review • Independent Design checked both themes. At 360×740 the owner can bid above navigation. At 1280×800 the auctioneer can close without scrolling. Closing at 1280×720 needs scrolling. Live and sold projectors fit 1280×720 and 1920×1080 with the four-team fixture. Two samples of ten sequential local snapshot requests took 20–58 ms per request. On local Chrome 156 at 390px, eight bid confirmation openings took 21–42 ms from click to the second animation frame callback with no observed layout shifts or long tasks. Visible rooms poll every 1.5 seconds. Long histories, production concurrency, physical devices, screen readers and other engines remain unverified.

Next • Founder review of the working journey and provisional rules in the HTTP guide. No automatic closure, reserved purse, sponsor artwork, team logos or historical player statistics. Auction allocations are shown as squads in this room. No automatic replacement of existing fixture rosters. M3 merge and final independent hover review remain separate. No publishing, deployment or milestone advancement.

# M3 pull request requested • M4 authorized

CRIC-31 • PR #10 merged at a405e47. Recovered the interrupted CRIC-30 hover changes and verified lint, contracts, type checks, 38 integration cases and 41 Chrome journeys including the pointer regression. Final independent hover review remains unconfirmed. Tournament policy choices, short-screen zoom, physical devices, assistive technology and live Google verification remain open. Founder controls the M3 merge.

CRIC-32 • Begin local auction work on a separate branch from the M3 candidate. Verify owner authorization, simultaneous bids, budget limits, duplicate requests, sale finalization and reconnects.

# M3 • Tournament team options

CRIC-29 • Team registration uses a centered three-dot player button with an accessible name. Quick Match keeps Actions. Lint, build and seven targeted Chrome journeys passed. Verify the visual change in Team entry. Physical touch and screen readers remain unverified.

# M2 and M3 • Roster presentation review

CRIC-28 • Local candidate 19f3b7f from 79b22ea. Both entry flows group players with separators, expose labelled Actions controls, move role labels below names where needed and separate the count, Add player, Save squad and primary submission. The saved squad picker appears in the team heading only when squads exist. APIs, database and scoring rules are unchanged.

Verification • Lint, 38 integration cases and 40 Chrome journeys passed. Testing added keyboard, touch, target size and delayed response regressions. Design compared both flows in both themes at 320, 360, 390, 768, 1280 and 1440px and checked enlarged text and short viewports. QA reproduced hidden rows in 6 of 22 fresh sign-ins on 1deb5fd and 0 of 22 on 19f3b7f after removing inline size containment. The delayed picker no longer shifted the active field. All 16 mobile journeys passed. Four focused axe scans reported no tagged violations. Fourteen Enter presses took 15–39 ms to the second animation callback on local Chrome. Timing is a sample only.

Handoff • Private comparisons cover 60 captures and eight clips. Physical devices, native keyboards, screen readers and other browser engines remain unverified. Next action is local visual review. M3 acceptance is pending and M4 has not started.

# M2 and M3 • Individual player entry

CRIC-27 • Local candidate 9c12411 on 75e95cf. Quick setup, saved squads and tournament team registration use numbered player controls. Keep punctuation within names, retain captain and bench choices during edits and present the submitted order to the organizer. Confirm before replacing edited squads. A closed event keeps an in-page registration draft for reopening. The original API and schema remain unchanged.

Checks • Lint, 38 integration cases and 38 Chrome journeys passed. Testing independently exercised 19 M2 and M3 journeys on acc90ef, repeated four squad journeys on 2d9b1ea and verified composition on 9c12411. QA verified registration recovery, historical lineups and photo permission changes on acc90ef, then confirmed replacement and cancellation on 2d9b1ea. Design reviewed both themes across six widths, retested replacement and verified final compact toolbar and guest copy fixes on 464a75d. Chrome played eight private comparison recordings. Four targeted axe scans of open player actions in both themes found no tagged violations. Fourteen local Enter key events took 10–43 ms to the second animation callback at 390px. This sample does not establish hardware performance.

Limits • Undo covers the last removal while capacity remains. Unsubmitted registration data survives an in-page refresh only while the form stays mounted. Bench selection belongs to the current match. Physical devices, native input methods, screen readers, other browser engines and real Google login remain unverified. Competition rules below remain proposals. Next action is founder review of these local changes. M3 remains pending. No publication or M4.

# M3 • Local tournament review pending

CRIC-26 • Candidate e557478 on the founder-authorized M2 stack. An organizer or admin can publish an event to the local directory, share an account-free registration link, review individual and team entries, and manage an approved guest’s private photo. An approved team enters the fixture picker. Manual fixtures feed Quick Cricket scoring, public scorecards and stage standings. Current organizer authority controls fixture management. Revoking that role removes creator access. The local migration is additive. M3 rollback and reapplication were exercised on a disposable database.

Evidence • Contract generation, type checking, 38 integration cases including six M3 API and two standings cases, and 35 Chrome journeys including four M3 and twelve Quick Cricket journeys passed. A separate disposable API exercise scheduled seven fixtures across all five formats. Testing exercised the signed-out submission, permission, guest photo and scoring journeys. QA verified reconnect after closure and a single persisted entry on e557478. Design inspected 36 light and dark views across six widths on 979ccbc and retested validation, mobile feedback and navigation on 64cd23a. QA measured 44px recovery actions with a 12px gap on the final candidate. Two targeted mobile Chrome axe scans found no tagged violations. Single local samples from navigation to title were 403ms for the tournament and 268ms for registration.

Outstanding decisions • Confirm one email per kind per event, rejection and re-entry policy, the proposed two/one/zero points, NRR and wins ordering, no-result handling and qualification. Custom competitions currently combine manually labeled stages and knockout fixtures. There is no automatic advancement or independent points editor. Unconfirmed submission recovery lasts only for the open page. The shared shell overflowed with CSS zoom doubled inside a 320px viewport. Physical devices, screen readers, additional browser engines and live Google verification remain open. Founder acceptance and the M2 merge are pending. No M4 work.

# M2 accepted with follow-ups • M3 authorized

CRIC-25 • Founder accepted the reviewed Quick Cricket candidate and authorized the M2 pull request and M3 start. The CRIC-24 results below cover the implementation. Local attribution, private-path, secret and whitespace checks passed. Founder merge pending. Track configurable retirement return, Super Over lineup selection and repeat tie-breaks separately. Powerplays remain visual markers. Carry forward physical device, assistive technology, cross-browser and live Google verification.

# M2 • Local rules and squad review pending

CRIC-24 • Candidate c8301f8. Completed runs stop at the target. The original value remains in history so a later target edit recalculates figures. Creator-owned saved squads use additive schema version 3. Match lineups are independent snapshots. Quick Cricket supports captain labels, retirement at a run threshold, one-tip catches, marked powerplay ranges and a single Super Over pair. Stalled score reads time out after eight seconds.

Verification • Lint and contract checks passed. The final suite passed 30 integration cases including 24 Quick Cricket cases, of which 12 are pure engine tests. Chrome passed 31 journeys including 12 Quick Cricket journeys. Testing verified strike changes across overs and both lineup journeys. QA repeated five journeys on 4c5833a including public score recovery, boundary figures and correction history. Design inspected 60 views on bc11f86, retested mobile issues on 4c5833a and both delayed squad interactions on c8301f8. CTO repeated an offline Chrome process restart with exactly one delivery after reconnect, corrected an overthrow and verified the public Super Over result on c8301f8.

Founder review • Confirm the proposed local conventions for retirement without return, batting order and a tied Super Over. Powerplays mark overs without enforcing field positions. Captain labels do not grant privileges. Keep registration-linked squads, event role assignments, fixtures and standings separate from standalone matches. Physical device, screen reader, other browser engines and M1 live Google verification remain open. No milestone advancement.

# M2 • Quick Cricket corrections awaiting founder review

CRIC-23 • Local candidate 14df300 on cfd036b. Winning penalties reject subsequent runs, including invalid target corrections. Previously stored entries remain auditable and invalid offline drafts pause for review. A dismissal at the innings limit no longer introduces an unused batter. Setup stays in place as saved matches load. Both scores precede the final tables.

Testing verified four targeted Chrome regressions independently. QA repeated nine scenarios through 18 reloaded scorer and spectator views. Design checked 48 views on ae426d8 and retested touch, offline clearance, copy feedback, failed creation and long names on 14df300. CTO verified a full offline Chrome restart and exactly one stored delivery after reconnect. On 320 × 568 the wicket key cleared navigation by 6.8 CSS pixels with short names. Four targeted axe checks reported no violations. Eleven emulated scoring taps measured 28–32 ms from click to second animation callback. No physical device, screen reader or comparative frame profile was verified.

Final checks • Lint, 17 integration tests including 11 Quick Cricket cases, and 29 Chrome journeys including 10 Quick Cricket cases passed. Keep M1 live Google verification open. Founder decision needed on ordinary runs beyond the winning run and how to represent overthrows separately from boundaries. CTO to resolve that rule before recommending acceptance. No milestone change.

# M2 • Independent review, acceptance pending

CRIC-22 • Reviewed 2e309b9. All 13 integration tests and 22 baseline Chrome journeys passed, including three Quick Cricket journeys. The expanded six Quick Cricket journeys passed separately with disposable fixtures. Checks included a lost response, revoked offline scorer, corrected target and individual figures, and dialog focus in both themes across six widths. QA reproduced excessive runs after a winning penalty and inaccurate unused batter status on a final-ball dismissal. Design identified compact copy feedback, final score hierarchy and setup layout issues. CTO to fix and coordinate independent retesting per WEB-REVIEW.md. Physical touch, screen readers and full browser restart were not independently verified in this pass.

# M2 • Clean URLs available locally

CRIC-21 • Website navigation and scorecard sharing use clean paths. Existing app bookmarks are converted on opening. Lint, build and all 22 Chrome journeys passed, including Back and Forward, draft protection, legacy scorecards, copied links and offline scoring recovery. Checked the local demo on port 5173. Review Quick Cricket at /quick next. Other browser engines and future hosting rewrites remain unverified.

# M2 • Quick Cricket local review

CRIC-20 • Founder merged PR #9. The feature branch fast-forwarded from 6c7f13c to 5dfc285 before integration. The first [local match journey](QUICK-CRICKET.md) covers guest teams, scoring, code-based assignment, correction history, offline recovery and an anonymous scorecard. PostgreSQL constraints, 13 integration cases and 21 Chrome journeys passed, including conflict handling and permission revocation. A separate restart check recovered a pending score after closing Chrome and verified one accepted delivery after reconnect. Remaining work includes more local rules, reusable squads and broader device verification. M1 live Google authentication, physical devices and screen readers remain unverified.

# M1 merge requested • M2 authorized

Founder requested integration of the full M1 web and API candidate through 7522926 and the start of M2 Quick Cricket. The five earlier PRs passed GitHub checks but omit the last five commits. Use one cumulative PR and a founder merge commit. Local attribution, secret and setup checks passed. Live Google sign-in, physical devices and assistive technology remain unverified. Start M2 on a separate feature branch and reconcile with main after merge.

# M1.1 • Stage A candidate awaiting founder evaluation

CRIC-18 match colors • Compared two palettes and scoped the update to fixture lists. Chrome checks covered both themes, all three filters and eight viewport widths. Checked the live badge contrast manually. Founder evaluation pending.

CRIC-18 follow-up • Refined the header sign-in link in both themes with a 44px target. Removed the route-wide focus outline. Local Chrome checks covered keyboard navigation between Teams, Matches and Tournaments, visible search focus, sign-in by keyboard and emulated touch, and widths from 320 to 1440px. Founder review pending.

CRIC-18 • Retained fd1e3df and inspected the running web experience. Reworked action groups, notifications, scrollable overlays and score alignment. Added player draft protection and corrected cancelled history navigation. Independent Chrome retests covered failure recovery, short-screen focus and the 320px toolbar with enlarged text. Local browser journeys, selected accessibility scans, type checks and the two-theme inventory across eight widths passed. Paired recordings and comparison notes remain private. Physical devices, assistive technology and other browser engines remain unverified. Founder review is next. No publication, merge or further rollout.

# M1.1 • Interaction candidate pending founder review

CRIC-17 • Compared rendered controls and refined web hover, focus, typography and press behavior. Corrected tournament contrast and motion during pending saves. Chrome passed 15 journeys and 110 layout cases. Type and contract checks passed. Review the local component studio and recordings next. Physical devices and other engines remain unverified. Publication and Stage B remain on hold.

# M1.1 • Mobile refinement awaiting founder review

CRIC-16 • Preserved b4767c8 and compared three mobile appearance patterns. Selected the anchored list. Measured 54px header and 58px footer with 44px appearance actions. Frontend and QA checked five mobile widths and desktop. Fixed short-screen sheet dismissal. All 13 Chrome journeys and type checks passed. Private comparisons and two recordings verified. Physical safe areas and screen readers remain unverified. Hold publication and Stage B for founder review.

# M1.1 • Stage A awaiting founder evaluation

CRIC-16 • Component studio and first product views available in the local demo. Preserved CRIC-15 at 61fdd63. Chrome passed 13 journeys and the 110-view matrix. Independent QA retested material findings. The private review includes comparisons, timing and eight recordings. See [local instructions](WEB-REVIEW.md). Live Google, physical devices, other browser engines and assistive technology remain unverified. Await direction approval before Stage B. M1 remains unaccepted.

# M1.1 • Frontend review pending

CRIC-15 • Refined matchday, sign-in, appearance, player and guest views. Chrome passed 11 journeys and 110 responsive cases across two themes. Reviewed representative screens and corrected contrast loss during theme changes. Type and contract checks passed. Next, founder review of the local demo. Live Google, physical devices and assistive technology remain unverified. M2 remains on hold.

# M1.1 • Interaction review pending

CRIC-14 • Implemented accessible appearance selection, shared motion, submission feedback, form and photo recovery. Six API tests and ten Chrome journeys passed. Repeated 110 responsive captures with identical full-page images and kept four clips private. Independent QA flagged reverse Tab dismissal, now covered in Chrome. Live Google, assistive technology, physical device and OS picker checks remain open. Next, founder review using the [four review criteria](WEB-REVIEW.md). M1 remains unaccepted.

# M1.1 • Founder review pending

CRIC-13 • Updated the web design system and responsive screens. Six API tests and six Chrome journeys passed. Repeated all 110 full-length views with identical images. Design and QA retested their findings. Live Google credentials, physical device and assistive technology checks remain open. See [web review gates](WEB-REVIEW.md). M1 awaits founder acceptance.

# M1 • Local website and API

CRIC-12 • Local PostgreSQL, API, browser and shared contracts integrated. Six integration tests and three browser journeys passed. Independent QA cleared the cross-tab logout regression. Google verification is simulated in tests. Next, verify an authorized real Google login and complete founder review. No deployment.

## Phase 0 • Organization
PR #1 merged at cd7a9fc. PR #2 merged at 0f9987e. The concurrent setup thread remains open despite the conflict guard and regression test. Both original checks passed but Sourcery flagged four issues. CRIC-2 separates base-controlled attribution from proposed validation and guards setup on unborn main and competing publications.

Fresh session discovered AGENTS.md and all nine specialist roles. Local profiles match team/agents and hooks are configured. Offline checks cover attribution, selected secrets, push restrictions and setup with a simulated origin.

Proposed validation passed at e91a70e on PR #2. Sourcery reported no blocking security issues on that revision. Founder controls merges. Main has no protection. PR #3 merged, trusted validation remains unverified. Confirm enforcement with the founder. Phase 1 remains a read-only review of nanipinninti/Auction with no parity assumed.
