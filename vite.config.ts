// The web app's build and dev server (@jon49/sw/vite.js, shared with
// ../weight):
//
// - `src/` is the site: /web/index.html is the app shell; /, /login/,
//   /register/, /forgot-password/ and /reset-password/ are pages of their own.
// - Every page of the app (/web/teams, /web/match, ...) is the shell, which
//   renders it (@jon49/web/app/router.js). The dev server answers them with
//   the shell, as the service worker and NGINX do.
// - src/web/images is copied unhashed (the manifest names the icons), except
//   apple-touch-icon.png: the app shell links it, so the build ships a hashed
//   copy of it already.
// - The service worker, /web/sw.js, is built last, as a classic script (the
//   browsers that already have the app registered it as one), with the list
//   of every file the build emitted to keep offline.
// - The html`...` templates lose the whitespace between their tags
//   (@jon49/web/compact-html.js, from ../timer), so a page drawn from one
//   doesn't make a text node for each indent.
import path from "node:path";
import { defineConfig } from "vite";
import { appConfig } from "@jon49/sw/vite.js";
// @ts-ignore: plain JavaScript, with no types.
import compactHtml from "@jon49/web/compact-html.js";

let root = path.resolve(import.meta.dirname, "src");
let app = appConfig({
  name: "soccer",
  root,
  outDir: path.resolve(import.meta.dirname, "deploy"),
  port: 8009,
  api: process.env.SOCCER_API ?? "http://localhost:4000",
  linked: ["apple-touch-icon.png"],
});

export default defineConfig({
  ...app,
  plugins: [compactHtml({ root: root + "/" }), ...app.plugins],
});
