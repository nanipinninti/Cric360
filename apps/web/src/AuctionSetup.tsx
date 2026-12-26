import { Crest } from "./AuctionCast";
import { pts } from "../../../packages/contracts/src/auctionDisplay";
import { ignoreRepeatTap } from "./repeatTap";
import { useSubmit } from "./submit";
import { useState } from "react";
import { Plus, X, KeyRound } from "lucide-react";
import type {
  Room,
  AuctionCommand,
  Mode,
} from "../../../packages/contracts/src/auction";
import { Actions, Button, Dialog, Field, Switch, Notice, Action } from "./ui";

type Props = {
  room: Room;
  locked: boolean;
  pending: boolean;
  send: (cmd: AuctionCommand) => Promise<boolean>;
};
const points = {
  type: "number",
  required: true,
  min: 1,
  max: 100000000,
  inputMode: "numeric",
} as const;
const modes = {
  hybrid: "Owners bid online and the auctioneer can record floor bids.",
  online: "Only assigned owners can bid.",
  physical: "Only the auctioneer can record bids.",
};
// Only before the first player. Afterwards bids and squads depend on it.
export function ResetAuction({
  room,
  locked,
  csrf,
  again,
}: {
  room: Room;
  locked: boolean;
  csrf: string;
  again: () => void;
}) {
  const { submit, busy, error } = useSubmit(csrf);
  const [asking, ask] = useState(false);
  const placed = room.players.filter((p) => p.teamId).length;
  if (room.finished || room.history.some((h) => h.action === "present"))
    return null;
  return (
    <section>
      <h2>Auction setup</h2>
      <p>
        {pts(room.settings!.budget)} per team, opening at{" "}
        {pts(room.settings!.base)}. You can start over until the first player is
        presented.
      </p>
      <Button disabled={locked} onClick={() => ask(true)}>
        Reset setup
      </Button>
      {asking && (
        <Dialog
          title="Reset auction setup?"
          eyebrow={room.name}
          onClose={() => {
            if (!busy) ask(false);
          }}
        >
          <p>
            You choose purses, prices and teams again. The tournament keeps its
            teams and players.
          </p>
          <p>
            Invitations and roles in the room end
            {placed > 0 &&
              ", and " +
                placed +
                (placed === 1 ? " player leaves" : " players leave") +
                " their team"}
            .
          </p>
          {error && <Notice tone="error">{error}</Notice>}
          <Actions>
            <Button disabled={busy} onClick={() => ask(false)}>
              Cancel
            </Button>
            <Button
              tone="danger"
              disabled={busy || locked}
              onClick={() =>
                void submit(
                  "/auctions/" + room.id,
                  { version: room.version },
                  again,
                  again,
                  "DELETE",
                )
              }
            >
              {busy ? "Resetting…" : "Reset setup"}
            </Button>
          </Actions>
        </Dialog>
      )}
    </section>
  );
}
export function AuctionSetup({ room, locked, pending, send }: Props) {
  const [mode, setMode] = useState<Mode>("hybrid"),
    [budget, setBudget] = useState("10000"),
    [bands, count] = useState(1),
    [error, warn] = useState(""),
    [badBand, flag] = useState(0);
  const opening = error.startsWith("Opening");
  const ready = room.teams.length >= 2 && room.players.length > 0;
  return (
    <form
      className="auc-grid"
      onChange={() => warn("")}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const increments = Array.from({ length: bands }, (_, i) => ({
          from: Number(data.get("from" + i)),
          step: Number(data.get("step" + i)),
        }));
        const base = Number(data.get("base"));
        if (base > Number(budget))
          return warn("Opening price must fit within the team purse.");
        const unordered = increments.findIndex(
          (v, i) => i > 0 && v.from <= increments[i - 1].from,
        );
        if (unordered > 0) {
          flag(unordered);
          return warn("Increase each threshold above the previous one.");
        }
        warn("");
        void send({
          action: "setup",
          mode,
          budget: Number(budget),
          base,
          retention: data.has("retain"),
          bands: increments,
          // The server copies the categories saved in the tournament.
          categories: [],
        });
      }}
    >
      <div className="auc-stack">
        <h2>
          <span>01</span>Rules &amp; pricing
        </h2>
        <Field label="Bidding mode">
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as Mode)}
          >
            <option value="hybrid">Hybrid</option>
            <option value="physical">Physical</option>
            <option value="online">Online</option>
          </select>
        </Field>
        <p>{modes[mode]} The auctioneer closes each lot manually.</p>
        <div className="auc-pair">
          <Field label="Team purse · pts">
            <input
              {...points}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
            />
          </Field>
          <Field label="Opening price · pts">
            <input
              {...points}
              name="base"
              aria-invalid={opening}
              aria-describedby={opening ? "openingWarning" : undefined}
              defaultValue="500"
            />
          </Field>
        </div>
        {opening && (
          <div id="openingWarning">
            <Notice tone="error">{error}</Notice>
          </div>
        )}
        <h3>Bid increments</h3>
        <p>Each threshold sets the raise for bids at or above that price.</p>
        {Array.from({ length: bands }, (_, i) => (
          <div key={i} className="auc-pair">
            <Field label="From · pts">
              <input
                {...points}
                readOnly={!i}
                min={i ? 1 : 0}
                name={"from" + i}
                aria-invalid={!!error && !opening && i === badBand}
                aria-describedby={
                  error && !opening && i === badBand ? "bandWarning" : undefined
                }
                defaultValue={i ? undefined : 0}
              />
            </Field>
            <Field label="Raise by · pts">
              <input
                {...points}
                name={"step" + i}
                defaultValue={i ? undefined : 100}
              />
            </Field>
            {i > 0 && i === bands - 1 && (
              <Button
                type="button"
                aria-label="Remove threshold"
                onClick={() => count(i)}
              >
                <X size={16} />
              </Button>
            )}
          </div>
        ))}
        {error && !opening && (
          <div id="bandWarning">
            <Notice tone="error">{error}</Notice>
          </div>
        )}
        {bands < 20 && (
          <Button type="button" tone="quiet" onClick={() => count(bands + 1)}>
            <Plus size={16} />
            Add threshold
          </Button>
        )}
        <Switch name="retain">Allow retention before bidding starts</Switch>
        <p>
          Each retention immediately reduces that team’s purse by the agreed
          price.
        </p>
      </div>
      <div className="auc-stack">
        <h2>
          <span>02</span>Approved pool
        </h2>
        <p>
          {room.teams.length} teams · {room.players.length} individual players
        </p>
        <Action to={"tournaments/" + room.id}>Add team logos</Action>
        {room.teams.map((t) => (
          <div className="auc-row" key={t.id}>
            <strong className="auc-lineup">
              {t.id && <Crest room={room} team={t} />}
              {t.name}
            </strong>
            <b>{pts(Number(budget))}</b>
          </div>
        ))}
        {room.players.length > 0 && (
          <>
            <h3>Player categories</h3>
            {/* A new tab keeps what is typed here, and this page follows. */}
            <a
              className="btn secondary"
              href={"/people/" + room.id + "/categories"}
              target="_blank"
              rel="noreferrer"
            >
              Manage categories
              <span className="sr"> (opens in a new tab)</span>
            </a>
          </>
        )}
        {room.players.map((p) => (
          <div className="auc-row" key={p.id}>
            {p.photoUrl && <img src={p.photoUrl} alt="" />}
            <strong>{p.name}</strong>
            <span>{p.category}</span>
          </div>
        ))}
        {!ready ? (
          <Notice>
            Approve at least two teams and one individual player.{" "}
            <Action to={"tournaments/" + room.id}>Review entries</Action>
          </Notice>
        ) : (
          <p>
            Creating the auction locks the rules. You can still add players
            later in the auction room.
          </p>
        )}

        <Button disabled={locked || !ready} tone="primary">
          {pending ? "Creating…" : "Create auction"}
        </Button>
      </div>
    </form>
  );
}

function Retain({ room, locked, send }: Props) {
  const [team, choose] = useState(room.teams[0].id),
    [amount, price] = useState(String(room.settings!.base));
  type Draft = Extract<AuctionCommand, { action: "retain" }>;
  const [draft, setDraft] = useState<Draft>();
  function confirm(next?: Draft) {
    ignoreRepeatTap();
    setDraft(next);
  }
  const t = room.teams.find((t) => t.id === team)!;
  return (
    <details>
      <summary>Retain player</summary>
      <p>
        Reserve a player before the first lot. This immediately charges the
        team.
      </p>
      <form
        className="auc-stack"
        onSubmit={(e) => {
          e.preventDefault();
          confirm({
            action: "retain",
            teamId: team,
            amount: Number(amount),
            version: room.version,
            playerId: String(new FormData(e.currentTarget).get("player")),
          });
        }}
      >
        <Field label="Retaining team">
          <select value={team} onChange={(e) => choose(e.target.value)}>
            {room.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Retained player">
          <select name="player">
            {room.players
              .filter((p) => p.status === "available")
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Retention cost · pts">
          <input
            {...points}
            max={t.remaining}
            value={amount}
            onChange={(e) => price(e.target.value)}
          />
        </Field>
        {Number(amount) > t.remaining ? (
          <Notice tone="error">
            Only {pts(t.remaining)} available for {t.name}.
          </Notice>
        ) : (
          <p>
            {pts(t.remaining)} available · {pts(t.remaining - Number(amount))}{" "}
            after retention
          </p>
        )}
        <Button disabled={locked || !t.remaining}>Review retention</Button>
      </form>
      {draft && (
        <Dialog title="Confirm retention" onClose={() => confirm(undefined)}>
          <p>
            {room.players.find((p) => p.id === draft.playerId)?.name} joins{" "}
            {t.name} for {pts(draft.amount)}. This cannot be reversed.
          </p>
          {room.version !== draft.version ? (
            <Notice>Room changed. Close and review again.</Notice>
          ) : (
            <Actions>
              <Button onClick={() => confirm(undefined)}>Cancel</Button>
              <Button
                tone="primary"
                disabled={locked}
                onClick={() => {
                  confirm(undefined);
                  void send(draft);
                }}
              >
                Confirm retention
              </Button>
            </Actions>
          )}
        </Dialog>
      )}
    </details>
  );
}

export function Access(props: Props & { signedIn: boolean }) {
  const { room, locked, send, signedIn } = props;
  type Change = { title: string; cmd: AuctionCommand; version: number };
  const [change, setChange] = useState<Change>();
  function review(next?: Change) {
    ignoreRepeatTap();
    setChange(next);
  }
  return (
    <div className="auc-access">
      {room.manager && (
        <details className="auc-grants">
          <summary>Manage access</summary>
          <p>
            Share a private code for each role. Each signed-in account can claim
            one role here.
          </p>
          {[{ id: null, name: "Auctioneer" }, ...room.teams].map((t) => {
            const grant = room.access.find((g) => g.teamId === t.id);
            const invite: AuctionCommand = {
              action: "invite",
              expectedVersion: room.version,
              teamId: t.id,
            };
            return (
              <div className="auc-row" key={t.id ?? "desk"}>
                <div>
                  <strong className="auc-lineup">
                    {t.id ? (
                      <Crest room={room} team={t} />
                    ) : (
                      <KeyRound size={20} />
                    )}
                    {t.name}
                  </strong>
                  <p>
                    {grant?.name ||
                      (grant?.expiresAt
                        ? Date.parse(grant.expiresAt) > Date.now()
                          ? "Expires " +
                            new Date(grant.expiresAt).toLocaleString()
                          : "Expired"
                        : t.id
                          ? "No owner"
                          : "Unassigned")}
                  </p>
                </div>
                <div>
                  <Button
                    disabled={locked}
                    aria-label={(grant ? "Replace " : "Invite ") + t.name}
                    onClick={() =>
                      grant
                        ? review({
                            title: t.name,
                            cmd: invite,
                            version: room.version,
                          })
                        : void send(invite)
                    }
                  >
                    {grant ? "Replace" : "Invite"}
                  </Button>
                  {grant && (
                    <Button
                      disabled={locked}
                      tone="quiet"
                      aria-label={"Revoke " + t.name}
                      onClick={() =>
                        review({
                          title: t.name,
                          cmd: {
                            action: "revoke",
                            expectedVersion: room.version,
                            teamId: t.id,
                          },
                          version: room.version,
                        })
                      }
                    >
                      Revoke
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          {change && (
            <Dialog
              title={
                (change.cmd.action === "invite"
                  ? "Replace access · "
                  : "Remove access · ") + change.title
              }
              onClose={() => review(undefined)}
            >
              <p>This immediately cancels the existing code or assignment.</p>
              {change.version !== room.version ? (
                <Notice>Room changed. Review access again.</Notice>
              ) : (
                <Actions>
                  <Button onClick={() => review(undefined)}>Cancel</Button>
                  <Button
                    disabled={locked}
                    tone="danger"
                    onClick={() => {
                      review(undefined);
                      void send(change.cmd);
                    }}
                  >
                    {change.cmd.action === "invite"
                      ? "Replace invitation"
                      : "Revoke access"}
                  </Button>
                </Actions>
              )}
            </Dialog>
          )}
        </details>
      )}
      {room.manager &&
        room.settings?.retention &&
        !room.history.some((h) => h.action === "present") &&
        room.players.some((p) => p.status === "available") && (
          <Retain {...props} />
        )}
      {!signedIn ? (
        <Action to={"auction/" + room.id + "/join"}>Sign in to join</Action>
      ) : (
        !room.conductor &&
        !room.ownerTeamId && (
          <details>
            <summary>
              <KeyRound size={16} />
              Enter invitation code
            </summary>
            <form
              className="auc-stack"
              onSubmit={(e) => {
                e.preventDefault();
                void send({
                  action: "claim",
                  code: String(
                    new FormData(e.currentTarget).get("code"),
                  ).trim(),
                });
              }}
            >
              <Field label="Invitation code">
                <input
                  name="code"
                  required
                  autoComplete="off"
                  pattern="[0-9a-fA-F]{24}"
                  title="Enter the 24 character invitation code"
                />
              </Field>
              <Button disabled={locked} tone="primary">
                Claim role
              </Button>
            </form>
          </details>
        )
      )}
    </div>
  );
}
