<script setup lang="ts">
import { ref, watch, watchEffect } from 'vue'
import type { RendererKind } from 'rtplot'
import StreamDemo from './demos/StreamDemo.vue'
import StaticDemo from './demos/StaticDemo.vue'
import GalleryDemo from './gallery/GalleryDemo.vue'

type Tab = 'stream' | 'static' | 'gallery'
const query = new URLSearchParams(location.search)
// can be preset in the URL: ?tab=gallery&item=<file name in gallery/items>
const wanted = query.get('tab')
const tab = ref<Tab>(wanted === 'static' || wanted === 'gallery' ? wanted : 'stream')
const dark = ref(false)
// choose the drawing backend; can be preset in the URL: ?renderer=canvas2d
const renderer = ref<RendererKind>(query.get('renderer') === 'canvas2d' ? 'canvas2d' : 'webgl')
function setQuery(key: string, value: string) {
  const u = new URL(location.href)
  u.searchParams.set(key, value)
  history.replaceState(null, '', u)
}
watch(renderer, (r) => setQuery('renderer', r))
watch(tab, (t) => setQuery('tab', t))
watchEffect(() => document.body.classList.toggle('dark', dark.value))
</script>

<template>
  <div class="app">
    <header>
      <strong>rtplot</strong>
      <nav>
        <button :class="{ active: tab === 'stream' }" @click="tab = 'stream'">Realtime streaming</button>
        <button :class="{ active: tab === 'static' }" @click="tab = 'static'">Static data, millions of points</button>
        <button :class="{ active: tab === 'gallery' }" @click="tab = 'gallery'">Gallery</button>
      </nav>
      <label class="theme">
        Renderer
        <select v-model="renderer">
          <option value="webgl">WebGL</option>
          <option value="canvas2d">Canvas 2D</option>
        </select>
      </label>
      <label class="theme-dark"><input v-model="dark" type="checkbox" /> Dark mode</label>
    </header>
    <main>
      <!-- KeepAlive: switching tabs keeps the generated data -->
      <KeepAlive>
        <StreamDemo v-if="tab === 'stream'" :dark="dark" :renderer="renderer" />
        <StaticDemo v-else-if="tab === 'static'" :dark="dark" :renderer="renderer" />
      </KeepAlive>
      <GalleryDemo v-if="tab === 'gallery'" :dark="dark" :renderer="renderer" />
    </main>
  </div>
</template>

<style scoped>
.app { display: flex; flex-direction: column; height: 100%; }
header { display: flex; align-items: center; gap: 16px; padding: 8px 16px; border-bottom: 1px solid #8883; }
nav { display: flex; gap: 4px; }
nav button.active { background: #1f77b4; border-color: #1f77b4; color: #fff; }
.theme { margin-left: auto; display: inline-flex; gap: 6px; align-items: center; }
.theme-dark { display: inline-flex; gap: 6px; align-items: center; }
main { flex: 1; min-height: 0; padding: 12px 16px; }
</style>
