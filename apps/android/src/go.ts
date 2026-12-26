import { router, type Href } from "expo-router";
import { openSite } from "./ui";

const here = [
  /^(tournaments|card|auction|player|register|quick|stats|people|guests)\/[^/]+$/,
  /^(tournaments|matches|search|updates|settings|profile|photo|privacy|quick|organizer|admin|guests)$/,
];
// Opens a page the server names. What only the website has opens there.
export const go = (path: string) =>
  here.some((page) => page.test(path))
    ? router.push(("/" + path) as Href)
    : openSite("/" + path);
