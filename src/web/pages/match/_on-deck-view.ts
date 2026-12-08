import { type PlayData, subMark } from "./shared.js";
import { html } from "../../../../compiler/runtime.js";
import { when } from "../../data/utils.js";

export function onDeckView({ onDeckPlayers }: PlayData) {
  let onDeckWithoutPosition = onDeckPlayers.filter((x) => x.status.targetPosition == null);

  return onDeckWithoutPosition.map(
    (x) => html`
<li>
    <button type=button class=bench-item data-player-id="${x.playerId}" data-status=onDeck>
        <span class=player-name>${x.name}$${when(x.number, (x) => ` ${x}`)}$${subMark(x)}</span>
        <span class=tag>on deck</span>
    </button>
</li>`,
  );
}
