import { useId, useState } from "react";
import {
  battingFirst,
  type Setup,
  type Toss,
} from "../../../packages/contracts/src/quick";
import { message } from "./submit";
import { Button, Notice } from "./ui";

// Scoring opens after the toss, because it decides whose innings comes first.
export function TossForm({
  setup,
  offline,
  save,
  skip,
}: {
  setup: Setup;
  offline: boolean;
  save: (toss: Toss) => Promise<void>;
  skip: () => void;
}) {
  const [winner, win] = useState(setup.toss?.winner);
  const [chose, choose] = useState(setup.toss?.chose);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const title = useId();
  const { teams } = setup;
  const toss =
    winner === undefined || chose === undefined ? undefined : { winner, chose };
  return (
    <form
      className="qc-tossing"
      aria-labelledby={title}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!toss || busy || offline) return;
        wait(true);
        fail("");
        try {
          await save(toss);
        } catch (err) {
          fail(message(err));
          wait(false);
        }
      }}
    >
      <h2 id={title} tabIndex={-1}>
        Toss
      </h2>
      <fieldset>
        <legend>Who won the toss?</legend>
        {([0, 1] as const).map((n) => (
          <Button
            key={n}
            type="button"
            aria-pressed={winner === n}
            onClick={() => win(n)}
          >
            {teams[n].name}
          </Button>
        ))}
      </fieldset>
      <fieldset>
        <legend>What did they choose?</legend>
        {(["bat", "bowl"] as const).map((c) => (
          <Button
            key={c}
            type="button"
            aria-pressed={chose === c}
            onClick={() => choose(c)}
          >
            {c === "bat" ? "Bat first" : "Bowl first"}
          </Button>
        ))}
      </fieldset>
      {error && <Notice tone="error">{error}</Notice>}
      {offline && <Notice>Connect to the internet to save the toss.</Notice>}
      <Button tone="primary" disabled={!toss || busy || offline}>
        {busy
          ? "Saving…"
          : toss
            ? "Save · " + teams[battingFirst({ toss })].name + " bat first"
            : "Save toss"}
      </Button>
      <Button type="button" tone="quiet" disabled={busy} onClick={skip}>
        {setup.toss
          ? "Keep the saved toss"
          : "Skip toss · " + teams[0].name + " bat first"}
      </Button>
    </form>
  );
}
