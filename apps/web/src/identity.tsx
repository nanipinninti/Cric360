import { useState } from "react";
import { crests, initials } from "../../../packages/contracts/src/identity";
import { Brand } from "./ui";

export { initials };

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
            : crests[index % crests.length],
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
