import { Channel, invoke, isTauri } from '@tauri-apps/api/core'

/** true when the page is running inside the Tauri app (not a regular browser) */
export const inTauri = isTauri()

const CHANNELS = 5
let token = 0

/**
 * Receives data from the Rust backend (src-tauri/src/lib.rs) through a Tauri Channel.
 * Each packet is raw bytes: n samples of channel 0, n samples of channel 1, ... (f32 little-endian).
 * `onChunk` receives an array of 5 channels (subarrays, no copy) and the number of samples per channel.
 */
export async function startRustStream(sampleRate: number, startIndex: number, onChunk: (channels: Float32Array[], n: number) => void) {
  const my = ++token
  const ch = new Channel<ArrayBuffer | number[]>((msg) => {
    if (my !== token) return // late packet from a previous run
    const buf = msg instanceof ArrayBuffer ? msg : new Uint8Array(msg).buffer
    const all = new Float32Array(buf)
    const n = all.length / CHANNELS
    const chans: Float32Array[] = []
    for (let k = 0; k < CHANNELS; k++) chans.push(all.subarray(k * n, (k + 1) * n))
    onChunk(chans, n)
  })
  await invoke('start_stream', { sampleRate, startIndex, onData: ch })
}

export async function stopRustStream() {
  token++
  await invoke('stop_stream')
}
