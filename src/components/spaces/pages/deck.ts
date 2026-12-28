/** The lost pages: which one lies where, this time. Shuffled at every visit. */
/** The numbers of the pictures. The ones that are not here were taken out by their author. */
const PAGES = [0, 1, 2, 3, 6, 8, 11, 12, 14, 15, 16];

const deck: number[] = [];
const lying = new Map<string, number>();

/** The page that lies on a spot. It stays there until the site is loaded again. */
export function pageAt(spot: string) {
  const known = lying.get(spot);
  if (known !== undefined) return known;
  if (!deck.length) {
    deck.push(...PAGES);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
  }
  const page = deck.pop()!;
  lying.set(spot, page);
  return page;
}
