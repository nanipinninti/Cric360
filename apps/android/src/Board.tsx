import { View } from "react-native";
import {
  boardKicker,
  boardText,
  overs,
  type Match,
  type Score,
} from "./shared";
import { board } from "./theme";
import { Mark, Panel, Txt } from "./ui";

// The score at a glance, worded by the same code as the website's.
export function ScoreBoard({ match, score }: { match: Match; score: Score }) {
  const { setup, logos } = match;
  const idx = score.innings.length - 1;
  const now = score.innings[idx];
  const first = score.innings[idx >= 2 ? 2 : 0];
  const ended = !!score.result;
  const waiting = !match.changes.length && !setup.toss;
  const kicker = boardKicker(setup, score);
  const text = boardText(setup, score, waiting);
  const free = now.freeHit && !ended;
  const row = (inn: typeof now) => {
    const { name } = setup.teams[inn.side];
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Mark name={name} logo={logos?.[inn.side]} size={24.5} />
        <Txt kind="nav" color={board.ink} style={{ flex: 1 }}>
          {name}
        </Txt>
        <Txt weight="bold" size={18} color={board.ink}>
          {inn.runs}/{inn.wickets}
        </Txt>
        <Txt
          kind="nav"
          color="#d0e7ff"
          style={{ minWidth: 50, textAlign: "right" }}
        >
          {overs(inn.legal)} ov
        </Txt>
      </View>
    );
  };
  const said = (inn: typeof now) =>
    `${setup.teams[inn.side].name} ${inn.runs} for ${inn.wickets}, ${overs(inn.legal)} overs`;
  return (
    <Panel style={{ padding: 18 }}>
      <View
        accessible
        accessibilityLiveRegion="polite"
        accessibilityLabel={[
          kicker,
          free ? "Free hit" : "",
          ended && first !== now ? said(first) : "",
          said(now),
          text,
        ]
          .filter(Boolean)
          .join(". ")}
        style={{ gap: 9 }}
      >
        <Txt
          kind="caption"
          color="#b8deff"
          style={{ textTransform: "uppercase", letterSpacing: 0.7 }}
        >
          {kicker}
          {free && (
            <Txt kind="caption" weight="bold" color="#83f3da">
              {"   "}Free hit
            </Txt>
          )}
        </Txt>
        {ended ? (
          <>
            {first !== now && (
              <>
                {row(first)}
                <View style={{ height: 1, backgroundColor: board.line }} />
              </>
            )}
            {row(now)}
          </>
        ) : (
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "baseline",
              columnGap: 14,
              rowGap: 4,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                alignSelf: "center",
                gap: 10,
              }}
            >
              <Mark
                name={setup.teams[now.side].name}
                logo={logos?.[now.side]}
                size={29}
              />
              <Txt kind="section" color={board.ink} style={{ flexShrink: 1 }}>
                {setup.teams[now.side].name}
              </Txt>
            </View>
            <Txt
              weight="figure"
              size={52}
              color={board.ink}
              maxFontSizeMultiplier={1.2}
            >
              {now.runs}/{now.wickets}
            </Txt>
            <Txt kind="nav" color="#d0e7ff">
              {overs(now.legal)} ov
            </Txt>
          </View>
        )}
        <Txt kind="nav" color={board.ink} style={{ marginTop: 3 }}>
          {text}
        </Txt>
      </View>
    </Panel>
  );
}
