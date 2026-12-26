import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { Analysis } from "./Analysis";
import type { Match, Score } from "./shared";
import { ShareResult } from "./ShareCard";
import { MatchAwardCard } from "./Stats";
import { Chips } from "./ui";

// What stands under a score: the award, sharing the result, and the scorecard
// or its analysis. `children` is the scorecard.
export function Insights({
  match,
  score,
  live,
  children,
}: {
  match: Match;
  score: Score;
  // The server has this same score. Without that there is no award to show.
  live: boolean;
  children: ReactNode;
}) {
  const [view, show] = useState<"card" | "analysis">("card");
  const any = score.balls.length > 0;
  return (
    <>
      <MatchAwardCard match={match} score={score} live={live} />
      {live && !!score.result && (
        <View style={{ marginTop: 16 }}>
          <ShareResult match={match} score={score} />
        </View>
      )}
      {any && (
        <View style={{ marginTop: 24 }}>
          <Chips
            label="Match details"
            value={view}
            change={show}
            options={[
              ["card", "Scorecard"],
              ["analysis", "Analysis"],
            ]}
          />
        </View>
      )}
      {any && view === "analysis" ? <Analysis match={match} /> : children}
    </>
  );
}
