import { File, Paths } from "expo-file-system";
import { shareAsync } from "expo-sharing";
import { useRef, useState } from "react";
import { Pressable, Share, View } from "react-native";
import Svg, {
  Defs,
  Ellipse,
  LinearGradient,
  Polygon,
  Rect,
  Stop,
  Text as Letters,
} from "react-native-svg";
import { site } from "./api";
import { Dialog } from "./Dialog";
import { ImageDown, Link2 } from "./icons";
import { measure } from "./letters";
import {
  championCard,
  decidedFinal,
  edge,
  layout,
  resultCard,
  size,
  standingsCard,
  summary,
  type Match,
  type Score,
  type ShareCard,
  type Tournament,
} from "./shared";
import { useTheme } from "./theme";
import { Button, Notice, TextLink, Txt } from "./ui";

const fonts: Record<number, string> = {
  500: "GoogleSansFlex_500Medium",
  600: "GoogleSansFlex_600SemiBold",
  700: "GoogleSansFlexCondensed_700Bold",
};
// The website's picture: sky, turf and one gold crease line, then the words.
function Drawing({
  card,
  svg,
}: {
  card: ShareCard;
  svg: React.RefObject<Svg | null>;
}) {
  return (
    <Svg ref={svg} width="100%" height="100%" viewBox={`0 0 ${size} ${size}`}>
      <Defs>
        <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#04122a" />
          <Stop offset="0.72" stopColor="#0c3266" />
          <Stop offset="1" stopColor="#0f4080" />
        </LinearGradient>
      </Defs>
      <Rect width={size} height={size} fill="url(#sky)" />
      <Ellipse cx={size / 2} cy={size + 190} rx={900} ry={330} fill="#0d5a3c" />
      {[edge + 24, edge + 46].map((x) => (
        <Polygon
          key={x}
          points={`${x - 17.5},70 ${x - 4.5},70 ${x - 14.5},110 ${x - 27.5},110`}
          fill="#ffce59"
        />
      ))}
      {layout(card, measure).map((s, i) =>
        s.kind === "rule" ? (
          <Rect
            key={i}
            x={edge}
            y={s.y}
            width={size - edge * 2}
            height={2}
            fill="#ffffff"
            fillOpacity={0.19}
          />
        ) : (
          <Letters
            key={i}
            x={s.x}
            y={s.y}
            fontSize={s.px}
            fontFamily={fonts[s.weight]}
            fill={s.color}
            textAnchor={s.right ? "end" : "start"}
          >
            {s.text}
          </Letters>
        ),
      )}
    </Svg>
  );
}

// Only a phone can do this. A browser has no such files.
async function sharePicture(svg: Svg, card: ShareCard) {
  const picture = await new Promise<string>((done, stop) => {
    setTimeout(() => stop(new Error("No picture")), 10_000);
    svg.toDataURL(done, { width: size, height: size });
  });
  // Other apps show this name. Some cannot read letters of every script.
  const file = new File(
    Paths.cache,
    card.file.replace(/[^\w-]+/g, "") + ".png",
  );
  file.create({ overwrite: true });
  await file.write(picture, { encoding: "base64" });
  await shareAsync(file.uri, {
    mimeType: "image/png",
    dialogTitle: card.context,
  });
}

function ShareDialog({
  card,
  path,
  close,
}: {
  card: ShareCard;
  path: string;
  close: () => void;
}) {
  const svg = useRef<Svg>(null);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  return (
    <Dialog title="Share image" eyebrow={card.label} close={close}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={summary(card)}
        style={{
          width: "100%",
          aspectRatio: 1,
          overflow: "hidden",
          borderRadius: 6,
          borderTopRightRadius: 28,
          borderBottomLeftRadius: 28,
        }}
      >
        <Drawing card={card} svg={svg} />
      </View>
      {!!error && <Notice>{error}</Notice>}
      <Button
        tone="primary"
        busy={busy}
        onPress={() => {
          wait(true);
          fail("");
          sharePicture(svg.current!, card)
            .catch(() => fail("Sharing did not open. Try again."))
            .finally(() => wait(false));
        }}
      >
        {busy ? "Creating image…" : "Share"}
      </Button>
      <TextLink
        icon={Link2}
        onPress={() =>
          void Share.share({ message: site + path }).catch(() => {})
        }
      >
        Share link
      </TextLink>
    </Dialog>
  );
}

export function ShareButton({
  card,
  path,
  about,
  compact = false,
  children = "Share image",
}: {
  card: () => ShareCard;
  // The public page that shows the same.
  path: string;
  about?: string;
  // Only the icon, beside a line of text.
  compact?: boolean;
  children?: string;
}) {
  const { colors } = useTheme();
  // Freeze the values when the dialog opens. Reopen it for newer ones.
  const [open, show] = useState<ShareCard>();
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={about ? children + ", " + about : children}
        onPress={() => show(card())}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          alignSelf: "flex-start",
          gap: 8,
          minHeight: 48,
          justifyContent: "center",
          minWidth: 48,
          paddingHorizontal: compact ? 0 : 16,
          borderRadius: 11,
          borderWidth: compact ? 0 : 1,
          borderColor: colors.edge,
          backgroundColor: colors.surface,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <ImageDown size={17} color={colors.ink} />
        {!compact && <Txt kind="button">{children}</Txt>}
      </Pressable>
      {open && (
        <ShareDialog card={open} path={path} close={() => show(undefined)} />
      )}
    </>
  );
}

export function ShareResult({ match, score }: { match: Match; score: Score }) {
  if (!score.result) return null;
  return (
    <ShareButton path={"/card/" + match.id} card={() => resultCard(match)}>
      Share result
    </ShareButton>
  );
}
export function ShareChampions({ t }: { t: Tournament }) {
  const final = decidedFinal(t);
  const champion = t.teams.find((x) => x.id === final?.winner)?.name;
  if (!final || !champion) return null;
  return (
    <View style={{ marginTop: 14 }}>
      <ShareButton
        about="champions"
        path={"/tournaments/" + t.id}
        card={() => championCard(t, champion, final.result)}
      />
    </View>
  );
}
export function ShareStandings({ t, stage }: { t: Tournament; stage: string }) {
  return (
    <View style={{ marginVertical: 10, marginLeft: 4 }}>
      <ShareButton
        about={stage + " standings"}
        path={"/tournaments/" + t.id}
        card={() => standingsCard(t, stage)}
      />
    </View>
  );
}
