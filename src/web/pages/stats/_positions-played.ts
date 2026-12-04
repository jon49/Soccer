import type { StatsView } from "./shared.js";
import type { Table } from "./_table.js";

export async function timePlayed(o: StatsView): Promise<Table> {
  let [positionPlayerStats, playerIdList, positions, playerMap] = await Promise.all([
    o.positionPlayerStats(),
    o.playerIdList(),
    o.positions(),
    o.playerMap(),
  ]);

  return {
    title: "Positions Played (Hours:Minutes:Seconds)",
    columns: [...positions, "Total"],
    games: [],
    rows: playerIdList.map((playerId) => {
      let times = positions.map((position) => positionPlayerStats[position]?.[playerId]?.time);
      let total = times.reduce((acc: number, x) => acc + (x ?? 0), 0);
      return {
        name: playerMap.get(playerId) ?? "",
        cells: [
          ...times.map((x) => (x == null ? "" : millisecondsToHourMinutes(x))),
          millisecondsToHourMinutes(total),
        ],
      };
    }),
  };
}

function millisecondsToHourMinutes(milliseconds: number) {
  let seconds = Math.floor(milliseconds / 1e3);
  let minutes = Math.floor(seconds / 60);
  let hours = Math.floor(minutes / 60);
  minutes -= hours * 60;
  seconds -= minutes * 60 + hours * 60 * 60;
  return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
}
