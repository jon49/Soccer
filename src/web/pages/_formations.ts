// Formations: the templates a team's formation can start from, and the SVG
// that draws one (pages/positions.page.tsx, pages/templates.page.tsx).

export const templates = {
  "4": [
    [1, 2, 1],
    [1, 1, 2],
  ],
  "7": [
    [1, 3, 2, 1],
    [1, 2, 3, 1],
    [2, 2, 2, 1],
  ],
  "9": [
    [2, 3, 3, 1],
    [3, 3, 2, 1],
    [2, 4, 2, 1],
    [3, 2, 3, 1],
  ],
  "11": [
    [2, 4, 4, 1],
    [3, 3, 4, 1],
    [2, 5, 3, 1],
    [1, 3, 2, 4, 1],
    [3, 4, 3, 1],
  ],
};

export type PossibleTemplatePlayerCounts = keyof typeof templates;

export function getNumberOfPlayers(numberOfPlayers: number): PossibleTemplatePlayerCounts {
  let count = String(numberOfPlayers);
  return count in templates ? (count as PossibleTemplatePlayerCounts) : "4";
}

// Rows run down from the top. A template keeps the top clear for its name;
// the preview spreads them over the whole pitch.
function getCircles({
  count,
  y,
  total,
  spread,
}: {
  count: number;
  y: number;
  total: number;
  spread?: boolean;
}) {
  let x = Math.round(1e4 / (count + 1)) / 100;
  let cy = spread ? (100 * (y - 0.5)) / total : 90 * (y / total);
  let circles = "";
  for (let i = 0; i < count; i++) {
    circles += `<circle cx="${x * (i + 1)}%" cy="${cy}%" r="3%" fill="currentColor" />`;
  }
  return circles;
}

// Defenders first, as formations are named: "1-2-1". With four or more rows
// the last is the goalkeeper, who isn't counted.
export function formationName(positions: number[]) {
  return positions.length === 3
    ? [...positions].reverse().join("-")
    : [...positions].reverse().slice(1).join(" - ");
}

// The formation's SVG, as HTML: made only from numbers.
export function formationSvg(positions: number[], { preview = false } = {}) {
  let total = positions.length;
  let circles = positions
    .map((count, i) => getCircles({ count, y: i + 1, total, spread: preview }))
    .join("");
  let name = preview
    ? ""
    : `<text x="1%" y="10%" fill="currentColor" font-weight="bold" font-size="20">${formationName(positions)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">${name}${circles}</svg>`;
}
