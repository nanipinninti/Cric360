import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { send, useAccount } from "../../src/account";
import { message } from "../../src/api";
import { Ask, Choice, Field, Toggle } from "../../src/forms";
import { useRemote } from "../../src/remote";
import { emptyRoster, Roster, rosterNames, type Row } from "../../src/Roster";
import {
  readScore,
  rosterErrors,
  score,
  validateTeam,
  type Match,
  type Setup,
  type Team,
} from "../../src/shared";
import { useSubmit } from "../../src/submit";
import {
  Button,
  Card,
  Crumbs,
  Empty,
  Fold,
  LinkRow,
  Notice,
  Screen,
  Title,
  Txt,
} from "../../src/ui";

type Draft = { name: string; rows: Row[]; captain?: number };
const blank = (): Draft => ({ name: "", rows: emptyRoster });
const teamOf = ({ name, rows, captain }: Draft): Team => {
  const at = rows
    .filter((r) => r.name.trim())
    .findIndex((r) => r.id === captain);
  return {
    name: name.trim(),
    players: rosterNames(rows),
    ...(at >= 0 ? { captain: at } : {}),
  };
};
const draftOf = (team: Team): Draft => ({
  name: team.name,
  rows: team.players.map((name, id) => ({ id, name })),
  captain: team.captain,
});
const numbers = {
  overs: ["Overs", 5, 1, 50],
  wide: ["Wide runs", 1, 1, 5],
  noBall: ["No-ball runs", 1, 1, 5],
  maxOvers: ["Overs per bowler (0 for unlimited)", 0, 0, 50],
  retireAt: ["Retire at runs (0 off, no return)", 0, 0, 999],
  powerplayStart: ["Powerplay start", 1, 1, 50],
  powerplay: ["End over (0 off)", 0, 0, 50],
} as const;
type Count = keyof typeof numbers;
const counts = Object.keys(numbers) as Count[];
const total = (match: Match) => {
  const s = readScore(match.setup, match.changes);
  return s.result || s.innings.map((i) => i.runs + "/" + i.wickets).join(" · ");
};

export default function QuickMatches() {
  const { owner } = useAccount();
  return owner ? (
    <Mine key={owner.id} />
  ) : (
    <Screen>
      <Crumbs to="/" label="Back" />
      <Title label="Quick cricket" title="Quick match" />
      <Empty title="Sign in to score a match.">
        <Button tone="primary" onPress={() => router.navigate("/signin")}>
          Sign in
        </Button>
      </Empty>
    </Screen>
  );
}
function Mine() {
  const matches = useRemote<Match[]>("/quick", 60_000);
  const squads = useRemote<Team[]>("/quick-squads", 600_000);
  const { submit, busy, error, fail } = useSubmit();
  const [teams, set] = useState<[Draft, Draft]>([blank(), blank()]);
  const [reviewed, review] = useState(false);
  const [text, type] = useState(
    () =>
      Object.fromEntries(
        counts.map((k) => [k, String(numbers[k][1])]),
      ) as Record<Count, string>,
  );
  const [rules, rule] = useState({
    freeHit: true,
    oneTip: false,
    superOver: false,
    lastMan: false,
  });
  const change = (n: number, next: Partial<Draft>) => {
    fail("");
    set(
      (old) =>
        old.map((t, i) => (i === n ? { ...t, ...next } : t)) as [Draft, Draft],
    );
  };
  const wrong = (k: Count) => {
    const [, , min, max] = numbers[k];
    const n = Number(text[k]);
    return text[k].trim() && Number.isInteger(n) && n >= min && n <= max
      ? undefined
      : `Enter ${min} to ${max}.`;
  };
  const number = (k: Count) => (
    <Field
      key={k}
      label={numbers[k][0]}
      inputMode="numeric"
      maxLength={3}
      editable={!busy}
      value={text[k]}
      error={wrong(k)}
      onChangeText={(value) => {
        fail("");
        type({ ...text, [k]: value });
      }}
    />
  );
  const toggle = (k: keyof typeof rules, label: string) => (
    <Toggle
      label={label}
      value={rules[k]}
      disabled={busy}
      change={(on) => rule({ ...rules, [k]: on })}
    />
  );
  function create() {
    review(true);
    const bad = teams.some(
      (t) =>
        !t.name.trim() ||
        rosterNames(t.rows).length < 2 ||
        rosterErrors(t.rows, true).some(Boolean),
    );
    if (bad || counts.some(wrong))
      return fail("Check the fields marked in red.");
    const setup: Setup = {
      teams: [teamOf(teams[0]), teamOf(teams[1])],
      ...rules,
      ...(Object.fromEntries(counts.map((k) => [k, Number(text[k])])) as Record<
        Count,
        number
      >),
    };
    try {
      score(setup, []);
    } catch (e) {
      return fail((e as Error).message);
    }
    void submit<Match>("/quick", setup, (match) => {
      void matches.reload();
      set([blank(), blank()]);
      review(false);
      router.push(`/quick/${match.id}`);
    });
  }
  return (
    <Screen remote={matches}>
      <Crumbs to="/" label="Back" />
      <Title
        label="Quick cricket"
        title="Quick match"
        detail="Set the batting order for both sides. The toss comes next."
      />
      {!!matches.data?.length && (
        <Fold
          label="My matches"
          open={matches.data.length < 4}
          head={<Txt kind="card">My matches · {matches.data.length}</Txt>}
        >
          {matches.data.map((m) => (
            <LinkRow
              key={m.id}
              title={m.setup.teams.map((t) => t.name).join(" v ")}
              detail={total(m)}
              onPress={() => router.push(`/quick/${m.id}`)}
            />
          ))}
        </Fold>
      )}
      {!matches.data && !!matches.error && (
        <Notice>Could not load your saved matches. {matches.error}</Notice>
      )}
      <View style={{ gap: 18, marginTop: 14 }}>
        {(["A", "B"] as const).map((side, n) => (
          <Side
            key={side}
            side={side}
            draft={teams[n]}
            change={(next) => change(n, next)}
            locked={busy}
            reviewed={reviewed}
            squads={squads.data ?? []}
            saved={() => void squads.reload()}
          />
        ))}
        <View>
          {number("overs")}
          <Fold label="Local rules" head={<Txt kind="card">Local rules</Txt>}>
            {number("wide")}
            {number("noBall")}
            {number("maxOvers")}
            {toggle("freeHit", "Free hit after no-ball")}
            <View style={{ height: 16 }} />
            {number("retireAt")}
            {number("powerplayStart")}
            {number("powerplay")}
            {toggle("oneTip", "One-tip-one-hand catches")}
            {toggle("superOver", "Super Over on a tie")}
            <Txt kind="helper" tone="dim" style={{ marginVertical: 8 }}>
              One extra over per side, chasing side first. Two wickets maximum.
              No retirement or last man. A second tie stands.
            </Txt>
            {toggle("lastMan", "Last man standing")}
          </Fold>
        </View>
        <Txt kind="note" tone="dim">
          Team and player names will appear on a public scorecard. Use display
          names only.
        </Txt>
        {!!error && <Notice>{error}</Notice>}
        <Button tone="primary" busy={busy} onPress={create}>
          {busy ? "Creating match…" : "Create match"}
        </Button>
      </View>
    </Screen>
  );
}

function Side({
  side,
  draft,
  change,
  locked,
  reviewed,
  squads,
  saved,
}: {
  side: "A" | "B";
  draft: Draft;
  change: (next: Partial<Draft>) => void;
  locked: boolean;
  reviewed: boolean;
  squads: Team[];
  saved: () => void;
}) {
  const [replacement, ask] = useState<Team>();
  const [busy, wait] = useState(false);
  const [note, tell] = useState("");
  const names = rosterNames(draft.rows);
  const load = (team: Team) => {
    ask(undefined);
    tell("");
    change({ captain: undefined, ...draftOf(team) });
  };
  async function save() {
    const team = teamOf(draft);
    tell("");
    try {
      validateTeam(team);
    } catch (e) {
      return tell((e as Error).message);
    }
    wait(true);
    try {
      await send("/quick-squads", "PUT", team);
      tell("Squad saved privately.");
      saved();
    } catch (e) {
      tell(message(e));
    }
    wait(false);
  }
  return (
    <Card style={{ padding: 16, gap: 10 }}>
      <Field
        label={"Team " + side}
        placeholder={side === "A" ? "e.g. Harbor XI" : "e.g. Ridge CC"}
        maxLength={50}
        editable={!locked && !busy}
        value={draft.name}
        error={
          reviewed && !draft.name.trim() ? "Enter a team name." : undefined
        }
        onChangeText={(name) => {
          tell("");
          change({ name });
        }}
      />
      {squads.length > 0 && (
        <Choice
          label="Reuse a saved squad"
          value={undefined as string | undefined}
          change={(name) => {
            const team = squads.find((t) => t.name === name)!;
            if (draft.name.trim() || names.length) ask(team);
            else load(team);
          }}
          options={squads.map((t) => [t.name, t.name] as const)}
        />
      )}
      <Roster
        label={"Team " + side + " batting order"}
        hint="Enter at least 2 players."
        rows={draft.rows}
        locked={locked || busy}
        captain={draft.captain}
        lead={(captain) => change({ captain })}
        change={(rows) => {
          tell("");
          change({ rows });
        }}
      />
      {reviewed && names.length < 2 && (
        <Notice>Enter at least 2 players for this team.</Notice>
      )}
      {!!note && <Notice>{note}</Notice>}
      <Button busy={locked || busy} onPress={() => void save()}>
        {(squads.some((t) => t.name === draft.name.trim())
          ? "Update squad "
          : "Save squad ") + side}
      </Button>
      {replacement && (
        <Ask
          title={"Replace Team " + side + "?"}
          detail={`Loading ${replacement.name} will replace the current batting order and captain. Unsaved changes will be lost.`}
          no="Keep editing"
          yes="Load squad"
          onNo={() => ask(undefined)}
          onYes={() => load(replacement)}
        />
      )}
    </Card>
  );
}
