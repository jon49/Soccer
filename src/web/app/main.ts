// The app: registers the service worker and renders the page the address
// names (router.ts). The pages are .tsx closure components (app/runtime.ts).
import { setLoggedIn, setTheme, settings } from "../data/global-model.js";
import { registerServiceWorker } from "@jon49/web/app/update.js";
import { createHeader } from "./layout.js";
import { start } from "./router.js";
import { startAutoSync } from "./sync.js";
import "../js/install.js";

registerServiceWorker(import.meta.env.DEV);

// The saved theme, in case the shell's copy of it is missing.
settings().then(({ theme }) => {
  if (theme && document.documentElement.dataset.theme !== theme) setTheme(theme);
  if (theme) document.documentElement.dataset.theme = theme;
});

start({
  routes: {
    "/web/": () => import("../pages/index.page.js"),
    "/web/teams/": () => import("../pages/teams.page.js"),
    "/web/players/": () => import("../pages/players.page.js"),
    "/web/positions/": (url) =>
      url.searchParams.get("handler") === "showTemplates"
        ? import("../pages/templates.page.js")
        : import("../pages/positions.page.js"),
    "/web/games/": () => import("../pages/games.page.js"),
    "/web/match/": (url) =>
      url.searchParams.get("handler") === "play"
        ? import("../pages/match/play.page.js")
        : import("../pages/match/match.page.js"),
    "/web/stats/": () => import("../pages/stats/stats.page.js"),
    "/web/stats/edit/": () => import("../pages/stats/edit/stats-edit.page.js"),
    "/web/settings/": () => import("../pages/settings.page.js"),
    "/web/share/": () => import("../pages/share.page.js"),
    "/web/join/": () => import("../pages/join.page.js"),
    "/web/install/": () => import("../pages/install.page.js"),
  },
  title: (title) => `${title} - Soccer`,
  // The match play view (bare) has no header.
  header: (page) =>
    page?.def.bare ? Promise.resolve(null) : createHeader(page?.def.nav?.(page.props)),
  async beforeRender(url) {
    if (url.searchParams.get("login") === "success") await setLoggedIn(true);
  },
});
startAutoSync();
