import { dashPolyline } from './dash.js'
import { DIAMOND, DOT, EXTENT, SQUARE, TRIANGLE, type MarkerGeometry } from './markers.js'
import type { Raster } from './Raster.js'
import { FloatBuffer, parseColor, type Dash, type ItemColor, type Renderer } from './Renderer.js'
import { triangulate } from './triangulate.js'

const VS = `
attribute vec2 a_pos;
attribute vec4 a_extra; // color of the vertex, or texture coordinates in xy
uniform vec2 u_res;
varying vec4 v_extra;
void main() {
  v_extra = a_extra;
  // device pixels (top-left origin) → clip space
  gl_Position = vec4(a_pos.x / u_res.x * 2.0 - 1.0, 1.0 - a_pos.y / u_res.y * 2.0, 0.0, 1.0);
}`

/** 1 color for all vertices */
const FS = `
precision mediump float;
uniform vec4 u_color;
void main() {
  gl_FragColor = vec4(u_color.rgb * u_color.a, u_color.a);
}`

/** 1 color per vertex */
const FS_COLORED = `
precision mediump float;
varying vec4 v_extra;
void main() {
  gl_FragColor = vec4(v_extra.rgb * v_extra.a, v_extra.a);
}`

const FS_IMAGE = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec4 v_extra;
uniform sampler2D u_tex;
uniform float u_opacity;
void main() {
  gl_FragColor = texture2D(u_tex, v_extra.xy) * u_opacity;
}`

/** Markers are GL points: a square around the center, in which the fragment shader works out the shape */
const VS_MARKER = `
attribute vec2 a_pos;
attribute vec4 a_extra; // color
attribute float a_size;
uniform vec2 u_res;
uniform float u_width;
varying vec4 v_extra;
varying float v_box;
varying float v_r;
void main() {
  v_extra = a_extra;
  v_r = a_size * 0.5;
  v_box = ceil(a_size * ${EXTENT.toFixed(3)} + u_width * 2.0) + 2.0;
  gl_PointSize = v_box;
  gl_Position = vec4(a_pos.x / u_res.x * 2.0 - 1.0, 1.0 - a_pos.y / u_res.y * 2.0, 0.0, 1.0);
}`

const BODIES: MarkerGeometry['body'][] = ['none', 'circle', 'square', 'diamond', 'triangle']

/** d = distance to the edge of the shape in pixels, negative inside */
const FS_MARKER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec4 v_extra;
varying float v_box;
varying float v_r;
uniform float u_body;
uniform float u_open;
uniform float u_turn;
uniform float u_dot;
uniform float u_half; // half the line width
uniform float u_strokes;
uniform vec4 u_stroke[4];
void main() {
  vec2 p = (gl_PointCoord - 0.5) * v_box;
  float d = 1e4;
  if (u_body > 0.5) {
    if (u_body < 1.5) d = length(p) - v_r;
    else if (u_body < 2.5) d = max(abs(p.x), abs(p.y)) - v_r * ${SQUARE.toFixed(4)};
    else if (u_body < 3.5) d = (abs(p.x) + abs(p.y) - v_r * ${DIAMOND.toFixed(4)}) * 0.70711;
    else {
      vec2 q = u_turn < 0.5 ? p : u_turn < 1.5 ? vec2(p.x, -p.y) : u_turn < 2.5 ? p.yx : vec2(p.y, -p.x);
      d = max(q.y, abs(q.x) * 0.86603 - q.y * 0.5) - v_r * ${(TRIANGLE / 2).toFixed(4)};
    }
    if (u_open > 0.5) d = abs(d) - u_half;
  }
  if (u_dot > 0.5) d = min(d, length(p) - v_r * ${DOT.toFixed(3)});
  for (int i = 0; i < 4; i++) {
    if (float(i) >= u_strokes) break;
    vec2 a = u_stroke[i].xy * v_r, b = u_stroke[i].zw * v_r;
    float len = max(length(b - a), 1e-3);
    vec2 u = (b - a) / len, c = p - (a + b) * 0.5;
    d = min(d, max(abs(dot(c, u)) - len * 0.5, abs(c.x * u.y - c.y * u.x) - u_half));
  }
  float alpha = v_extra.a * clamp(0.5 - d, 0.0, 1.0);
  gl_FragColor = vec4(v_extra.rgb * alpha, alpha);
}`

const MARKER_UNIFORMS = ['u_width', 'u_body', 'u_open', 'u_turn', 'u_dot', 'u_half', 'u_strokes', 'u_stroke'] as const

/** Texture coordinates matching the vertex order of quad() */
const QUAD_UV = new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1])

interface Program {
  prog: WebGLProgram
  uRes: WebGLUniformLocation
}

/** Patterns that are empty, all 0 or invalid give a solid line, as on a 2D canvas */
const isDashed = (dash?: Dash): dash is Dash => !!dash && dash.some((k) => k > 0) && dash.every((k) => k >= 0 && k < Infinity)

/**
 * WebGL backend: every shape is split into triangles on the CPU and drawn with a small shader.
 * Each command (grid, 1 series...) is 1 drawArrays call, a few dozen per frame.
 * It draws directly on the GPU, so it avoids the bitmap upload step of Canvas 2D (which is slow on Firefox).
 */
export class WebGLRenderer implements Renderer {
  readonly kind = 'webgl' as const
  private canvas: HTMLCanvasElement
  private gl!: WebGLRenderingContext
  private solid!: Program
  private colored!: Program
  private textured!: Program
  private marker!: Program
  private uMarker!: Record<(typeof MARKER_UNIFORMS)[number], WebGLUniformLocation | null>
  private maxPointSize = 1
  private buf!: WebGLBuffer
  private extraBuf!: WebGLBuffer
  private sizeBuf!: WebGLBuffer
  private uColor!: WebGLUniformLocation
  private uOpacity!: WebGLUniformLocation
  private textures = new WeakMap<Raster, { tex: WebGLTexture; version: number; smooth: boolean | null }>()
  private tri = new FloatBuffer(1 << 16)
  /** RGBA bytes per vertex, used together with `tri` */
  private vertexColors = new Uint8Array(1 << 12)
  /** Mark of the last shape drawn with the stencil buffer (see flush) */
  private stencilRef = 0
  private clipped = false
  private lost = false
  private onLost = (e: Event) => {
    e.preventDefault()
    this.lost = true
  }
  private onRestored = () => {
    this.init()
    this.lost = false
    this.restoreCallback?.()
  }
  /** Set by Plot to redraw after the GPU restores the context */
  restoreCallback: (() => void) | null = null

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.init()
    canvas.addEventListener('webglcontextlost', this.onLost)
    canvas.addEventListener('webglcontextrestored', this.onRestored)
  }

  private init() {
    const opts: WebGLContextAttributes = { antialias: true, alpha: false, depth: false, stencil: true, premultipliedAlpha: true, preserveDrawingBuffer: false }
    const gl = (this.canvas.getContext('webgl2', opts) ?? this.canvas.getContext('webgl', opts)) as WebGLRenderingContext | null
    if (!gl) throw new Error('WebGL is not available')
    this.gl = gl
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!
      gl.shaderSource(sh, src)
      gl.compileShader(sh)
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error('Shader compile error: ' + gl.getShaderInfoLog(sh))
      return sh
    }
    const vs = compile(gl.VERTEX_SHADER, VS)
    const link = (fs: string, vsh = vs): Program => {
      const prog = gl.createProgram()!
      gl.attachShader(prog, vsh)
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs))
      gl.bindAttribLocation(prog, 0, 'a_pos')
      gl.bindAttribLocation(prog, 1, 'a_extra')
      gl.bindAttribLocation(prog, 2, 'a_size')
      gl.linkProgram(prog)
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('Shader link error: ' + gl.getProgramInfoLog(prog))
      return { prog, uRes: gl.getUniformLocation(prog, 'u_res')! }
    }
    this.solid = link(FS)
    this.colored = link(FS_COLORED)
    this.textured = link(FS_IMAGE)
    this.marker = link(FS_MARKER, compile(gl.VERTEX_SHADER, VS_MARKER))
    this.uMarker = Object.fromEntries(MARKER_UNIFORMS.map((n) => [n, gl.getUniformLocation(this.marker.prog, n)])) as typeof this.uMarker
    this.maxPointSize = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1]
    this.uColor = gl.getUniformLocation(this.solid.prog, 'u_color')!
    this.uOpacity = gl.getUniformLocation(this.textured.prog, 'u_opacity')!
    this.textures = new WeakMap() // textures of a lost context are gone
    this.buf = gl.createBuffer()!
    this.extraBuf = gl.createBuffer()!
    this.sizeBuf = gl.createBuffer()!
    gl.useProgram(this.solid.prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.disable(gl.DEPTH_TEST)
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  }

  resize(width: number, height: number) {
    if (this.canvas.width !== width) this.canvas.width = width
    if (this.canvas.height !== height) this.canvas.height = height
  }

  begin(background: string) {
    if (this.lost) return
    const gl = this.gl
    gl.disable(gl.SCISSOR_TEST)
    this.clipped = false
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    // the solid program last: it stays active between draws
    for (const p of [this.colored, this.textured, this.marker, this.solid]) {
      gl.useProgram(p.prog)
      gl.uniform2f(p.uRes, this.canvas.width, this.canvas.height)
    }
    const c = parseColor(background)
    gl.clearColor(c[0], c[1], c[2], 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT)
    this.stencilRef = 0
  }

  /**
   * Draw the triangles currently in this.tri, then clear the buffer.
   * Triangles of one line overlap at the joints, which would show as darker spots in a semi-transparent color.
   * Then the stencil buffer makes sure each pixel is painted only once. Opaque colors do not need it.
   */
  private flush(color: string) {
    const n = this.tri.length / 2
    if (n === 0 || this.lost) {
      this.tri.reset()
      return
    }
    const gl = this.gl
    const c = parseColor(color)
    gl.uniform4f(this.uColor, c[0], c[1], c[2], c[3])
    gl.bufferData(gl.ARRAY_BUFFER, this.tri.data.subarray(0, this.tri.length), gl.STREAM_DRAW)
    const once = c[3] < 1 && n > 6
    if (once) {
      if (++this.stencilRef > 255) {
        gl.disable(gl.SCISSOR_TEST)
        gl.clear(gl.STENCIL_BUFFER_BIT)
        if (this.clipped) gl.enable(gl.SCISSOR_TEST)
        this.stencilRef = 1
      }
      gl.enable(gl.STENCIL_TEST)
      gl.stencilFunc(gl.NOTEQUAL, this.stencilRef, 0xff)
    }
    gl.drawArrays(gl.TRIANGLES, 0, n)
    if (once) gl.disable(gl.STENCIL_TEST)
    this.tri.reset()
  }

  /** Like flush(), with 1 color per item; every item has `per(i)` vertices */
  private flushColored(colors: Uint8Array | Uint8ClampedArray, count: number, per: (i: number) => number) {
    const n = this.tri.length / 2
    if (n === 0 || this.lost) {
      this.tri.reset()
      return
    }
    if (this.vertexColors.length < n * 4) this.vertexColors = new Uint8Array(Math.max(n * 4, this.vertexColors.length * 2))
    const vc = this.vertexColors
    for (let i = 0, k = 0; i < count; i++) {
      const r = colors[i * 4], g = colors[i * 4 + 1], b = colors[i * 4 + 2], a = colors[i * 4 + 3]
      for (let j = per(i); j > 0; j--) {
        vc[k++] = r
        vc[k++] = g
        vc[k++] = b
        vc[k++] = a
      }
    }
    const gl = this.gl
    gl.useProgram(this.colored.prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.extraBuf)
    gl.bufferData(gl.ARRAY_BUFFER, vc.subarray(0, n * 4), gl.STREAM_DRAW)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 0, 0)
    this.drawExtra(n)
  }

  /** Draw the positions in this.tri with attribute 1 already set up, then go back to the solid program */
  private drawExtra(n: number) {
    const gl = this.gl
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
    gl.bufferData(gl.ARRAY_BUFFER, this.tri.data.subarray(0, this.tri.length), gl.STREAM_DRAW)
    gl.drawArrays(gl.TRIANGLES, 0, n)
    gl.disableVertexAttribArray(1)
    gl.useProgram(this.solid.prog)
    this.tri.reset()
  }

  private quad(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) {
    // (0,1,2) + (0,2,3)
    const t = this.tri
    t.reserve(12)
    t.push4(x0, y0, x1, y1)
    t.push4(x2, y2, x0, y0)
    t.push4(x2, y2, x3, y3)
  }

  /** Turn a line of thickness `w` into 1 rotated rectangle; `ext` extends both ends (to join adjacent segments) */
  private line(xa: number, ya: number, xb: number, yb: number, w: number, ext: number) {
    let dx = xb - xa, dy = yb - ya
    const len = Math.hypot(dx, dy)
    if (len === 0) {
      dx = 1
      dy = 0
    } else {
      dx /= len
      dy /= len
    }
    const h = w / 2
    const nx = -dy * h, ny = dx * h
    const ax = xa - dx * ext, ay = ya - dy * ext
    const bx = xb + dx * ext, by = yb + dy * ext
    this.quad(ax + nx, ay + ny, bx + nx, by + ny, bx - nx, by - ny, ax - nx, ay - ny)
  }

  fillRect(x: number, y: number, w: number, h: number, color: string) {
    this.quad(x, y, x + w, y, x + w, y + h, x, y + h)
    this.flush(color)
  }

  segments(d: Float32Array, count: number, color: string, width: number, dash?: Dash) {
    for (let i = 0; i < count; i++) {
      const k = i * 4
      if (isDashed(dash)) this.dashed(d.subarray(k, k + 4), 2, width, dash)
      else this.line(d[k], d[k + 1], d[k + 2], d[k + 3], width, 0)
    }
    this.flush(color)
  }

  private dashed(d: Float32Array, count: number, width: number, dash: Dash) {
    dashPolyline(d, count, dash, this.canvas.width, this.canvas.height, width, (x0, y0, x1, y1) => this.line(x0, y0, x1, y1, width, 0))
  }

  polyline(d: Float32Array, count: number, color: string, width: number, dash?: Dash) {
    if (isDashed(dash)) {
      this.dashed(d, count, width, dash)
      this.flush(color)
      return
    }
    if (width > 3) {
      this.thickPolyline(d, count, width)
      this.flush(color)
      return
    }
    const ext = width / 2 // square caps → cover the gaps at corners
    for (let i = 1; i < count; i++) {
      const ya = d[i * 2 - 1], yb = d[i * 2 + 1]
      if (ya !== ya || yb !== yb) continue
      this.line(d[i * 2 - 2], ya, d[i * 2], yb, width, ext)
    }
    this.flush(color)
  }

  /** On thick lines the shape of the corners is visible: cut them off (bevel), like Canvas 2D */
  private thickPolyline(d: Float32Array, count: number, width: number) {
    const h = width / 2
    let px = NaN, py = NaN // normal of the previous segment, NaN at the start of a line
    for (let i = 1; i < count; i++) {
      const xa = d[i * 2 - 2], ya = d[i * 2 - 1], xb = d[i * 2], yb = d[i * 2 + 1]
      const len = Math.hypot(xb - xa, yb - ya)
      if (len !== len) {
        px = NaN
        continue
      }
      if (len === 0) continue
      const nx = (-(yb - ya) / len) * h, ny = ((xb - xa) / len) * h
      if (px === px) {
        const s = px * ny - py * nx > 0 ? -1 : 1 // the outer side of the corner
        this.tri.push4(xa, ya, xa + px * s, ya + py * s)
        this.tri.push2(xa + nx * s, ya + ny * s)
      }
      this.quad(xa + nx, ya + ny, xb + nx, yb + ny, xb - nx, yb - ny, xa - nx, ya - ny)
      px = nx
      py = ny
    }
  }

  rects(d: Float32Array, count: number, color: ItemColor) {
    for (let i = 0; i < count; i++) {
      const k = i * 4
      const x = d[k], y = d[k + 1], w = d[k + 2], h = d[k + 3]
      this.quad(x, y, x + w, y, x + w, y + h, x, y + h)
    }
    if (typeof color === 'string') this.flush(color)
    else this.flushColored(color, count, () => 6)
  }

  dots(d: Float32Array, count: number, color: ItemColor, radius: number | ArrayLike<number>) {
    const t = this.tri
    // more corners for larger dots
    const corners = (i: number) => Math.max(10, Math.min(64, Math.ceil(6 * Math.sqrt(typeof radius === 'number' ? radius : radius[i]))))
    for (let i = 0; i < count; i++) {
      const cx = d[i * 2], cy = d[i * 2 + 1]
      const r = typeof radius === 'number' ? radius : radius[i]
      const n = corners(i)
      t.reserve(n * 6)
      for (let s = 0; s < n; s++) {
        const a0 = (s / n) * Math.PI * 2, a1 = ((s + 1) / n) * Math.PI * 2
        t.push2(cx, cy)
        t.push4(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, cx + Math.cos(a1) * r, cy + Math.sin(a1) * r)
      }
    }
    if (typeof color === 'string') this.flush(color)
    else this.flushColored(color, count, (i) => corners(i) * 3)
  }

  markers(d: Float32Array, count: number, shape: MarkerGeometry, color: ItemColor, size: number | ArrayLike<number>, lineWidth: number): boolean {
    if (this.lost) return true
    const gl = this.gl, u = this.uMarker
    let sizes: Float32Array | null = null, largest = 0
    if (typeof size === 'number') largest = size
    else {
      sizes = size instanceof Float32Array ? size.subarray(0, count) : Float32Array.from({ length: count }, (_, i) => size[i])
      for (const s of sizes) if (s > largest) largest = s
    }
    if (largest * EXTENT + lineWidth * 2 + 3 > this.maxPointSize) return false
    gl.useProgram(this.marker.prog)
    gl.uniform1f(u.u_width, lineWidth)
    gl.uniform1f(u.u_half, lineWidth / 2)
    gl.uniform1f(u.u_body, BODIES.indexOf(shape.body))
    gl.uniform1f(u.u_open, shape.open ? 1 : 0)
    gl.uniform1f(u.u_turn, shape.turn)
    gl.uniform1f(u.u_dot, shape.dot ? 1 : 0)
    gl.uniform1f(u.u_strokes, shape.strokes.length)
    if (shape.strokes.length > 0) gl.uniform4fv(u.u_stroke, shape.strokes.flat())
    gl.bufferData(gl.ARRAY_BUFFER, d.subarray(0, count * 2), gl.STREAM_DRAW)
    if (typeof color === 'string') gl.vertexAttrib4fv(1, parseColor(color))
    else {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.extraBuf)
      gl.bufferData(gl.ARRAY_BUFFER, color.subarray(0, count * 4), gl.STREAM_DRAW)
      gl.enableVertexAttribArray(1)
      gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 0, 0)
    }
    if (sizes) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.sizeBuf)
      gl.bufferData(gl.ARRAY_BUFFER, sizes, gl.STREAM_DRAW)
      gl.enableVertexAttribArray(2)
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0)
    } else gl.vertexAttrib1f(2, size as number)
    gl.drawArrays(gl.POINTS, 0, count)
    gl.disableVertexAttribArray(1)
    gl.disableVertexAttribArray(2)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
    gl.useProgram(this.solid.prog)
    return true
  }

  polygon(d: Float32Array, count: number, color: string) {
    const t = this.tri
    for (const i of triangulate(d, count)) t.push2(d[i * 2], d[i * 2 + 1])
    this.flush(color)
  }

  strip(d: Float32Array, count: number, color: string) {
    const t = this.tri
    for (let i = 1; i < count; i++) {
      const k = i * 4
      const ax = d[k - 4], ay = d[k - 3], bx = d[k - 2], by = d[k - 1]
      const cx = d[k], cy = d[k + 1], ex = d[k + 2], ey = d[k + 3]
      const sum = ax + ay + bx + by + cx + cy + ex + ey
      if (sum !== sum) continue
      // do the lines a→c and b→e cross? then the area is 2 triangles that meet at the crossing
      const den = (cx - ax) * (ey - by) - (cy - ay) * (ex - bx)
      const u = den !== 0 ? ((bx - ax) * (ey - by) - (by - ay) * (ex - bx)) / den : -1
      const w = den !== 0 ? ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / den : -1
      if (u > 0 && u < 1 && w > 0 && w < 1) {
        const mx = ax + (cx - ax) * u, my = ay + (cy - ay) * u
        t.push4(ax, ay, bx, by)
        t.push4(mx, my, mx, my)
        t.push4(cx, cy, ex, ey)
      } else this.quad(ax, ay, cx, cy, ex, ey, bx, by)
    }
    this.flush(color)
  }

  image(img: Raster, x: number, y: number, w: number, h: number, smooth: boolean, opacity = 1) {
    if (this.lost) return
    const gl = this.gl
    let t = this.textures.get(img)
    if (!t) {
      t = { tex: gl.createTexture()!, version: -1, smooth: null }
      this.textures.set(img, t)
    }
    gl.bindTexture(gl.TEXTURE_2D, t.tex)
    if (t.version !== img.version) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, img.width, img.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.length))
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      t.version = img.version
    }
    if (t.smooth !== smooth) {
      const f = smooth ? gl.LINEAR : gl.NEAREST
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f)
      t.smooth = smooth
    }
    this.quad(x, y, x + w, y, x + w, y + h, x, y + h)
    gl.useProgram(this.textured.prog)
    gl.uniform1f(this.uOpacity, opacity)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.extraBuf)
    gl.bufferData(gl.ARRAY_BUFFER, QUAD_UV, gl.STREAM_DRAW)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0)
    this.drawExtra(6)
  }

  clip(rect: { x: number; y: number; w: number; h: number } | null) {
    if (this.lost) return
    const gl = this.gl
    this.clipped = rect !== null
    if (!rect) {
      gl.disable(gl.SCISSOR_TEST)
      return
    }
    gl.enable(gl.SCISSOR_TEST)
    const x = Math.floor(rect.x), y = Math.floor(rect.y)
    const w = Math.ceil(rect.x + rect.w) - x, h = Math.ceil(rect.y + rect.h) - y
    gl.scissor(x, this.canvas.height - y - h, w, h)
  }

  end() {
    this.clip(null)
  }

  destroy() {
    this.canvas.removeEventListener('webglcontextlost', this.onLost)
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored)
    if (!this.lost) {
      this.gl.deleteBuffer(this.buf)
      this.gl.deleteBuffer(this.extraBuf)
      this.gl.deleteBuffer(this.sizeBuf)
      for (const p of [this.solid, this.colored, this.textured, this.marker]) this.gl.deleteProgram(p.prog)
      this.gl.getExtension('WEBGL_lose_context')?.loseContext() // release the context right away
    }
  }
}
