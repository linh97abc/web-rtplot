import { darkTheme, lightTheme, type PlotTheme } from 'rtplot'

// same font as the UI (Inter, bundled in main.ts) → plot text looks the same in every browser
const FONT_FAMILY = "'Inter Variable', system-ui, sans-serif"

export const themeFor = (dark: boolean): PlotTheme => ({
  ...(dark ? darkTheme : lightTheme),
  font: `11px ${FONT_FAMILY}`,
  titleFont: `600 12px ${FONT_FAMILY}`,
})
