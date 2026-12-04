import type { StatsView } from "./shared.js";
import type { Table } from "./_table.js";

export async function playerPoints(o: StatsView): Promise<Table> {
  let [playerIdList, playerMap, games] = await Promise.all([
    o.playerIdList(),
    o.playerMap(),
    o.playedGames(),
  ]);

  return {
    title: "Player Points",
    columns: ["Total Points"],
    games: games.map((x) => x.game),
    rows: playerIdList.map((playerId) => {
      let perGame = games.map(({ players }) => {
        let pg = players.find((x) => x.playerId === playerId);
        if (!pg) return 0;
        return pg.stats.reduce((acc, s) => acc + (s.count || 0), 0);
      });
      let total = perGame.reduce((acc, v) => acc + v, 0);
      let show = (x: number) => (x === 0 ? "-" : String(x));
      return { name: playerMap.get(playerId) ?? "", cells: [show(total), ...perGame.map(show)] };
    }),
  };
}
