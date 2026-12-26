import { useEffect } from "react";

const named: Record<string, string> = {
  home: "",
  signin: "Sign in",
  account: "Account",
};
// Tabs, history and screen readers know a page by its title. It follows the
// main heading, which loads after the page and can be renamed while it is open.
export function usePageTitle(route: string) {
  useEffect(() => {
    const page = document.getElementById("content");
    const fixed = named[route];
    let last: string | undefined;
    const read = () => {
      const heading = page?.querySelector<HTMLElement>("h1");
      // A scorecard says whose it is.
      const name =
        fixed ?? heading?.dataset.title ?? heading?.textContent?.trim() ?? "";
      if (name === last) return;
      last = name;
      document.title = name ? name + " · Cric360" : "Cric360";
    };
    read();
    if (!page || fixed !== undefined) return;
    const watch = new MutationObserver(read);
    watch.observe(page, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => watch.disconnect();
  }, [route]);
}
