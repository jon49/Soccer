import { getCurrentTotal } from "../match/state-logic.js";
import type { StatsView } from "./shared.js";
import type { Table } from "./_table.js";

export async function percentagePlayed(o: StatsView): Promise<Table> {
  let [playerIdList, playerMap, games] = await Promise.all([
    o.playerIdList(),
    o.playerMap(),
    o.playedGames(),
  ]);

  let gameTimes = new Map<number, number>();
  for (let { state } of games) {
    gameTimes.set(state.gameId, getCurrentTotal(state.gameTime));
  }

  return {
    title: "Average Percentage of Games Played",
    columns: ["Total Games", "% Played"],
    games: games.map((x) => x.game),
    rows: playerIdList.map((playerId) => {
      let playerGames = games.map(({ players }) => players.find((x) => x.playerId === playerId));
      let { rate, total } = playerGames.reduce(
        (acc, val) => {
          if ((val?.gameTime.length ?? 0) > 0) {
            let totalTime = getCurrentTotal(val?.gameTime ?? []);
            acc.rate.push(totalTime / (gameTimes.get(val?.gameId ?? 0) || 1));
            acc.total++;
          } else {
            acc.rate.push(0);
          }
          return acc;
        },
        { rate: [] as number[], total: 0 },
      );
      let percentagePlayed = (rate.reduce((acc, val) => acc + val, 0) / (total || 1)) * 100;
      return {
        name: playerMap.get(playerId) ?? "",
        cells: [
          String(total),
          percentagePlayed === 0 ? "-" : `${percentagePlayed.toFixed(0)}%`,
          ...rate.map((x) => (x === 0 ? "-" : `${(x * 100).toFixed(0)}%`)),
        ],
      };
    }),
  };
}
