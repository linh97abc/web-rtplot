<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Plot, type RendererKind } from 'rtplot'
import { themeFor } from '../theme'
import { categories, items, type GalleryItem } from './index'

const props = defineProps<{ dark: boolean; renderer: RendererKind }>()

const wanted = new URLSearchParams(location.search).get('item')
const current = shallowRef<GalleryItem | undefined>(items.find((i) => i.id === wanted) ?? items[0])
const showSource = ref(false)
const error = ref('')
const stage = ref<HTMLDivElement>()
const toolbar = ref<HTMLDivElement>()

let plots: Plot[] = []
let cleanup: (() => void) | void

function close() {
  cleanup?.()
  cleanup = undefined
  for (const p of plots) p.destroy()
  plots = []
}

function open() {
  close()
  const item = current.value
  if (!item || !stage.value || !toolbar.value) return
  error.value = ''
  toolbar.value.replaceChildren()
  const host = document.createElement('div')
  host.className = 'gallery-host'
  stage.value.replaceChildren(host)
  const theme = themeFor(props.dark)
  try {
    cleanup = item.setup(host, {
      dark: props.dark,
      renderer: props.renderer,
      theme,
      toolbar: toolbar.value,
      createPlot(el, opts) {
        const p = new Plot(el, { theme, renderer: props.renderer, ...opts })
        plots.push(p)
        return p
      },
    })
  } catch (e) {
    error.value = String(e)
    console.error(e)
  }
  // for trying things out in the browser console
  Object.assign(window, { __plots: plots })
}

function select(item: GalleryItem) {
  current.value = item
  const u = new URL(location.href)
  u.searchParams.set('item', item.id)
  history.replaceState(null, '', u)
}

onMounted(open)
watch([current, () => props.dark, () => props.renderer], () => nextTick(open))
onBeforeUnmount(close)
</script>

<template>
  <div class="gallery">
    <aside>
      <section v-for="c in categories" :key="c.name">
        <h3>{{ c.name }}</h3>
        <a
          v-for="i in c.items"
          :key="i.id"
          :href="`?tab=gallery&item=${i.id}`"
          :class="{ active: i === current }"
          @click.prevent="select(i)"
        >{{ i.title }}</a>
      </section>
    </aside>
    <div class="page">
      <div class="head">
        <p class="hint">{{ current?.description }}</p>
        <button @click="showSource = !showSource">{{ showSource ? 'Hide source' : 'Show source' }}</button>
      </div>
      <p v-if="error" class="error">{{ error }}</p>
      <div ref="toolbar" class="toolbar" />
      <div class="body">
        <div ref="stage" class="stage" />
        <pre v-if="showSource">{{ current?.source }}</pre>
      </div>
    </div>
  </div>
</template>

<style scoped>
.gallery { display: flex; height: 100%; gap: 16px; }
aside { flex: none; width: 200px; overflow-y: auto; }
h3 { margin: 12px 0 4px; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; opacity: .6; }
section:first-child h3 { margin-top: 0; }
aside a { display: block; padding: 3px 8px; border-radius: 4px; color: inherit; text-decoration: none; }
aside a:hover { background: #8882; }
aside a.active { background: var(--accent); color: #fff; }
.page { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; min-height: 26px; }
.head button { flex: none; }
.toolbar:empty { display: none; }
.error { margin: 0; color: #d62728; }
.body { flex: 1; min-height: 0; display: flex; gap: 8px; }
.stage { flex: 1; min-width: 0; position: relative; border: 1px solid #8883; border-radius: 6px; overflow: hidden; }
.stage :deep(.gallery-host) { position: absolute; inset: 0; }
pre { flex: 1; min-width: 0; margin: 0; padding: 8px; overflow: auto; border: 1px solid #8883; border-radius: 6px; font-size: 12px; }
</style>
