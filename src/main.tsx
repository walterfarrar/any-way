import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./ui/App.tsx";
import "./styles.css";

function isHomeScreen(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
}

/** Home-screen iOS keeps the first page it opened. Swap in a newer build when one is published. */
async function refreshHomeScreen(): Promise<boolean> {
  if (!isHomeScreen()) return false;
  try {
    if (sessionStorage.getItem("anyway-refreshed") === "1") return false;
    const indexUrl = new URL("index.html", document.baseURI);
    const response = await fetch(indexUrl.href, { cache: "no-store", signal: AbortSignal.timeout(3000) });
    if (!response.ok) return false;
    const html = await response.text();
    const remote = html.match(/assets\/index-[^"]+\.js/)?.[0];
    const current = [...document.scripts].map((script) => script.src).find((src) => src.includes("/assets/index-"));
    if (!remote || !current || current.includes(remote)) return false;
    sessionStorage.setItem("anyway-refreshed", "1");
    const next = new URL(indexUrl.href);
    next.searchParams.set("fresh", Date.now().toString());
    window.location.replace(next.href);
    return true;
  } catch {
    return false;
  }
}

const root = document.getElementById("root");
if (root) {
  void refreshHomeScreen().then((leaving) => {
    if (leaving || !root) return;
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
}
