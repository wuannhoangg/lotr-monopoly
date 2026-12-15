// Tile index -> 2D artwork at public/tiles/<index>.webp (320x240, 4:3). Only indexes listed here are loaded; the
// rest use the generated card art (zone colour + glyph). Add an index when its file is shipped.
export const TILE_IMAGES: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39];

export function tileImageUrl(index: number): string {
  return `${import.meta.env.BASE_URL}tiles/${index}.webp`;
}
