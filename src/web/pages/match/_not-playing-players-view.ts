import { type PlayData, subMark } from "./shared.js";
import { html } from "../../../../compiler/runtime.js";
import { when } from "../../data/utils.js";

// Styled like bench players; tapping one puts them back on the bench.
export function notPlayingPlayersView({ notPlayingPlayers, isGameInPlay }: PlayData) {
  return notPlayingPlayers.map(
    (x) => html`
<li>
    <button
        type=button
        class="bench-item game-shader"
        _click=backIn
        data-back-in="${x.playerId}"
        aria-label="Place ${x.name} back on the bench."
        >
        <span class=player-name>${x.name} ${x.number}$${subMark(x)}</span>
        <span
            class=player-time
            _load="gameTimer"
            data-total="${x.calc.total()}"
            data-game-total="${x.calc.gameCalc.total()}"
            $${when(isGameInPlay, () => `data-game-start="${x.calc.gameCalc.getLastStartTime()}"`)}
            data-static>00:00</span>
    </button>
</li>`,
  );
}
