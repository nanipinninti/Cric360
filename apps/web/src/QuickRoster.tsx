import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Bookmark } from "lucide-react";
import { validateTeam, type Team } from "../../../packages/contracts/src/quick";
import { PlayerEditor, type PlayerEditorHandle } from "./PlayerEditor";
import { api } from "./model";
import { Actions, Button, Dialog, Notice } from "./ui";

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
export const Roster = forwardRef<
  Pick<PlayerEditorHandle, "read">,
  {
    side: string;
    squads: ReturnType<typeof useSquads>;
    csrf: string;
  }
>(function Roster({ side, squads, csrf }, ref) {
  const [replacement, askToReplace] = useState<Team>();
  const [dirty, setDirty] = useState(false);
  const [name, rename] = useState("");
  const [source, setSource] = useState<{ team?: Team; version: number }>({
    version: 0,
  });
  const editor = useRef<PlayerEditorHandle>(null);
  const inputId = useId();
  const teamName = useRef<HTMLInputElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [saved, confirm] = useState(false);
  useImperativeHandle(ref, () => ({
    read() {
      if (!name.trim() || busy) {
        if (!busy) {
          fail("Enter a team name.");
          teamName.current?.focus();
        }
        return null;
      }
      return editor.current!.read();
    },
  }));
  function clear() {
    confirm(false);
    fail("");
  }
  const existing = squads.teams.some((t) => t.name === name.trim());
  function edit() {
    setDirty(true);
    clear();
  }
  function load(team: Team) {
    askToReplace(undefined);
    setDirty(false);
    rename(team.name);
    setSource((old) => ({ team, version: old.version + 1 }));
    clear();
  }
  async function save() {
    if (!name.trim()) {
      fail("Enter a team name.");
      teamName.current?.focus();
      return;
    }
    const players = editor.current!.read(false);
    if (!players) return;
    const captain = container.current?.querySelector<HTMLInputElement>(
      'input[name="captain' + side + '"]',
    )?.value;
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
      // Benching is specific to the match and never saved with the squad.
      setDirty(
        container.current?.querySelectorAll('input[name="playing' + side + '"]')
          .length !== players.length,
      );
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
    <div ref={container} className="qc-roster">
      <div className="field qc-team">
        <div className="qc-team-head">
          <label htmlFor={inputId}>Team {side}</label>
          {squads.teams.length > 0 && (
            <select
              aria-label={"Reuse squad " + side}
              value=""
              disabled={busy}
              onChange={(e) => {
                const team = squads.teams.find(
                  (t) => t.name === e.target.value,
                );
                if (!team) return;
                if (dirty) askToReplace(team);
                else load(team);
              }}
            >
              <option value="" disabled>
                Reuse squad
              </option>
              {squads.teams.map((t) => (
                <option key={t.name}>{t.name}</option>
              ))}
            </select>
          )}
        </div>
        <input
          id={inputId}
          ref={teamName}
          required
          name={"team" + side}
          maxLength={50}
          placeholder={side === "A" ? "e.g. Harbor XI" : "e.g. Ridge CC"}
          value={name}
          disabled={busy}
          onChange={(e) => {
            rename(e.target.value);
            edit();
          }}
        />
      </div>
      {replacement && (
        <Dialog
          title={"Replace Team " + side + "?"}
          onClose={() => askToReplace(undefined)}
        >
          <p>
            Loading {replacement.name} will replace the current batting order,
            captain and bench. Unsaved changes will be lost.
          </p>
          <Actions>
            <Button type="button" onClick={() => askToReplace(undefined)}>
              Keep editing
            </Button>
            <Button
              type="button"
              tone="primary"
              onClick={() => load(replacement)}
            >
              Load squad
            </Button>
          </Actions>
        </Dialog>
      )}
      <PlayerEditor
        ref={editor}
        key={source.version}
        initial={source.team}
        side={side}
        disabled={busy}
        onChange={edit}
      >
        <Button
          type="button"
          disabled={busy || squads.loading || squads.failed}
          onClick={save}
        >
          <Bookmark size={16} aria-hidden="true" />
          {busy
            ? "Saving…"
            : existing
              ? "Update squad " + side
              : "Save squad " + side}
        </Button>
      </PlayerEditor>
      {saved && (
        <span role="status" className="qc-meta">
          Full squad saved privately
        </span>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
});
