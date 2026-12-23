<script setup lang="ts">
import { markRaw, nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import PlotView from '../components/PlotView.vue'
import Icon from '../components/Icon.vue'
import { LinkGroup, SignalSeries, type Series, type RendererKind } from 'rtplot'

const props = defineProps<{ dark: boolean; renderer: RendererKind }>()

const pointsPerSeries = ref(1_000_000)
const linkX = ref(true)
const linkY = ref(false)
const busy = ref(false)
const buildInfo = ref('')

const SR = 1000 // 1 kHz → 5 million points ≈ 83 minutes of data

// seeded random number generator so the data is reproducible
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
}

/** Signal with detail at many time scales: slow trend + oscillation + noise + rare spikes */
function makeSignal(n: number, seed: number, freqs: number[]) {
  const r = rng(seed)
  const y = new Float32Array(n)
  // sine oscillation by rotation (faster than calling Math.sin tens of millions of times)
  const m = freqs.length
  const c = new Float64Array(m), s = new Float64Array(m), cs = new Float64Array(m), sn = new Float64Array(m)
  for (let k = 0; k < m; k++) {
    const w = (2 * Math.PI * freqs[k]) / SR
    cs[k] = Math.cos(w); sn[k] = Math.sin(w)
    c[k] = Math.cos(k); s[k] = Math.sin(k)
  }
  let drift = 0
  for (let i = 0; i < n; i++) {
    let v = 0
    for (let k = 0; k < m; k++) {
      v += s[k] / (k + 1)
      const nc = c[k] * cs[k] - s[k] * sn[k]
      s[k] = s[k] * cs[k] + c[k] * sn[k]
      c[k] = nc
    }
    drift += (r() - 0.5) * 0.01
    v += drift + (r() - 0.5) * 0.3
    if (r() < 2e-6) v += (r() - 0.5) * 12 // rare spikes, only clearly visible when zoomed in
    y[i] = v
  }
  return y
}

const top = shallowRef<Series[]>([])
const middle = shallowRef<Series[]>([])
const bottom = shallowRef<Series[]>([])

async function build() {
  busy.value = true
  buildInfo.value = ''
  top.value = middle.value = bottom.value = []
  await nextTick()
  await new Promise((r) => setTimeout(r, 30)) // give the UI time to show "Generating data…"
  const n = pointsPerSeries.value
  const t0 = performance.now()

  const sig = (name: string, color: string, seed: number, freqs: number[]) =>
    markRaw(new SignalSeries({ name, color, ys: makeSignal(n, seed, freqs), sampleRate: SR }))

  top.value = [
    sig('Sensor A', '#1f77b4', 1, [0.01, 0.5, 13]),
    sig('Sensor B', '#ff7f0e', 2, [0.003, 1.7, 50]),
    sig('Sensor C', '#2ca02c', 3, [0.02, 0.2, 7]),
  ]
  middle.value = [
    sig('Current', '#d62728', 4, [0.005, 2, 60]),
    sig('Voltage', '#9467bd', 5, [0.001, 0.05, 120]),
  ]

  // SignalXY: uneven sampling (x increases, but with random steps)
  const nXY = Math.floor(n / 2)
  const xs = new Float64Array(nXY)
  const r = rng(9)
  let x = 0
  for (let i = 0; i < nXY; i++) {
    x += (0.5 + r() * 3) / SR
    xs[i] = x
  }
  const ys = makeSignal(nXY, 6, [0.004, 0.3, 9])
  bottom.value = [markRaw(new SignalSeries({ name: 'Uneven sampling (XY)', color: '#17becf', xs, ys }))]

  const total = n * 5 + nXY
  buildInfo.value = `Generated ${total.toLocaleString('en-US')} points in ${((performance.now() - t0) / 1000).toFixed(2)} s`
  busy.value = false
  await nextTick()
  applyLink()
}

// ---- linking ----
const link = new LinkGroup()
const v1 = ref<InstanceType<typeof PlotView>>()
const v2 = ref<InstanceType<typeof PlotView>>()
const v3 = ref<InstanceType<typeof PlotView>>()
function applyLink() {
  link.clear()
  for (const v of [v1.value, v2.value, v3.value]) {
    if (v?.plot && (linkX.value || linkY.value)) link.add(v.plot, { x: linkX.value, y: linkY.value })
  }
}
watch([linkX, linkY], applyLink)
watch(() => props.renderer, async () => {
  await nextTick()
  applyLink()
})

onMounted(build)
</script>

<template>
  <div class="demo">
    <div class="toolbar">
      <label>
        Points per signal
        <select v-model.number="pointsPerSeries" :disabled="busy">
          <option :value="100_000">100 thousand</option>
          <option :value="1_000_000">1 million</option>
          <option :value="5_000_000">5 million</option>
          <option :value="10_000_000">10 million</option>
        </select>
      </label>
      <button :disabled="busy" @click="build"><Icon name="refresh" /> Regenerate data</button>
      <label><input v-model="linkX" type="checkbox" /> Link X axes</label>
      <label><input v-model="linkY" type="checkbox" /> Link Y axes</label>
      <span class="muted">{{ busy ? 'Generating data…' : buildInfo }}</span>
    </div>
    <p class="hint">
      Wheel: zoom X · Shift + wheel: zoom Y · Ctrl + wheel: zoom both · Left drag: pan · Right drag: zoom ·
      Alt + drag / middle drag: box zoom · Double-click: auto-scale · Click a signal name to show/hide it
    </p>
    <div class="plots">
      <PlotView ref="v1" :key="'1' + renderer" :renderer="renderer" :series="top" :dark="dark" title="3 signals on 1 plot" y-label="Value" />
      <PlotView ref="v2" :key="'2' + renderer" :renderer="renderer" :series="middle" :dark="dark" title="2 signals" />
      <PlotView ref="v3" :key="'3' + renderer" :renderer="renderer" :series="bottom" :dark="dark" title="SignalXY" x-label="Time (s)" />
    </div>
  </div>
</template>

<style scoped>
.demo {
  display: flex;
  flex-direction: column;
  height: 100%;
  gap: 8px;
}
.plots {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-rows: 1.3fr 1fr 1fr;
  gap: 8px;
}
</style>
