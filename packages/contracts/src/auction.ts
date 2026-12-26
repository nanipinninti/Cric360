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
export type LotPlayer = {
  id: string;
  name: string;
  photoUrl: string | null;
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
  waiting: { id: string; name: string }[];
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
