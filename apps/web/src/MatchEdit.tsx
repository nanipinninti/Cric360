import { useState } from "react";
import type {
  Lineups,
  Tournament,
} from "../../../packages/contracts/src/tournament";
import { FixtureLineup } from "./FixtureLineup";
import { useSubmit } from "./submit";
import { Actions, Button, Dialog, Field, Notice } from "./ui";

type Fixture = Tournament["fixtures"][number];
const sides = ["home", "away"] as const;
const local = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};

export function MatchEdit({
  t,
  f,
  csrf,
  refresh,
  close,
}: {
  t: Tournament;
  f: Fixture;
  csrf: string;
  refresh: () => void;
  close: () => void;
}) {
  const { submit, error, busy, fail } = useSubmit(csrf);
  const start = (x: Fixture) => ({
    home: x.home,
    away: x.away,
    time: local(x.startsAt),
    stage: x.stage,
    knockout: x.knockout,
    overs: String(x.overs),
  });
  // Only what differs from the match as it was opened is sent, so a change
  // someone else made to another detail stays.
  const [opened] = useState(() => start(f));
  const [typed, type] = useState(opened);
  // The first ball can fall while this is open. Only these can change then.
  const form = f.started
    ? { ...opened, time: typed.time, stage: typed.stage }
    : typed;
  const set = (next: Partial<typeof form>) => {
    fail("");
    type({ ...typed, ...next });
  };
  const members = (id: string) =>
    t.auctionSquads.filter((p) => p.teamId === id);
  const everyone = (id: string) =>
    members(id)
      .slice(0, 15)
      .map((p) => p.id);
  // A team that stays in the match keeps its lineup.
  const kept = (id: string) => {
    const side = sides.find((s) => f[s] === id);
    const old = side && f.lineups?.[side];
    return old
      ? old.filter((p) => members(id).some((m) => m.id === p))
      : everyone(id);
  };
  const [chosen, order] = useState<Lineups>({
    home: kept(f.home),
    away: kept(f.away),
  });
  const now = (side: keyof Lineups) =>
    chosen[side].filter((id) => members(form[side]).some((p) => p.id === id));
  const lineups: Lineups = { home: now("home"), away: now("away") };
  const names = (side: keyof Lineups) =>
    lineups[side].flatMap(
      (id) => members(form[side]).find((p) => p.id === id)?.name ?? [],
    );
  const flexible = t.format === "groups" || t.format === "custom";
  const teams = form.home !== opened.home || form.away !== opened.away;
  const waiting = t.auction && !t.auctionFinished;
  const problem =
    form.home === form.away
      ? "Choose two different teams."
      : teams &&
          t.auction &&
          sides.some((side) => {
            const list = names(side).map((n) => n.normalize().toLowerCase());
            return list.length < 2 || new Set(list).size < list.length;
          })
        ? "Choose 2–15 different players per team."
        : "";
  const same = JSON.stringify(form) === JSON.stringify(opened);
  const short =
    teams && !t.auction
      ? sides
          .map((side) => t.entries.find((e) => e.id === form[side]))
          .find((e) => e && e.players.length < 2)
      : undefined;
  return (
    <Dialog
      title="Edit match"
      eyebrow={f.stage}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (problem || same) return;
          const at = new Date(form.time);
          if (!Number.isFinite(at.getTime()))
            return fail("Choose a valid local start time.");
          void submit(
            "/tournaments/" + t.id + "/fixtures/" + f.quickId,
            {
              ...(form.time !== opened.time && { startsAt: at.toISOString() }),
              ...(form.stage !== opened.stage && { stage: form.stage }),
              ...(form.knockout !== opened.knockout && {
                knockout: form.knockout,
              }),
              ...(form.overs !== opened.overs && { overs: Number(form.overs) }),
              ...(teams && {
                home: form.home,
                away: form.away,
                ...(t.auction && {
                  lineups,
                  reviewedNames: { home: names("home"), away: names("away") },
                }),
              }),
            },
            () => {
              close();
              refresh();
            },
            refresh,
          );
        }}
      >
        {f.started ? (
          <p>
            This match has started, so only its time and stage can change. To
            fix the score, use {f.result ? "Correct score" : "Score match"}.
          </p>
        ) : (
          waiting && <p>Teams can change when the auction has ended.</p>
        )}
        <Field label="Start time">
          <input
            type="datetime-local"
            required
            value={form.time}
            readOnly={busy}
            onChange={(e) => set({ time: e.target.value })}
          />
        </Field>
        <Field label="Stage">
          <input
            required
            maxLength={50}
            pattern=".*\S.*"
            value={form.stage}
            readOnly={busy}
            onChange={(e) => set({ stage: e.target.value })}
          />
        </Field>
        {!f.started && (
          <>
            {!waiting &&
              sides.map((side, i) => (
                <Field label={i ? "Second team" : "First team"} key={side}>
                  <select
                    value={form[side]}
                    disabled={busy}
                    onChange={(e) => {
                      set({ [side]: e.target.value });
                      order({ ...chosen, [side]: kept(e.target.value) });
                    }}
                  >
                    {t.teams.map((team) => (
                      <option value={team.id} key={team.id}>
                        {team.name}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
            {teams && (
              <Notice>
                {t.auction
                  ? "Check both lineups. "
                  : "Each side plays with its current team list. "}
                A toss already recorded is cleared.
              </Notice>
            )}
            {teams &&
              t.auction &&
              form.home !== form.away &&
              sides.map((side) => (
                <FixtureLineup
                  key={side + form[side]}
                  name={t.teams.find((x) => x.id === form[side])?.name ?? ""}
                  squad={members(form[side])}
                  order={lineups[side]}
                  change={(next) => {
                    fail("");
                    order({ ...chosen, [side]: next });
                  }}
                />
              ))}
            {flexible && (
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={form.knockout}
                  disabled={busy}
                  onChange={(e) => set({ knockout: e.target.checked })}
                />
                Knockout · exclude from standings
              </label>
            )}
            <Field label="Overs per side">
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={50}
                required
                value={form.overs}
                readOnly={busy}
                onChange={(e) => set({ overs: e.target.value })}
              />
            </Field>
            {!form.knockout &&
              Number(form.overs) > 0 &&
              Number(form.overs) !== t.overs && <UnevenNote usual={t.overs} />}
          </>
        )}
        {(problem || short || error) && (
          <Notice tone="error">
            {problem ||
              (short
                ? short.name +
                  " needs at least two players. Add them under Players and teams."
                : error)}
          </Notice>
        )}
        <Actions>
          <Button type="button" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button
            tone="primary"
            disabled={busy || !!problem || !!short || same}
          >
            {busy ? "Saving…" : "Save match"}
          </Button>
        </Actions>
      </form>
    </Dialog>
  );
}

// Net run rate compares runs per over, so it favours nobody only while the
// matches in one table are equally long.
export function UnevenNote({ usual }: { usual: number }) {
  return (
    <Notice>
      This tournament normally plays {usual} {usual === 1 ? "over" : "overs"}.
      Different lengths in one points table make net run rate less fair.
    </Notice>
  );
}

export function DeleteMatch({
  path,
  teams,
  changes,
  tournament,
  csrf,
  done,
  refresh,
  close,
}: {
  path: string;
  teams: string;
  // Recorded deliveries and corrections, as the person sees them now.
  changes: number;
  tournament: boolean;
  csrf: string;
  done: () => void;
  refresh: () => void;
  close: () => void;
}) {
  const { submit, error, busy, fail } = useSubmit(csrf);
  // A score that grew meanwhile has to be confirmed again.
  const [sure, agree] = useState(-1);
  const ready = !changes || sure === changes;
  return (
    <Dialog
      title="Delete match?"
      eyebrow={teams}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) void submit(path, { changes }, done, refresh, "DELETE");
        }}
      >
        {changes ? (
          <>
            <Notice tone="error">
              This match has a recorded score. Deleting it removes every ball,
              the result and its award
              {tournament && ", and takes it out of the standings"}. Players
              lose it from their statistics.
            </Notice>
            <label className="toggle">
              <input
                type="checkbox"
                checked={ready}
                disabled={busy}
                onChange={(e) => {
                  fail("");
                  agree(e.target.checked ? changes : -1);
                }}
              />
              Delete the score too
            </label>
          </>
        ) : (
          <p>
            No ball has been recorded.
            {tournament && " Followers of the match are told it was cancelled."}
          </p>
        )}
        <p>This cannot be undone.</p>
        {error && <Notice tone="error">{error}</Notice>}
        <Actions>
          <Button type="button" disabled={busy} onClick={close}>
            Keep match
          </Button>
          <Button tone="danger" disabled={busy || !ready}>
            {busy ? "Deleting…" : "Delete match"}
          </Button>
        </Actions>
      </form>
    </Dialog>
  );
}
