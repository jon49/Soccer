import { type PlayData, subMark } from "./shared.js";
import { html } from "../../../../compiler/runtime.js";
import { when } from "../../data/utils.js";

export function outPlayersView({ outPlayers, isGameInPlay, fairShareAttrs }: PlayData) {
  return outPlayers.map(
    (x) => html`
<li>
    <button type=button class="bench-item game-shader" data-player-id="${x.playerId}" data-status=out>
        <span class=player-name>${x.name} ${x.number}$${subMark(x)}</span>
        <span
            class=player-time
            _load="gameTimer"
            data-total="${x.calc.total()}"
            data-game-total="${x.calc.gameCalc.total()}"
            $${when(isGameInPlay, () => `data-game-start="${x.calc.gameCalc.getLastStartTime()}"`)}
            $${fairShareAttrs}
            data-static>00:00</span>
    </button>
</li>`,
  );
}
