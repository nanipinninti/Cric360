// The website's own rules, wording and types. Both read the same files.
export * from "../../../packages/contracts/src/quick.ts";
export * from "../../../packages/contracts/src/chase.ts";
export * from "../../../packages/contracts/src/journal.ts";
export {
  arrivals,
  boardKicker,
  boardText,
  describe,
  dial,
  extras,
  inningsDetail,
  legal,
  onStrike,
  overs,
  rate,
  shotNames,
  inShort,
  token,
  heldBack,
  wickets,
} from "../../../packages/contracts/src/scorecard.ts";
export {
  display,
  number,
  type Franchise,
  pts,
  stage,
  teamFor,
  totals,
} from "../../../packages/contracts/src/auctionDisplay.ts";
export {
  crests,
  hue,
  initials,
} from "../../../packages/contracts/src/identity.ts";
export {
  decidedFinal,
  finalBlock,
  finalLabel,
  stageOf,
  description,
  formats,
  labels,
  leaderNames,
  leadersOf,
  length,
  nowSeen,
  matchSeen,
  placesOf,
  plainName,
  squadList,
} from "../../../packages/contracts/src/tournament.ts";
export * from "../../../packages/contracts/src/auctionDesk.ts";
export * from "../../../packages/contracts/src/sets.ts";
export type {
  AuctionCommand,
  AuctionReceipt,
  Mode,
  Room,
} from "../../../packages/contracts/src/auction.ts";
export type {
  Feed,
  FeedMatch,
  Followed,
  FollowKind,
  Inbox,
  NoticeSettings,
  SearchResult,
} from "../../../packages/contracts/src/engage.ts";
export * from "../../../packages/contracts/src/figures.ts";
export * from "../../../packages/contracts/src/picture.ts";
export {
  analyse,
  matchLines,
  type AwardKind,
  type AwardVersion,
  type Career,
  type InningsAnalysis,
  type MatchAward,
  type MatchPlayer,
  type PlayerTotal,
  type TournamentStats,
} from "../../../packages/contracts/src/stats.ts";
export type {
  Acquisition,
  Entry,
  Fixture,
  Leaders,
  Lineups,
  Person,
  SquadPlayer,
  Summary,
  Tournament,
} from "../../../packages/contracts/src/tournament.ts";
export * from "../../../packages/contracts/src/roster.ts";
export * from "../../../packages/contracts/src/desk.ts";
export { publicLine, styles } from "../../../packages/contracts/src/profile.ts";
import type { components } from "../../../packages/contracts/src/index.ts";
export type Session = components["schemas"]["Session"];
export type Me = components["schemas"]["Me"];
export type Profile = components["schemas"]["Profile"];
export type Admin = components["schemas"]["Admin"];
export type Guest = components["schemas"]["Guest"];
export type PublicProfile = components["schemas"]["PublicProfile"];
// The events someone may add guests to.
export const managedEvents = (me: Me, admin: boolean) =>
  me.events.filter(
    (e) =>
      admin ||
      me.roles.some((r) => r.eventId === e.id && r.role === "organizer"),
  );
