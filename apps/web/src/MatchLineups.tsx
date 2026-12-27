import { useState } from "react";
import type {
  Lineups,
  Tournament,
} from "../../../packages/contracts/src/tournament";
import { matchSeen } from "../../../packages/contracts/src/tournament";
import {
  lineupNames,
  playable,
  sides,
  squadOf,
  stillIn,
} from "../../../packages/contracts/src/desk";
import { FixtureLineup } from "./FixtureLineup";
import { useSubmit } from "./submit";
import { Actions, Button, Dialog, Notice } from "./ui";

export function MatchLineups({
  t,
  f,
  csrf,
  refresh,
  close,
}: {
  t: Tournament;
  f: Tournament["fixtures"][number];
  csrf: string;
  refresh: () => void;
  close: () => void;
}) {
  const { submit, error, busy, fail, clash } = useSubmit(csrf);
  const [seen] = useState(() => matchSeen(f));
  const name = (id: string) =>
    t.teams.find((team) => team.id === id)?.name ?? "";
  const members = (side: keyof Lineups) => squadOf(t, f[side]);
  // Whoever left a team is dropped, everyone else keeps the place.
  const [chosen, order] = useState<Lineups>(() => {
    const kept = (side: keyof Lineups) =>
      stillIn(t, f[side], f.lineups?.[side] ?? []);
    return { home: kept("home"), away: kept("away") };
  });
  // Someone may leave a team while this is open.
  const now = (side: keyof Lineups) => stillIn(t, f[side], chosen[side]);
  const orders: Lineups = { home: now("home"), away: now("away") };
  const names = (side: keyof Lineups) => lineupNames(t, f[side], orders[side]);
  const valid = !t.auction || sides.every((side) => playable(names(side)));
  return (
    <Dialog
      title="Change lineups"
      eyebrow={name(f.home) + " v " + name(f.away)}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid || f.started) return;
          void submit(
            "/tournaments/" + t.id + "/fixtures/" + f.quickId + "/lineups",
            t.auction
              ? {
                  lineups: orders,
                  reviewedNames: { home: names("home"), away: names("away") },
                  seen,
                }
              : {},
            () => {
              close();
              refresh();
            },
            refresh,
          );
        }}
      >
        <p>
          Only this match changes. Lineups are fixed once the first ball is
          recorded.
        </p>
        {sides.map((side) =>
          t.auction ? (
            <FixtureLineup
              key={side}
              name={name(f[side])}
              squad={members(side)}
              order={orders[side]}
              change={(next) => {
                fail("");
                order({ ...orders, [side]: next });
              }}
            />
          ) : (
            <section className="fixture-review" key={side}>
              <strong>{name(f[side])}</strong>
              <ol>
                {t.entries
                  .find((e) => e.id === f[side])
                  ?.players.map((player) => (
                    <li key={player}>{player}</li>
                  ))}
              </ol>
            </section>
          ),
        )}
        {!t.auction && (
          <p>
            These are the current team lists. Edit them under Players and teams.
          </p>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <Actions>
          <Button type="button" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button tone="primary" disabled={busy || !valid || f.started}>
            {busy
              ? "Saving…"
              : clash
                ? "Replace with mine"
                : t.auction
                  ? "Save lineups"
                  : "Use these lists"}
          </Button>
        </Actions>
      </form>
    </Dialog>
  );
}
