import { CandlestickSeries, DateTimeTicks, FillY, Legend, OhlcSeries, SignalSeries, bollingerBands, movingAverage, type PriceBar } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Candlestick and OHLC'
export const category = 'Areas and matrices'
export const order = 470
export const description =
  'Top: trading days only, without gaps, with a moving average and Bollinger bands; the last bar is live. Bottom: the same prices as OHLC bars on a date axis, with gaps at weekends.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateRows: '3fr 2fr' })
  let seed = 11
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5
  const bars: PriceBar[] = []
  let price = 100
  const date = new Date(2024, 0, 1)
  while (bars.length < 120) {
    if (date.getDay() % 6 !== 0) {
      const open = price, close = open + random() * 6
      bars.push({ time: +date, open, close, high: Math.max(open, close) + Math.abs(random()) * 3, low: Math.min(open, close) - Math.abs(random()) * 3 })
      price = close
    }
    date.setDate(date.getDate() + 1)
  }

  const top = ctx.createPlot(host.appendChild(document.createElement('div')), { title: 'Gapless candlesticks', yLabel: 'Price' })
  const candles = new CandlestickSeries({ name: 'Price', bars, gapless: true })
  top.xAxis.ticks = candles.indexTicks()
  const { middle, upper, lower } = bollingerBands(candles.closes, 20)
  top.add(new FillY({ name: 'Bollinger (20, 2)', color: '#1f77b4', y1: upper, y2: lower, fillColor: 'rgba(31,119,180,0.12)' }))
  top.add(new SignalSeries({ name: 'SMA 20', color: '#1f77b4', ys: middle, markers: false }))
  top.add(new SignalSeries({ name: 'SMA 5', color: '#ff7f0e', ys: movingAverage(candles.closes, 5), markers: false }))
  top.add(candles)
  top.add(new Legend({ alignment: 'upper-left' }))

  const bottom = ctx.createPlot(host.appendChild(document.createElement('div')), { title: 'OHLC on a date axis', yLabel: 'Price', xAxis: { ticks: new DateTimeTicks() } })
  bottom.add(new OhlcSeries({ name: 'Price', bars }))

  const timer = setInterval(() => candles.updateLast(candles.bars[candles.count - 1].close + (Math.random() - 0.5) * 0.8), 200)
  return () => clearInterval(timer)
}
