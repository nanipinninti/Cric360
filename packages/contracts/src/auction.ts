// Integer points. IDs of teams and players are approved tournament entry IDs.
export type Mode = "hybrid" | "physical" | "online";
export type Band = { from: number; step: number };
export type Settings = {
  mode: Mode;
  budget: number;
  base: number;
  bands: Band[];
  retention: boolean;
};
// Without a price of its own a set opens at the auction's.
export type AuctionSet = { name: string; base: number | null };
export type LotPlayer = {
  id: string;
  name: string;
  photoUrl: string | null;
  // How they play. The category is the set they are auctioned in.
  playingRole?: string | null;
  category: string;
  status: "available" | "live" | "sold" | "unsold" | "retained";
  teamId: string | null;
  price: number | null;
};
export type Room = {
  id: string;
  name: string;
  version: number;
  settings: Settings | null;
  finished: boolean;
  manager: boolean;
  conductor: boolean;
  ownerTeamId: string | null;
  teams: {
    id: string;
    name: string;
    remaining: number;
    logoUrl: string | null;
  }[];
  players: LotPlayer[];
  // In the order of the auction. A copy saved on a phone earlier has none.
  sets?: AuctionSet[];
  live: null | {
    playerId: string;
    amount: number;
    teamId: string | null;
    next: number;
  };
  // Newest first. Exclude actor identity, invitations and credentials.
  history: {
    version: number;
    // Bids taken back are left out. "correct" comes with the bid it made.
    action:
      | "present"
      | "bid"
      | "sold"
      | "unsold"
      | "retain"
      | "finish"
      | "undo"
      | "correct"
      | "assign"
      | "release";
    playerId: string | null;
    teamId: string | null;
    amount: number | null;
  }[];
  // Manager only. Approved players who are not in this auction yet.
  waiting: {
    id: string;
    name: string;
    photoUrl?: string | null;
    playingRole?: string | null;
  }[];
  // Manager only. Null team represents the auctioneer.
  access: {
    id: string;
    teamId: string | null;
    name: string | null;
    expiresAt: string | null;
  }[];
};
export type AuctionCommand =
  | ({
      action: "setup";
      categories: { playerId: string; category: string }[];
    } & Settings)
  | {
      action: "invite" | "revoke";
      expectedVersion: number;
      teamId: string | null;
      // The assignment on the sender's screen, or null for none.
      seen?: string | null;
    }
  | { action: "claim"; code: string }
  | { action: "present"; version: number; playerId: string }
  | {
      action: "bid";
      version: number;
      playerId: string;
      teamId: string;
      amount: number;
      floor: boolean;
    }
  | { action: "close"; version: number; playerId: string }
  | {
      action: "retain";
      version: number;
      teamId: string;
      playerId: string;
      amount: number;
    }
  | { action: "finish"; version: number }
  // The auctioneer takes back the last bid, or replaces it. It may go down.
  | { action: "undo"; version: number; playerId: string }
  | {
      action: "correct";
      version: number;
      playerId: string;
      teamId: string;
      amount: number;
    }
  // The organizer adds players while the auction runs. It never interrupts a
  // bid, so it carries no version.
  | { action: "add"; players: string[]; category?: string }
  // Sets change without a version too, so they never refuse a bid. `seen` is
  // what the sender had on the screen.
  | { action: "add_set"; name: string }
  | {
      action: "edit_set";
      set: string;
      name?: string;
      base?: number | null;
      seen?: { base: number | null };
    }
  | { action: "delete_set"; set: string; seen?: number }
  | { action: "order_sets"; order: string[]; seen?: string[] }
  // Also brings approved players into the auction. Those in `remove` have no
  // set afterwards.
  | {
      action: "fill_set";
      set: string;
      add: string[];
      remove: string[];
      seen?: Record<string, string | null>;
    }
  // Puts a player into a team for a price, moves them, or with no team takes
  // them back. Also after the auction.
  | {
      action: "assign";
      version: number;
      playerId: string;
      teamId: string | null;
      amount: number;
    };
export type AuctionReceipt = { version: number; code?: string };
// Jump bids are equivalent to pressing the increment button repeatedly.
// Traverse bands, not individual points, even for the largest purse.
export function isValidBid(settings: Settings, price: number, amount: number) {
  for (const [i, band] of settings.bands.entries()) {
    const until = settings.bands[i + 1]?.from ?? Infinity;
    if (price >= until) continue;
    if (amount < until)
      return amount >= price && (amount - price) % band.step === 0;
    price += Math.ceil((until - price) / band.step) * band.step;
  }
  return false;
}
// The last bid a purse allows, because the increments can step over the rest.
export function highestBid(settings: Settings, price: number, purse: number) {
  if (price > purse) return null;
  let best = price;
  for (const [i, band] of settings.bands.entries()) {
    const until = settings.bands[i + 1]?.from ?? Infinity;
    if (price >= until) continue;
    const last = Math.min(purse, until - 1);
    best = price + Math.floor((last - price) / band.step) * band.step;
    price = best + band.step;
    if (price > purse) break;
  }
  return best;
}
