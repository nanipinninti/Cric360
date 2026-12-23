import { expect, type Page } from "@playwright/test";

export function roster(page: Page, side?: "A" | "B") {
  const prefix = side ? "Team " + side + " " : "";
  const label = (n: number) => prefix + (side ? "player " : "Player ") + n;
  const player = (n: number) =>
    page.getByRole("textbox", { name: label(n), exact: true });
  const actions = (n: number) =>
    page.getByRole("button", { name: "Actions for " + label(n), exact: true });
  const group = page.getByRole("group", {
    name: prefix + (side ? "batting order" : "Batting order"),
    exact: true,
  });
  return {
    player,
    actions,
    add: group.getByRole("button", { name: "Add player", exact: true }),
    async act(n: number, name: string) {
      await actions(n).click();
      await page.getByRole("button", { name, exact: true }).click();
    },
    async enter(names: string[]) {
      for (const [i, name] of names.entries()) {
        if (i) {
          await player(i).press("Enter");
          await expect(player(i + 1)).toBeFocused();
        }
        await player(i + 1).fill(name);
      }
    },
  };
}
