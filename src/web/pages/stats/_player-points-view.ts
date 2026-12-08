import { gameColumnHeader, type StatsView } from "./shared.js";
import { html } from "../../../../compiler/runtime.js";

export async function playerPointsView(o: StatsView) {
  let [playerIdList, playerMap, games] = await Promise.all([
    o.playerIdList(),
    o.playerMap(),
    o.playedGames(),
  ]);

  return html`
    <h3>Player Points</h3>
    <div class=table-fade><div class="overflow-auto table-scroll">
    <table class="sticky striped">
        <thead>
            <tr>
                <th>Player</th>
                <th>Total Points</th>
                ${games.map(gameColumnHeader)}
            </tr>
        </thead>
        <tbody>
        ${playerIdList.map((playerId) => {
          let perGame = games.map(({ players }) => {
            let pg = players.find((x) => x.playerId === playerId);
            if (!pg) return 0;
            return pg.stats.reduce((acc, s) => acc + (s.count || 0), 0);
          });
          let total = perGame.reduce((acc, v) => acc + v, 0);

          return html`<tr><th>${playerMap.get(playerId)}</th>
            <td>${total === 0 ? "-" : total}</td>
            ${perGame.map((x) => html`<td>${x === 0 ? "-" : x}</td>`)}
          </tr>`;
        })}
        </tbody>
    </table>
    </div></div>`;
}
