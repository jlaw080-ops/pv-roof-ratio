import { open2x2, close, dilate, fillHoles, removeSmallComponents } from './morphology.js';

function grid(rows: string[]): Uint8Array {
  const w = rows[0].length;
  const out = new Uint8Array(w * rows.length);
  rows.forEach((r, y) => [...r].forEach((c, x) => (out[y * w + x] = c === '#' ? 1 : 0)));
  return out;
}
function sum(a: Uint8Array): number {
  let s = 0;
  for (const v of a) s += v;
  return s;
}

describe('morphology', () => {
  it('open2x2 keeps only pixels in fully-set 2x2 blocks', () => {
    expect(open2x2(grid(['#..', '.##', '.##']), 3, 3)).toEqual(grid(['...', '.##', '.##']));
  });

  it('removeSmallComponents drops 4-connected blobs below minPx', () => {
    expect(removeSmallComponents(grid(['#..', '..#', '..#']), 3, 3, 2)).toEqual(grid(['...', '..#', '..#']));
  });

  it('fillHoles fills enclosed 0-pixels only', () => {
    expect(fillHoles(grid(['###', '#.#', '###']), 3, 3)).toEqual(grid(['###', '###', '###']));
  });

  it('dilate grows each set pixel into its k×k window', () => {
    expect(sum(dilate(grid(['.....', '.....', '..#..', '.....', '.....']), 5, 5, 3))).toBe(9);
  });

  it('close bridges one-pixel gaps and erodes at the border', () => {
    expect(close(grid(['.....', '.#.#.', '.....']), 5, 3, 3)).toEqual(grid(['.....', '.###.', '.....']));
  });
});
