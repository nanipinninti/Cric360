import { useState } from "react";
import { Brand } from "./ui";

const colors = [
  "#72dbff",
  "#ffbd63",
  "#9ce5b6",
  "#b8abff",
  "#ffaea4",
  "#8bb9ff",
  "#f5db72",
  "#ffade2",
  "#77e2d7",
  "#ccd5ff",
  "#f4ba95",
  "#c6e07a",
];
const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export function initials(name: string) {
  return (
    name
      .split(/[\s·]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(
        (p) => p.match(/^\d{1,2}/)?.[0] ?? [...letters.segment(p)][0].segment,
      )
      .join("")
      .toLocaleUpperCase() || "•"
  );
}
// Decorative. The name always sits beside it. Use the team's place in its
// event for the colour. Without an event, leave it neutral.
export function Mark({
  name,
  index,
  logo,
}: {
  name: string;
  index?: number;
  logo?: string | null;
}) {
  const [bad, fail] = useState("");
  if (logo && bad !== logo)
    return (
      <span className="castMark" data-logo aria-hidden>
        <img src={logo} alt="" onError={() => fail(logo)} />
      </span>
    );
  return (
    <span
      className="castMark"
      style={{
        backgroundColor:
          index === undefined || index < 0
            ? "#d5e4f7"
            : colors[index % colors.length],
      }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}
export function Footer({ signedIn }: { signedIn: boolean }) {
  return (
    <footer className="siteFoot">
      <div>
        <div>
          <Brand />
          <p>Score matches, run tournaments and hold live player auctions.</p>
        </div>
        <nav aria-label="Footer">
          <a href="/matches">Fixtures and results</a>
          <a href="/tournaments">Find a tournament</a>
          <a href="/teams">Team directory</a>
          <a href="/auction">Player auctions</a>
          {signedIn ? (
            <a href="/settings">Preferences</a>
          ) : (
            <a href="/signin">Sign in or join</a>
          )}
        </nav>
      </div>
    </footer>
  );
}
