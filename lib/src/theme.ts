export interface PlotTheme {
  background: string
  plotBackground: string
  grid: string
  axis: string
  text: string
  /** CSS font (shorthand) for axis labels, cursor coordinates and status text */
  font: string
  /** CSS font for the title; default '600 12px system-ui, sans-serif' */
  titleFont?: string
  /** CSS font for the subtitle; default: `font` */
  subtitleFont?: string
  /** Grid lines at minor ticks, where they are turned on; default: `grid` at half opacity */
  gridMinor?: string
}

export const lightTheme: PlotTheme = {
  background: '#ffffff',
  plotBackground: '#ffffff',
  grid: '#e6e6e6',
  axis: '#555555',
  text: '#333333',
  font: '11px system-ui, sans-serif',
}

export const darkTheme: PlotTheme = {
  background: '#1e1e22',
  plotBackground: '#16161a',
  grid: '#2c2c33',
  axis: '#888892',
  text: '#c8c8d0',
  font: '11px system-ui, sans-serif',
}
