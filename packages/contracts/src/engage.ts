export const followKinds = ["event", "team", "player"] as const;
export type FollowKind = (typeof followKinds)[number];
export type Followed = {
  kind: FollowKind;
  id: string;
  name: string;
  // The tournament a team belongs to. Null for tournaments and players.
  detail: string | null;
  path: string;
};
export type NoticeKind = "match" | "auction" | "account";
export type Notice = {
  id: string;
  kind: NoticeKind;
  title: string;
  body: string;
  path: string;
  createdAt: string;
  read: boolean;
};
export type Inbox = { unread: number; items: Notice[] };
export type NoticeSettings = {
  matches: boolean;
  auctions: boolean;
  email: boolean;
  // False until the operator configures a mail server.
  emailAvailable: boolean;
};
export type FeedSide = {
  id: string;
  name: string;
  logoUrl: string | null;
  runs: number | null;
  wickets: number;
  overs: string;
};
export type FeedMatch = {
  id: string;
  eventId: string;
  event: string;
  stage: string;
  startsAt: string;
  // Paused: unfinished, with no ball in the last six hours.
  status: "upcoming" | "live" | "paused" | "finished";
  result: string;
  sides: [FeedSide, FeedSide];
};
export type Feed = {
  live: FeedMatch[];
  upcoming: FeedMatch[];
  recent: FeedMatch[];
  // Matches from anything this account follows. Empty when signed out.
  following: FeedMatch[];
};
export type SearchResult = {
  tournaments: {
    id: string;
    name: string;
    open: boolean;
    logoUrl: string | null;
  }[];
  teams: {
    id: string;
    name: string;
    eventId: string;
    event: string;
    logoUrl: string | null;
  }[];
  players: { id: string; name: string; detail: string }[];
};
