<script setup lang="ts">
import { markRaw, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import PlotView from '../components/PlotView.vue'
import Icon from '../components/Icon.vue'
import { LinkGroup, StreamSeries, type RendererKind } from 'rtplot'
import { inTauri, startRustStream, stopRustStream } from './rustSource'

const props = defineProps<{ dark: boolean; renderer: RendererKind }>()

const sampleRate = ref(10_000)
const running = ref(true)
const linked = ref(true)
const windowSec = 5
/** Data source: simulated in JS, or the Rust backend when running in the Tauri app */
const source = ref<'js' | 'rust'>(inTauri ? 'rust' : 'js')

// ---- create series (not reactive) ----
function makeSeries(sr: number) {
  const cap = sr * 60 // keep the last 60 seconds
  const mk = (name: string, color: string) => markRaw(new StreamSeries({ name, color, capacity: cap, sampleRate: sr }))
  return {
    top: [mk('3 Hz sine + noise', '#1f77b4'), mk('7 Hz sine', '#ff7f0e'), mk('1 Hz square wave', '#2ca02c')],
    bottom: [mk('chirp', '#d62728'), mk('random walk', '#9467bd')],
  }
}
const series = ref(makeSeries(sampleRate.value))

// ---- simulated data generator ----
let t0 = performance.now()
let produced = 0
let walk = 0
let timer = 0
const rate = ref(0)

function generate() {
  if (!running.value || source.value !== 'js') return
  const sr = sampleRate.value
  const due = Math.floor(((performance.now() - t0) / 1000) * sr)
  const n = Math.min(due - produced, sr) // at most 1 second per call
  if (n <= 0) return
  const a = new Float32Array(n), b = new Float32Array(n), c = new Float32Array(n)
  const d = new Float32Array(n), e = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = (produced + i) / sr
    a[i] = Math.sin(2 * Math.PI * 3 * t) + (Math.random() - 0.5) * 0.4
    b[i] = 0.6 * Math.sin(2 * Math.PI * 7 * t)
    c[i] = (t % 1) < 0.5 ? 0.8 : -0.8
    const ft = t % 4
    d[i] = Math.sin(2 * Math.PI * (1 + 10 * ft) * ft)
    walk += (Math.random() - 0.5) * 0.05
    walk *= 0.9999
    e[i] = walk
  }
  produced += n
  const s = series.value
  s.top[0].push(a); s.top[1].push(b); s.top[2].push(c)
  s.bottom[0].push(d); s.bottom[1].push(e)
}

function resetGenerator() {
  t0 = performance.now()
  produced = 0
  walk = 0
}

// ---- Rust source (Tauri) ----
function onRustChunk(ch: Float32Array[], n: number) {
  const s = series.value
  s.top[0].push(ch[0]); s.top[1].push(ch[1]); s.top[2].push(ch[2])
  s.bottom[0].push(ch[3]); s.bottom[1].push(ch[4])
  produced += n
}
const rustError = ref('')
/** Start/stop the Rust stream to match the current state */
async function syncRust() {
  if (!inTauri) return
  try {
    rustError.value = ''
    if (running.value && source.value === 'rust') await startRustStream(sampleRate.value, produced, onRustChunk)
    else await stopRustStream()
  } catch (e) {
    rustError.value = String(e)
  }
}

watch(running, (r) => {
  // continue from where it stopped (no jump in time)
  if (r) t0 = performance.now() - (produced / sampleRate.value) * 1000
  syncRust()
})
watch(source, () => {
  t0 = performance.now() - (produced / sampleRate.value) * 1000
  syncRust()
})
watch(sampleRate, async (sr) => {
  series.value = makeSeries(sr)
  resetGenerator()
  syncRust()
  await nextTick() // wait for PlotView to be recreated, then link again
  applyLink()
})

let lastProduced = 0
let rateTimer = 0
onMounted(() => {
  syncRust()
  timer = window.setInterval(generate, 10)
  rateTimer = window.setInterval(() => {
    rate.value = (produced - lastProduced) * 5 * 5 // 5 channels, 5 times per second
    lastProduced = produced
  }, 200)
})
onBeforeUnmount(() => {
  if (inTauri) stopRustStream().catch(() => {})
  clearInterval(timer)
  clearInterval(rateTimer)
})

// ---- X axis linking ----
const link = new LinkGroup()
const topView = ref<InstanceType<typeof PlotView>>()
const bottomView = ref<InstanceType<typeof PlotView>>()
function applyLink() {
  link.clear()
  if (!linked.value) return
  const a = topView.value?.plot, b = bottomView.value?.plot
  if (a) link.add(a, { x: true })
  if (b) link.add(b, { x: true })
}
onMounted(applyLink)
watch(() => props.renderer, async () => {
  await nextTick() // PlotView is recreated with the new backend → link again
  applyLink()
})
watch(linked, applyLink)
</script>

<template>
  <div class="demo">
    <div class="toolbar">
      <button @click="running = !running"><Icon :name="running ? 'pause' : 'play'" />{{ running ? 'Pause' : 'Run' }}</button>
      <label>
        Sample rate
        <select v-model.number="sampleRate">
          <option :value="1000">1 kHz</option>
          <option :value="10000">10 kHz</option>
          <option :value="50000">50 kHz</option>
          <option :value="200000">200 kHz</option>
        </select>
      </label>
      <label>
        Data source
        <select v-model="source" :title="inTauri ? '' : 'Only available in the Tauri app (npm run tauri dev)'">
          <option value="js">Simulated (JS)</option>
          <option value="rust" :disabled="!inTauri">Rust (Tauri){{ inTauri ? '' : ' — needs the Tauri app' }}</option>
        </select>
      </label>
      <label><input v-model="linked" type="checkbox" /> Link X axes</label>
      <span class="muted">{{ rate.toLocaleString('en-US') }} samples/s (5 channels)</span>
      <span v-if="rustError" class="error">Rust error: {{ rustError }}</span>
    </div>
    <p class="hint">
      Wheel: change the time window · <b>Shift + wheel</b> or wheel over the Y axis: zoom vertically (keeps running) ·
      Left drag: pan (horizontal drag stops following, vertical drag does not) · Double-click: auto-scale and resume following
    </p>
    <div class="plots">
      <PlotView
        ref="topView"
        :key="'t' + sampleRate + renderer"
        :renderer="renderer"
        :series="series.top"
        :follow-window="windowSec"
        :dark="dark"
        title="Channels 1–3"
        x-label="Time (s)"
        y-label="Amplitude"
      />
      <PlotView
        ref="bottomView"
        :key="'b' + sampleRate + renderer"
        :renderer="renderer"
        :series="series.bottom"
        :follow-window="windowSec"
        :dark="dark"
        title="Channels 4–5"
        x-label="Time (s)"
      />
    </div>
  </div>
</template>

<style scoped>
.error {
  color: #d62728;
}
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
  grid-template-rows: 1fr 1fr;
  gap: 8px;
}
</style>
