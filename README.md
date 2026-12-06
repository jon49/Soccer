# Soccer

Track your players' time on and off the field and the positions they play,
so everyone gets a fair share of the game.

- Teams and players, and a formation of positions for each team.
- Games: set the lineup, run the clock, sub players in groups or one at a
  time, and record goals. Each player's time and positions are tracked as you go.
- Stats for the season: time played, positions played and points. You can
  choose which stats to count, and switch to basketball scoring.
- Publish a team's schedule as a web page that families can open, with the
  scores filled in as games end.
- Share a team with other coaches. Everyone's changes sync.

It works offline, so a weak signal at the field doesn't matter. Signing in
backs your data up and syncs it between devices.

Use it at <https://soccer.jnyman.com>.

## How it's built

It's an offline-first progressive web app. Its pages render in the browser
from IndexedDB and sync with the server, an [ImageBase](https://github.com/jon49/Imagebase) instance of its own, and a
small service worker keeps it working offline. The pages are typed `.tsx`
function components, compiled into templates and bindings, with their
functions lifted out to module level and given the instance's context, by
the compiler in [`compiler/`](compiler/README.md), from
[timer](https://github.com/jon49/timer/tree/master/src/tsx-context). The rest
of the app layer is shared with [weight](https://github.com/jon49/WeightTracker) through
`@jon49/web` and `@jon49/sw`.

[`native/`](native/README.md) is a second client, written in V for Linux
desktop and Android. It stores the same records and syncs with the same
server, so the web and native clients share data.

## Development

The sibling repos `../ImageBase`, `../jon49-web` and `../jon49-sw` need to
be checked out next to this one.

```sh
npm install
npm run start:full   # the app on :8009, with its own ImageBase server on :4000
npm run check        # typecheck
npm test             # unit tests
npm run e2e          # Playwright tests against the real app
npm run build        # production build into ./deploy
```

`tasks/` has a script for each job you run by hand: the native builds,
installing the APK, the Android emulator, phone logs, the contrast check
and measuring speed on a phone. [`CLAUDE.md`](CLAUDE.md) explains the
architecture and every command in more detail.

## License

[MIT](LICENSE)
