/** Default colors, handed out in order to plottables created without a color */
export const PALETTE = ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#17becf', '#bcbd22', '#7f7f7f']
let paletteIndex = 0

export function nextColor(): string {
  return PALETTE[paletteIndex++ % PALETTE.length]
}

/** Position of the next color, starting at 1 (used for default names such as "Series 3") */
export function nextColorNumber(): number {
  return paletteIndex + 1
}
