import { router, type Href } from "expo-router";
import { openSite } from "./ui";

const here = [
  /^(tournaments|card|auction|player)\/[^/]+$/,
  /^(tournaments|matches|search|updates|settings|profile|privacy)$/,
];
// Opens a page the server names. What only the website has opens there.
export const go = (path: string) =>
  here.some((page) => page.test(path))
    ? router.push(("/" + path) as Href)
    : openSite("/" + path);
