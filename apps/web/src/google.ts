import { useEffect, useRef } from "react";

type Answer = (credential: string) => void;
type Identity = {
  initialize: (options: {
    client_id: string;
    callback: (r: { credential: string }) => void;
    auto_select: boolean;
    use_fedcm_for_prompt: boolean;
    context: string;
  }) => void;
  renderButton: (target: HTMLElement, options: object) => void;
  prompt: () => void;
  cancel: () => void;
};
type GoogleWindow = Window & { google?: { accounts: { id: Identity } } };

// Google accepts one setup per page, so the button and the prompt share it.
let loading: Promise<Identity> | undefined;
let answer: Answer = () => {};
export function loadGoogle(client: string) {
  loading ??= new Promise<Identity>((done, stop) => {
    const script = document.createElement("script");
    const failed = () => {
      script.remove();
      loading = undefined;
      stop(new Error("Google could not load"));
    };
    script.src = "https://accounts.google.com/gsi/client";
    script.onerror = failed;
    script.onload = () => {
      const id = (window as GoogleWindow).google?.accounts.id;
      if (!id) return failed();
      id.initialize({
        client_id: client,
        callback: (r) => answer(r.credential),
        // People always choose. Nobody is signed in without a tap.
        auto_select: false,
        use_fedcm_for_prompt: true,
        context: "signin",
      });
      done(id);
    };
    document.head.append(script);
  });
  return loading;
}
export function useGoogleAnswer(save: Answer) {
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => {
    answer = (credential) => latest.current(credential);
  }, []);
}

// Someone who has just signed out should not be asked straight back in.
const key = "cric-ask";
export function stopAsking() {
  try {
    sessionStorage.setItem(key, "off");
  } catch {
    // Google also spaces out its own prompts.
  }
}
function mayAsk() {
  try {
    return sessionStorage.getItem(key) !== "off";
  } catch {
    return true;
  }
}
// Offer the Google account already in this browser. Google decides whether to
// show it, and waits longer each time somebody closes it.
export function useGooglePrompt(client?: string | null | false) {
  useEffect(() => {
    if (!client || !mayAsk()) return;
    let live = true;
    let id: Identity | undefined;
    // The page comes first, above all on a slow phone.
    const timer = setTimeout(() => {
      loadGoogle(client)
        .then((google) => {
          if (!live) return;
          id = google;
          id.prompt();
        })
        // The Sign in page explains a failure. Nobody asked for this one.
        .catch(() => {});
    }, 1500);
    return () => {
      live = false;
      clearTimeout(timer);
      id?.cancel();
    };
  }, [client]);
}
