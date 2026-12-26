export function routePath(route: string) {
  return route === "home" ? "/" : "/" + route;
}

// Pages for signed-in people. Any other unknown address does not exist, and
// asking a guest to sign in for it would lead nowhere.
export function memberRoute(route: string) {
  return /^(account|settings|signin|updates|admin|organizer|quick|photo|profile|privacy|guests(\/[a-f0-9-]{36})?)$/.test(
    route,
  );
}

// Only translate recognized legacy fragments. Leave document anchors alone.
export function currentRoute() {
  const legacy = location.hash.slice(1);
  if (
    location.pathname === "/" &&
    /^(home|matches|teams|tournaments|auction|search|signin|settings|account|privacy|profile|photo|admin|organizer|showroom|quick|guests|(guests|player|quick|card)\/[a-f0-9-]{36})$/.test(
      legacy,
    )
  ) {
    history.replaceState(
      history.state,
      "",
      routePath(legacy) + location.search,
    );
  } else if (location.pathname === "/home") {
    history.replaceState(
      history.state,
      "",
      "/" + location.search + location.hash,
    );
  }
  return location.pathname.slice(1).replace(/\/$/, "") || "home";
}

export function goTo(route: string) {
  const path = routePath(route);
  if (location.pathname === path && !location.search && !location.hash) return;
  history.pushState(
    { routeIndex: (history.state?.routeIndex ?? 0) + 1 },
    "",
    path,
  );
  window.dispatchEvent(new Event("cric:navigate"));
}

export function followLink(event: MouseEvent) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey ||
    !(event.target instanceof Element)
  )
    return;
  const link = event.target.closest("a");
  if (
    !(link instanceof HTMLAnchorElement) ||
    link.target ||
    link.hasAttribute("download") ||
    link.origin !== location.origin ||
    link.hash ||
    link.search ||
    !link.getAttribute("href")?.startsWith("/") ||
    link.pathname.startsWith("/v1/")
  )
    return;
  event.preventDefault();
  goTo(link.pathname.slice(1) || "home");
}
