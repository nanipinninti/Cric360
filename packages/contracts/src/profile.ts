// What a player can say about how they play, on the website and in the app.
export const styles = [
  [
    "playingRole",
    "Playing role",
    ["Batter", "Bowler", "All-rounder", "Wicketkeeper"],
  ],
  ["batting", "Batting", ["Right-hand bat", "Left-hand bat"]],
  [
    "bowling",
    "Bowling",
    [
      "Right-arm pace",
      "Right-arm medium",
      "Left-arm pace",
      "Left-arm medium",
      "Off spin",
      "Leg spin",
      "Left-arm spin",
    ],
  ],
] as const;
export const publicLine = (p: {
  nickname: string;
  location: string;
  playingRole: string;
  jersey: string;
  batting: string;
  bowling: string;
}) =>
  [
    p.nickname,
    p.location,
    p.playingRole,
    p.jersey && "#" + p.jersey,
    p.batting,
    p.bowling,
  ]
    .filter(Boolean)
    .join(" · ");
