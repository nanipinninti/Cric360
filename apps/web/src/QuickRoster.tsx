import { useEffect, useState } from "react";
import { validateTeam, type Team } from "../../../packages/contracts/src/quick";
import { api } from "./model";
import { Button, Field, Notice } from "./ui";

export function useSquads() {
  const [pending, setPending] = useState(0);
  const [teams, set] = useState<Team[]>([]);
  const [failed, fail] = useState(false);
  const [loading, load] = useState(true);
  useEffect(() => {
    let live = true;
    api<Team[]>("/quick-squads")
      .then((rows) => {
        if (live) set(rows);
      })
      .catch(() => {
        if (live) fail(true);
      })
      .finally(() => {
        if (live) load(false);
      });
    return () => {
      live = false;
    };
  }, []);
  return {
    teams,
    loading,
    saving: pending > 0,
    setPending,
    failed,
    update: (team: Team) =>
      set((old) => [team, ...old.filter((t) => t.name !== team.name)]),
  };
}
export function lineup(data: FormData, side: string): Team {
  const players = data.getAll("playing" + side).map(String);
  const captain = String(data.get("captain" + side) || "");
  return {
    name: String(data.get("team" + side)).trim(),
    players,
    ...(captain ? { captain: players.indexOf(captain) } : {}),
  };
}
export function Roster({
  side,
  squads,
  csrf,
}: {
  side: string;
  squads: ReturnType<typeof useSquads>;
  csrf: string;
}) {
  const [name, rename] = useState(""),
    [list, setList] = useState(""),
    [captain, lead] = useState("");
  const [bench, rest] = useState<string[]>([]);
  const [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [saved, confirm] = useState(false);
  const players = list
    .split(/[,\n]/)
    .map((v) => v.trim())
    .filter(Boolean);
  const playing = players.filter((n) => !bench.includes(n));
  const existing = squads.teams.some((t) => t.name === name.trim());
  function load(team?: Team) {
    rename(team?.name ?? "");
    setList(team?.players.join("\n") ?? "");
    lead(team?.captain !== undefined ? team.players[team.captain] : "");
    rest([]);
    confirm(false);
    fail("");
  }
  async function save() {
    const team: Team = {
      name: name.trim(),
      players,
      ...(captain ? { captain: players.indexOf(captain) } : {}),
    };
    fail("");
    wait(true);
    squads.setPending((n) => n + 1);
    try {
      validateTeam(team);
      squads.update(await api<Team>("/quick-squads", "PUT", team, csrf));
      confirm(true);
    } catch (e) {
      fail(
        e instanceof TypeError
          ? "Connection interrupted. Retry saving your squad."
          : (e as Error).message,
      );
    } finally {
      wait(false);
      squads.setPending((n) => n - 1);
    }
  }
  return (
    <div
      className="qc-roster"
      onChange={() => {
        confirm(false);
        fail("");
      }}
    >
      <Field label={"Team " + side}>
        <input
          required
          name={"team" + side}
          maxLength={50}
          placeholder={side === "A" ? "e.g. Harbor XI" : "e.g. Ridge CC"}
          value={name}
          disabled={busy}
          onChange={(e) => rename(e.target.value)}
        />
      </Field>

      <Field label={"Reuse squad " + side}>
        <select
          value=""
          disabled={busy || !squads.teams.length}
          onChange={(e) =>
            load(squads.teams.find((t) => t.name === e.target.value))
          }
        >
          <option value="" disabled>
            {squads.loading
              ? "Loading squads…"
              : squads.failed
                ? "Squads unavailable"
                : squads.teams.length
                  ? "Choose saved squad"
                  : "No saved squads"}
          </option>
          {squads.teams.map((t) => (
            <option key={t.name}>{t.name}</option>
          ))}
        </select>
      </Field>
      <Field label={"Players " + side}>
        <textarea
          name={"players" + side}
          rows={4}
          required
          disabled={busy}
          value={list}
          onChange={(e) => {
            const next = e.target.value.split(/[,\n]/).map((v) => v.trim());
            setList(e.target.value);
            if (!next.includes(captain)) lead("");
            rest(bench.filter((n) => next.includes(n)));
          }}
          placeholder="One name per line"
        />
      </Field>
      <span className="qc-meta">
        {players.length} / 15 players ·{" "}
        {side === "A" ? "Bats first" : "Bowls first"}
      </span>
      <details className="qc-lineup">
        <summary>
          Playing lineup · {playing.length} of {players.length}
        </summary>
        <p className="qc-meta">
          Uncheck reserves. Only selected players appear on the public card, in
          the order above.
        </p>
        {players.map((n, i) => (
          <label key={i}>
            <input
              type="checkbox"
              disabled={busy}
              name={"playing" + side}
              value={n}
              checked={!bench.includes(n)}
              onChange={(e) => {
                rest(
                  e.target.checked
                    ? bench.filter((b) => b !== n)
                    : [...bench, n],
                );
                if (n === captain) lead("");
              }}
            />
            {n}
          </label>
        ))}
        <Field label={"Captain " + side}>
          <select
            name={"captain" + side}
            value={captain}
            disabled={busy}
            onChange={(e) => lead(e.target.value)}
          >
            <option value="">Unassigned</option>
            {playing.map((n, i) => (
              <option key={i}>{n}</option>
            ))}
          </select>
        </Field>
      </details>
      <Button
        type="button"
        disabled={busy || squads.loading || squads.failed}
        onClick={save}
      >
        {busy
          ? "Saving…"
          : existing
            ? "Update squad " + side
            : "Save squad " + side}
      </Button>
      {saved && (
        <span role="status" className="qc-meta">
          Full squad saved privately
        </span>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
