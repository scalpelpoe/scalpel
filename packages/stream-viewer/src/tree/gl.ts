/*! Ported from PoB Redux (https://github.com/juddisjudd/pob-redux).

MIT License

Copyright (c) 2026 Judd

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

---

This program embeds and redistributes Path of Building Community (PoE2 fork),
Copyright (c) 2016 David Gowor and contributors, licensed under the MIT
License. See src-tauri/resources/pob/LICENSE.md in a synced tree, or
https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/dev/LICENSE.md
*/
import type { Arc } from "./model";

export interface EdgeModel {
  nodes: ReadonlyMap<number, { x: number; y: number }>;
  edges: readonly { a: number; b: number; arc: Arc | null }[];
}

export type RGBA = [number, number, number, number];

type Img = ImageBitmap | HTMLImageElement;
type Sheet = [Img, number];
/** The loaded copy of a sheet to draw from, at most `fmax` times smaller than the full sheet. */
export type SheetResolver = (file: string, fmax: number, maxDim: number) => Sheet | null;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpriteOpts {
  alpha?: number;
  tint?: RGBA;
  circle?: boolean;
  flipY?: boolean;
  rot?: number;
  lo?: number;
  hi?: number;
}

/** A circle whose radius is `max(r * scale + pad, min)` px; a ring of `max(w * scale, wMin)` px unless `fill`. */
export interface CircleShape {
  r: number;
  pad?: number;
  min?: number;
  w?: number;
  wMin?: number;
  fill?: boolean;
  dash?: boolean;
}

export interface EdgePass {
  color: RGBA;
  w: number;
  min: number;
}

const FAR = 1e9;
/** How bright the greyed tree is behind search matches. */
export const MUTE_LIGHT = 0.6;
const SPRITE_FLOATS = 16;
const CIRCLE_FLOATS = 14;
const HEAT_FLOATS = 8;
const UPLOAD_MS = 4;
const UPLOAD_INITIAL_MS = 12;
const BAND_PIXELS = 1 << 20;
const TEXTURE_BUDGET = 256 << 20;

interface InstanceGroup {
  kind: "sprite" | "circle" | "heat";
  file: string;
  data: number[];
  tpu: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  minScale: number;
  maxScale: number;
  vao: WebGLVertexArrayObject | null;
  vbo: WebGLBuffer | null;
  count: number;
}
interface EdgeGroup {
  kind: "edges";
  ids: number[];
  passes: EdgePass[];
  vao: WebGLVertexArrayObject | null;
  ibo: WebGLBuffer | null;
  count: number;
}
interface BackdropGroup {
  kind: "backdrop";
  file: string;
  rect: Rect;
  tile: number;
}
type Group = InstanceGroup | EdgeGroup | BackdropGroup;

export class Layer {
  readonly groups: Group[] = [];
  private byKey = new Map<string, InstanceGroup>();

  private group(kind: InstanceGroup["kind"], file = ""): InstanceGroup {
    const key = `${kind}|${file}`;
    let g = this.byKey.get(key);
    if (!g) {
      g = { kind, file, data: [], tpu: Infinity, minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, minScale: Infinity, maxScale: 0, vao: null, vbo: null, count: 0 };
      this.byKey.set(key, g);
      this.groups.push(g);
    }
    return g;
  }

  sprite(file: string, r: Rect, x: number, y: number, hw: number, hh: number, o: SpriteOpts = {}) {
    if (hw <= 0 || hh <= 0) return;
    const g = this.group("sprite", file);
    const t = o.tint ?? WHITE;
    const lo = o.lo ?? 0;
    const hi = o.hi ?? FAR;
    g.data.push(x, y, hw, hh, r.x, r.y, r.w, r.h, t[0], t[1], t[2], o.alpha ?? 1, lo, hi, o.rot ?? 0, (o.circle ? 1 : 0) + (o.flipY ? 2 : 0));
    g.tpu = Math.min(g.tpu, Math.max(r.w, r.h) / (2 * Math.max(hw, hh)));
    const ex = o.rot ? Math.hypot(hw, hh) : hw;
    const ey = o.rot ? Math.hypot(hw, hh) : hh;
    if (x - ex < g.minX) g.minX = x - ex;
    if (x + ex > g.maxX) g.maxX = x + ex;
    if (y - ey < g.minY) g.minY = y - ey;
    if (y + ey > g.maxY) g.maxY = y + ey;
    if (lo < g.minScale) g.minScale = lo;
    if (hi > g.maxScale) g.maxScale = hi;
  }

  circle(x: number, y: number, s: CircleShape, c: RGBA, lo = 0, hi = FAR) {
    const g = this.group("circle");
    g.data.push(x, y, s.r, s.pad ?? 0, s.min ?? 0, s.w ?? 0, s.wMin ?? 0, (s.fill ? 1 : 0) + (s.dash ? 2 : 0), c[0], c[1], c[2], c[3], lo, hi);
    if (lo < g.minScale) g.minScale = lo;
    if (hi > g.maxScale) g.maxScale = hi;
  }

  heat(x: number, y: number, inner: number, k: number, c: RGBA) {
    this.group("heat").data.push(x, y, inner, k, c[0], c[1], c[2], 0);
  }

  edges(ids: number[], passes: EdgePass[]) {
    if (ids.length) this.groups.push({ kind: "edges", ids, passes, vao: null, ibo: null, count: 0 });
  }

  backdrop(file: string, rect: Rect, tile: number) {
    this.groups.push({ kind: "backdrop", file, rect, tile });
  }
}

/** Layers draw in order; within one, sprites batch by sheet in the order each sheet first appears. */
export class DrawList {
  readonly layers: Layer[] = [];
  layer(): Layer {
    const l = new Layer();
    this.layers.push(l);
    return l;
  }
}

const WHITE: RGBA = [1, 1, 1, 1];

const colors = new Map<string, RGBA>();
let probe: CanvasRenderingContext2D | null = null;
/** Any CSS colour as straight RGBA in 0..1, read back through a pixel so oklch() and named colours work. */
export function cssColor(css: string): RGBA {
  const known = colors.get(css);
  if (known) return known;
  if (!probe) {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    probe = c.getContext("2d", { willReadFrequently: true })!;
  }
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = "#000";
  probe.fillStyle = css;
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  const c: RGBA = [d[0] / 255, d[1] / 255, d[2] / 255, d[3] / 255];
  colors.set(css, c);
  return c;
}

export interface GLView {
  cx: number;
  cy: number;
  scale: number;
  w: number;
  h: number;
  dpr: number;
}

const HEAD = `#version 300 es
precision highp float;
uniform vec2 uCenter;
uniform float uScale;
uniform vec2 uView;
uniform float uPx;
vec4 clip(vec2 css) { return vec4(css.x / uView.x * 2.0 - 1.0, 1.0 - css.y / uView.y * 2.0, 0.0, 1.0); }
vec2 screen(vec2 tree) { return (tree - uCenter) * uScale + uView * 0.5; }
`;
const FS_HEAD = `#version 300 es
precision highp float;
uniform float uMute;
vec3 mute(vec3 c) { return mix(c, vec3(dot(c, vec3(0.299, 0.587, 0.114)) * ${MUTE_LIGHT.toFixed(2)}), uMute); }`;
const CULLED = "gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return;";

const SPRITE_VS = `${HEAD}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aPos;
layout(location = 2) in vec4 aRect;
layout(location = 3) in vec4 aColor;
layout(location = 4) in vec4 aMisc;
out vec2 vUv;
out vec2 vLocal;
out vec4 vColor;
flat out vec4 vRect;
flat out float vRound;
void main() {
  if (uScale < aMisc.x || uScale >= aMisc.y) { ${CULLED} }
  int flags = int(aMisc.w + 0.5);
  vec2 local = aCorner * aPos.zw;
  float c = cos(aMisc.z);
  float s = sin(aMisc.z);
  gl_Position = clip(screen(aPos.xy + vec2(local.x * c - local.y * s, local.x * s + local.y * c)));
  vec2 t = aCorner * 0.5 + 0.5;
  if ((flags & 2) != 0) t.y = 1.0 - t.y;
  vUv = aRect.xy + t * aRect.zw;
  vLocal = aCorner;
  vColor = aColor;
  vRect = aRect;
  vRound = float(flags & 1);
}`;
const SPRITE_FS = `${FS_HEAD}
// One mip level sharper than the GPU picks, near the canvas's unfiltered look that thin lines in the art rely on.
const float BIAS = -1.0;
uniform sampler2D uTex;
uniform vec2 uSheet;
in vec2 vUv;
in vec2 vLocal;
in vec4 vColor;
flat in vec4 vRect;
flat in float vRound;
out vec4 outColor;
void main() {
  vec2 m = min(max(fwidth(vUv) * exp2(BIAS), vec2(1.0)) * 0.5, vRect.zw * 0.5);
  vec4 c = texture(uTex, clamp(vUv, vRect.xy + m, vRect.xy + vRect.zw - m) / uSheet, BIAS);
  float a = vColor.a;
  if (vRound > 0.5) {
    float d = length(vLocal);
    a *= clamp((1.0 - d) / max(fwidth(d), 1e-4) + 0.5, 0.0, 1.0);
  }
  vec3 rgb = c.rgb * vColor.rgb;
  outColor = vec4(mute(rgb), c.a) * a;
}`;

const CIRCLE_VS = `${HEAD}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aA;
layout(location = 2) in vec4 aB;
layout(location = 3) in vec4 aColor;
layout(location = 4) in vec2 aRange;
out vec2 vPx;
flat out vec3 vShape;
flat out vec4 vColor;
void main() {
  if (uScale < aRange.x || uScale >= aRange.y) { ${CULLED} }
  int flags = int(aB.w + 0.5);
  float r = max(aA.z * uScale + aA.w, aB.x);
  float w = (flags & 1) != 0 ? 0.0 : max(aB.y * uScale, aB.z);
  float ext = r + w * 0.5 + 2.0 * uPx;
  vPx = aCorner * ext;
  gl_Position = clip(screen(aA.xy) + vPx);
  vShape = vec3(r, w, aB.w);
  vColor = aColor;
}`;
const CIRCLE_FS = `${FS_HEAD}
uniform float uPx;
in vec2 vPx;
flat in vec3 vShape;
flat in vec4 vColor;
out vec4 outColor;
void main() {
  int flags = int(vShape.z + 0.5);
  float d = length(vPx);
  float a;
  if ((flags & 1) != 0) {
    a = clamp((vShape.x - d) / uPx + 0.5, 0.0, 1.0);
  } else {
    float w = max(vShape.y, uPx);
    a = clamp((w * 0.5 - abs(d - vShape.x)) / uPx + 0.5, 0.0, 1.0) * (vShape.y / w);
  }
  if ((flags & 2) != 0 && a > 0.0) {
    // setLineDash's pattern: a whole number of dash and gap pairs, the first dash starting at angle 0.
    float r = vShape.x;
    float p = 6.2831853 * r / max(4.0, floor(3.1415927 * r / 3.0 + 0.5));
    float u = mod(mod(atan(vPx.y, vPx.x), 6.2831853) * r + p * 0.25, p) - p * 0.5;
    a *= clamp((p * 0.25 - abs(u)) / uPx + 0.5, 0.0, 1.0);
  }
  outColor = vec4(mute(vColor.rgb), 1.0) * vColor.a * a;
}`;

const HEAT_VS = `${HEAD}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aA;
layout(location = 2) in vec4 aC;
out vec2 vPx;
flat out vec3 vShape;
flat out vec3 vColor;
void main() {
  float inner = aA.z * uScale;
  float outer = max(inner * (1.5 + aA.w), 5.0 + 6.0 * aA.w);
  vPx = aCorner * outer;
  gl_Position = clip(screen(aA.xy) + vPx);
  vShape = vec3(inner, outer, aA.w);
  vColor = aC.rgb;
}`;
const HEAT_FS = `${FS_HEAD}
in vec2 vPx;
flat in vec3 vShape;
flat in vec3 vColor;
out vec4 outColor;
void main() {
  float t = length(vPx) / vShape.y;
  if (t >= 1.0) discard;
  float k = vShape.z;
  float t1 = min(vShape.x / vShape.y, 0.75);
  float a0 = 0.15 + 0.3 * k;
  float a1 = 0.35 + 0.55 * k;
  float a = t < t1 ? mix(a0, a1, t / max(t1, 1e-4)) : mix(a1, 0.0, (t - t1) / (1.0 - t1));
  outColor = vec4(mute(vColor), 1.0) * a;
}`;

const EDGE_VS = `${HEAD}
layout(location = 0) in vec2 aC;
layout(location = 1) in vec2 aD;
layout(location = 2) in float aSide;
uniform float uW;
uniform float uWMin;
out float vDist;
flat out float vHw;
void main() {
  float hw = max(uW * uScale, uWMin) * 0.5;
  float ext = hw + uPx;
  gl_Position = clip(screen(aC) + aD * ext);
  vDist = aSide * ext;
  vHw = hw;
}`;
const EDGE_FS = `${FS_HEAD}
uniform float uPx;
uniform vec4 uColor;
in float vDist;
flat in float vHw;
out vec4 outColor;
void main() {
  float w = max(vHw * 2.0, uPx);
  float a = clamp((w * 0.5 - abs(vDist)) / uPx + 0.5, 0.0, 1.0) * (vHw * 2.0 / w);
  outColor = vec4(mute(uColor.rgb), 1.0) * uColor.a * a;
}`;

const BACKDROP_VS = `${HEAD}
layout(location = 0) in vec2 aCorner;
out vec2 vCss;
void main() {
  vCss = vec2(aCorner.x * 0.5 + 0.5, 0.5 - aCorner.y * 0.5) * uView;
  gl_Position = vec4(aCorner, 0.0, 1.0);
}`;
const BACKDROP_FS = `${FS_HEAD}
uniform sampler2D uTex;
uniform vec2 uSheet;
uniform vec4 uRect;
uniform vec2 uOrigin;
uniform float uTile;
uniform float uPx;
in vec2 vCss;
out vec4 outColor;
void main() {
  float lod = max(log2(uRect.z * uPx / uTile), 0.0);
  float m = 0.5 * exp2(lod);
  vec2 uv = uRect.xy + fract((vCss - uOrigin) / uTile) * uRect.zw;
  outColor = textureLod(uTex, clamp(uv, uRect.xy + m, uRect.xy + uRect.zw - m) / uSheet, lod);
  outColor.rgb = mute(outColor.rgb);
}`;

interface Program {
  prog: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}

const SLOTS = ["below", "hoverBelow", "nodes", "spot", "hoverNodes", "marks", "rings"] as const;
const MUTED: ReadonlySet<Slot> = new Set(["below", "nodes"]);
const UPLOAD_ORDER: readonly Slot[] = ["spot", "nodes", "hoverNodes", "rings", "below", "hoverBelow"];
const CONTEXT: WebGLContextAttributes = {
  alpha: false,
  antialias: false,
  depth: false,
  stencil: false,
  premultipliedAlpha: true,
  preserveDrawingBuffer: false,
  failIfMajorPerformanceCaveat: true,
};
export type Slot = (typeof SLOTS)[number];

/** The passive tree drawn straight from GPU buffers in tree units, so panning and zooming only move the camera. */
export class TreeGL {
  private progs: Record<"sprite" | "circle" | "heat" | "edge" | "backdrop", Program>;
  private corner: WebGLBuffer;
  private quadVao: WebGLVertexArrayObject;
  private edgeVbo: WebGLBuffer | null = null;
  private edgeIdx: Uint32Array[] = [];
  private lists: Record<Slot, DrawList | null> = { below: null, hoverBelow: null, nodes: null, spot: null, hoverNodes: null, marks: null, rings: null };
  private textures = new Map<Img, { tex: WebGLTexture; bytes: number; used: number }>();
  private partial = new Map<Img, { tex: WebGLTexture; y: number; bytes: number; used: number }>();
  private shown = new Map<string, { img: Img; w: number; h: number }>();
  private unusable = new WeakSet<Img>();
  private bytes = 0;
  private frame = 0;
  private maxTex: number;
  private textureBudget: number;
  private abort = new AbortController();
  lost = false;
  /** Draws everything but the `spot` slot and the decorations in dim grey. */
  muted = false;

  private constructor(
    private gl: WebGL2RenderingContext,
    private resolve: SheetResolver,
  ) {
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? "").toLowerCase() : "";
    const isSoftware = /llvmpipe|swiftshader|softpipe|microsoft basic render|software/.test(renderer);
    this.textureBudget = isSoftware ? 64 << 20 : TEXTURE_BUDGET;
    const p = (vs: string, fs: string, names: string[]) => this.program(vs, fs, ["uCenter", "uScale", "uView", "uPx", "uMute", ...names]);
    this.progs = {
      sprite: p(SPRITE_VS, SPRITE_FS, ["uTex", "uSheet"]),
      circle: p(CIRCLE_VS, CIRCLE_FS, []),
      heat: p(HEAT_VS, HEAT_FS, []),
      edge: p(EDGE_VS, EDGE_FS, ["uW", "uWMin", "uColor"]),
      backdrop: p(BACKDROP_VS, BACKDROP_FS, ["uTex", "uSheet", "uRect", "uOrigin", "uTile"]),
    };
    this.corner = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corner);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.quadVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.quadVao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  static supported(): boolean {
    const gl = document.createElement("canvas").getContext("webgl2", CONTEXT);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return gl !== null;
  }

  /** Null where WebGL2 is missing or would run in software, which the canvas tiles beat, unless `software` accepts that. */
  static create(canvas: HTMLCanvasElement, resolve: SheetResolver, onLost: () => void, software = false): TreeGL | null {
    const gl = canvas.getContext("webgl2", software ? { ...CONTEXT, failIfMajorPerformanceCaveat: false } : CONTEXT);
    if (!gl) return null;
    try {
      const t = new TreeGL(gl, resolve);
      canvas.addEventListener(
        "webglcontextlost",
        (e) => {
          e.preventDefault();
          if (t.lost) return;
          t.lost = true;
          onLost();
        },
        { once: true, signal: t.abort.signal },
      );
      return t;
    } catch (e) {
      console.warn("tree: WebGL2 renderer unavailable", e);
      return null;
    }
  }

  private program(vs: string, fs: string, names: string[]): Program {
    const gl = this.gl;
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const err = gl.getShaderInfoLog(s) ?? "shader";
        gl.deleteShader(s);
        throw new Error(err);
      }
      return s;
    };
    const v = shader(gl.VERTEX_SHADER, vs);
    const f = shader(gl.FRAGMENT_SHADER, fs);
    const prog = gl.createProgram()!;
    try {
      gl.attachShader(prog, v);
      gl.attachShader(prog, f);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "link");
    } finally {
      gl.detachShader(prog, v);
      gl.detachShader(prog, f);
      gl.deleteShader(v);
      gl.deleteShader(f);
    }
    const u: Program["u"] = {};
    for (const n of names) u[n] = gl.getUniformLocation(prog, n);
    return { prog, u };
  }

  /** Connector geometry for every edge, once per model; the width is applied per pass in the shader. */
  setModel(M: EdgeModel) {
    const gl = this.gl;
    const verts: number[] = [];
    this.edgeIdx = M.edges.map((e) => strokeEdge(edgePoints(e, M.nodes.get(e.a)!, M.nodes.get(e.b)!), verts));
    if (this.edgeVbo) gl.deleteBuffer(this.edgeVbo);
    this.edgeVbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    for (const s of SLOTS) this.set(s, null);
  }

  set(slot: Slot, list: DrawList | null) {
    const old = this.lists[slot];
    if (old) for (const l of old.layers) for (const g of l.groups) this.free(g);
    if (list) for (const l of list.layers) for (const g of l.groups) this.upload(g);
    this.lists[slot] = list;
  }

  private upload(g: Group) {
    const gl = this.gl;
    if (g.kind === "backdrop") return;
    if (g.kind === "edges") {
      if (!this.edgeVbo) return;
      let n = 0;
      for (const id of g.ids) n += this.edgeIdx[id]?.length ?? 0;
      const idx = new Uint32Array(n);
      let o = 0;
      for (const id of g.ids) {
        const part = this.edgeIdx[id];
        if (!part) continue;
        idx.set(part, o);
        o += part.length;
      }
      g.vao = gl.createVertexArray()!;
      gl.bindVertexArray(g.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeVbo);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 20, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 8);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 20, 16);
      g.ibo = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      g.count = n;
      return;
    }
    const floats = g.kind === "sprite" ? SPRITE_FLOATS : g.kind === "circle" ? CIRCLE_FLOATS : HEAT_FLOATS;
    g.count = g.data.length / floats;
    if (!g.count) return;
    g.vao = gl.createVertexArray()!;
    gl.bindVertexArray(g.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corner);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    g.vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, g.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g.data), gl.STATIC_DRAW);
    const stride = floats * 4;
    const sizes = g.kind === "sprite" ? [4, 4, 4, 4] : g.kind === "circle" ? [4, 4, 4, 2] : [4, 4];
    let off = 0;
    sizes.forEach((size, i) => {
      gl.enableVertexAttribArray(i + 1);
      gl.vertexAttribPointer(i + 1, size, gl.FLOAT, false, stride, off);
      gl.vertexAttribDivisor(i + 1, 1);
      off += size * 4;
    });
    gl.bindVertexArray(null);
    g.data = [];
  }

  private free(g: Group) {
    const gl = this.gl;
    if (g.kind === "backdrop") return;
    if (g.vao) gl.deleteVertexArray(g.vao);
    if (g.kind === "edges") {
      if (g.ibo) gl.deleteBuffer(g.ibo);
      g.ibo = null;
    } else {
      if (g.vbo) gl.deleteBuffer(g.vbo);
      g.vbo = null;
    }
    g.vao = null;
  }

  /** Row bands until `deadline`, since one call for a large sheet stalls the frame; "ready" once every band is in. */
  private texture(img: Img, deadline: number): "ready" | "pending" | "skip" {
    if (this.textures.has(img)) return "ready";
    if (this.unusable.has(img) || img.width <= 0 || img.height <= 0 || img.width > this.maxTex || img.height > this.maxTex) return "skip";
    if (performance.now() >= deadline) return "pending";
    const gl = this.gl;
    const isBitmap = typeof ImageBitmap !== "undefined" && img instanceof ImageBitmap;
    let p = this.partial.get(img);
    if (!p) {
      const tex = gl.createTexture();
      if (!tex) return "skip";
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1 + Math.floor(Math.log2(Math.max(img.width, img.height))), gl.RGBA8, img.width, img.height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const bytes = (img.width * img.height * 16) / 3;
      if (img.width * img.height <= BAND_PIXELS) {
        try {
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !isBitmap);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, img);
          gl.generateMipmap(gl.TEXTURE_2D);
        } catch {
          gl.deleteTexture(tex);
          this.unusable.add(img);
          return "skip";
        }
        this.textures.set(img, { tex, bytes, used: this.frame });
        this.bytes += bytes;
        return "ready";
      }
      this.bytes += bytes;
      this.partial.set(img, (p = { tex, y: 0, bytes, used: this.frame }));
    } else {
      p.used = this.frame;
    }
    gl.bindTexture(gl.TEXTURE_2D, p.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !isBitmap);
    const rows = Math.max(1, Math.floor(BAND_PIXELS / img.width));
    try {
      while (p.y < img.height && performance.now() < deadline) {
        const h = Math.min(rows, img.height - p.y);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, p.y);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, p.y, img.width, h, gl.RGBA, gl.UNSIGNED_BYTE, img);
        p.y += h;
      }
    } catch {
      gl.deleteTexture(p.tex);
      this.partial.delete(img);
      this.bytes -= p.bytes;
      this.unusable.add(img);
      return "skip";
    } finally {
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    }
    if (p.y < img.height) return "pending";
    gl.generateMipmap(gl.TEXTURE_2D);
    this.partial.delete(img);
    this.textures.set(img, { tex: p.tex, bytes: p.bytes, used: this.frame });
    return "ready";
  }

  private evict() {
    for (const [img, p] of this.partial) {
      if (this.frame - p.used > 120) {
        this.gl.deleteTexture(p.tex);
        this.partial.delete(img);
        this.bytes -= p.bytes;
      }
    }
    if (this.bytes <= this.textureBudget) return;
    const idle = [...this.textures].filter(([, t]) => t.used < this.frame).sort((a, b) => a[1].used - b[1].used);
    for (const [img, t] of idle) {
      if (this.bytes <= this.textureBudget) break;
      this.gl.deleteTexture(t.tex);
      this.textures.delete(img);
      this.bytes -= t.bytes;
    }
    for (const [file, s] of this.shown) if (!this.textures.has(s.img)) this.shown.delete(file);
  }

  /** Uploads already-decoded sheets in small idle slices, stopping once `budgetMs` elapses or the warm cap is reached. */
  warm(images: Iterable<Img>, budgetMs = 3): boolean {
    if (this.lost) return false;
    const deadline = performance.now() + budgetMs;
    const cap = this.textureBudget * 0.75;
    for (const img of images) {
      if (this.textures.has(img) || this.unusable.has(img)) continue;
      if (img.width <= 0 || img.height <= 0 || img.width > this.maxTex || img.height > this.maxTex) continue;
      if (!this.partial.has(img)) {
        const est = (img.width * img.height * 16) / 3;
        if (this.bytes + est > cap) continue;
      }
      if (this.texture(img, deadline) === "pending") return true;
    }
    return false;
  }

  dropTextures() {
    for (const t of this.textures.values()) this.gl.deleteTexture(t.tex);
    for (const p of this.partial.values()) this.gl.deleteTexture(p.tex);
    this.textures.clear();
    this.partial.clear();
    this.shown.clear();
    this.bytes = 0;
  }

  /** True when a sharper copy of some art is still waiting to be uploaded. */
  draw(v: GLView, bg: RGBA): boolean {
    const gl = this.gl;
    if (this.lost) return false;
    const t0 = performance.now();
    const deadline = t0 + UPLOAD_MS;
    const initialDeadline = t0 + UPLOAD_INITIAL_MS;
    let waiting = false;
    this.frame++;
    const vhw = v.w / (2 * v.scale);
    const vhh = v.h / (2 * v.scale);
    const vMinX = v.cx - vhw;
    const vMaxX = v.cx + vhw;
    const vMinY = v.cy - vhh;
    const vMaxY = v.cy + vhh;
    const spriteVisible = (g: InstanceGroup) =>
      v.scale >= g.minScale && v.scale < g.maxScale && g.maxX >= vMinX && g.minX <= vMaxX && g.maxY >= vMinY && g.minY <= vMaxY;

    const needed = new Map<string, number>();
    const need = (file: string, fmax: number) => {
      const prev = needed.get(file);
      if (prev === undefined || fmax < prev) needed.set(file, fmax);
    };
    for (const slot of UPLOAD_ORDER) {
      const list = this.lists[slot];
      if (!list) continue;
      for (const layer of list.layers) {
        for (const g of layer.groups) {
          if (g.kind === "backdrop") need(g.file, Math.max(g.rect.w, g.rect.h) / (2 * g.tile * v.dpr));
          else if (g.kind === "sprite" && g.vao && g.count && spriteVisible(g)) need(g.file, g.tpu / (2 * v.scale * v.dpr));
        }
      }
    }
    for (const [file, fmax] of needed) {
      const sheet = this.resolve(file, fmax, this.maxTex);
      if (!sheet) continue;
      const [img, f] = sheet;
      const limit = this.shown.has(file) ? deadline : initialDeadline;
      const status = this.texture(img, limit);
      if (status === "ready") this.shown.set(file, { img, w: img.width * f, h: img.height * f });
      else if (status === "pending") waiting = true;
    }

    const canvas = gl.canvas as HTMLCanvasElement;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    let current: Program | null = null;
    let mute = 0;
    const use = (p: Program) => {
      if (current === p) return p;
      current = p;
      gl.useProgram(p.prog);
      gl.uniform2f(p.u.uCenter, v.cx, v.cy);
      gl.uniform1f(p.u.uScale, v.scale);
      gl.uniform2f(p.u.uView, v.w, v.h);
      gl.uniform1f(p.u.uPx, 1 / v.dpr);
      gl.uniform1f(p.u.uMute, mute);
      return p;
    };
    const bind = (p: Program, file: string): boolean => {
      const shown = this.shown.get(file);
      const t = shown && this.textures.get(shown.img);
      if (!shown || !t) return false;
      t.used = this.frame;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.uniform1i(p.u.uTex, 0);
      gl.uniform2f(p.u.uSheet, shown.w, shown.h);
      return true;
    };
    for (const slot of SLOTS) {
      const list = this.lists[slot];
      if (!list) continue;
      mute = this.muted && MUTED.has(slot) ? 1 : 0;
      current = null;
      for (const layer of list.layers) {
        for (const g of layer.groups) {
          if (g.kind === "backdrop") {
            const p = use(this.progs.backdrop);
            if (!bind(p, g.file)) continue;
            gl.uniform4f(p.u.uRect, g.rect.x, g.rect.y, g.rect.w, g.rect.h);
            gl.uniform2f(p.u.uOrigin, v.w / 2 - v.cx * v.scale, v.h / 2 - v.cy * v.scale);
            gl.uniform1f(p.u.uTile, g.tile);
            gl.bindVertexArray(this.quadVao);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          } else if (g.kind === "edges") {
            if (!g.vao || !g.count) continue;
            const p = use(this.progs.edge);
            gl.bindVertexArray(g.vao);
            for (const pass of g.passes) {
              gl.uniform1f(p.u.uW, pass.w);
              gl.uniform1f(p.u.uWMin, pass.min);
              gl.uniform4f(p.u.uColor, pass.color[0], pass.color[1], pass.color[2], pass.color[3]);
              gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, 0);
            }
          } else {
            if (!g.vao || !g.count) continue;
            if (g.kind === "sprite" && !spriteVisible(g)) continue;
            if (g.kind === "circle" && (v.scale < g.minScale || v.scale >= g.maxScale)) continue;
            const p = use(this.progs[g.kind]);
            if (g.kind === "sprite" && !bind(p, g.file)) continue;
            gl.bindVertexArray(g.vao);
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.count);
          }
        }
      }
    }
    gl.bindVertexArray(null);
    this.evict();
    return waiting;
  }

  destroy() {
    this.abort.abort();
    for (const s of SLOTS) this.set(s, null);
    this.dropTextures();
    for (const p of Object.values(this.progs)) this.gl.deleteProgram(p.prog);
    this.gl.deleteBuffer(this.corner);
    this.gl.deleteVertexArray(this.quadVao);
    if (this.edgeVbo) {
      this.gl.deleteBuffer(this.edgeVbo);
      this.edgeVbo = null;
    }
    this.lost = true;
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

function edgePoints(e: EdgeModel["edges"][number], a: { x: number; y: number }, b: { x: number; y: number }): number[] {
  if (!e.arc) return [a.x, a.y, b.x, b.y];
  const { cx, cy, r, a1, a2, ccw } = e.arc;
  let sweep = a2 - a1;
  if (ccw) while (sweep > 0) sweep -= Math.PI * 2;
  else while (sweep < 0) sweep += Math.PI * 2;
  const n = Math.max(2, Math.ceil((Math.abs(sweep) * r) / 10));
  const pts = [a.x, a.y];
  for (let i = 0; i <= n; i++) {
    const t = a1 + (sweep * i) / n;
    pts.push(cx + r * Math.cos(t), cy + r * Math.sin(t));
  }
  return pts;
}

const CAP = 8;
/** A thick polyline with round caps as triangles whose vertices carry the direction to push them out by half the width. */
function strokeEdge(raw: number[], verts: number[]): Uint32Array {
  const pts: number[] = [];
  for (let i = 0; i < raw.length; i += 2) {
    const n = pts.length;
    if (n && Math.hypot(raw[i] - pts[n - 2], raw[i + 1] - pts[n - 1]) < 1e-3) continue;
    pts.push(raw[i], raw[i + 1]);
  }
  const count = pts.length / 2;
  if (count < 2) return new Uint32Array(0);
  const base = verts.length / 5;
  const normals: number[] = [];
  for (let i = 0; i < count - 1; i++) {
    const dx = pts[i * 2 + 2] - pts[i * 2];
    const dy = pts[i * 2 + 3] - pts[i * 2 + 1];
    const len = Math.hypot(dx, dy);
    normals.push(-dy / len, dx / len);
  }
  const idx: number[] = [];
  for (let i = 0; i < count; i++) {
    const p = Math.max(0, i - 1);
    const q = Math.min(count - 2, i);
    let mx = normals[p * 2] + normals[q * 2];
    let my = normals[p * 2 + 1] + normals[q * 2 + 1];
    const ml = Math.hypot(mx, my) || 1;
    mx /= ml;
    my /= ml;
    const k = 1 / Math.max(mx * normals[q * 2] + my * normals[q * 2 + 1], 0.25);
    verts.push(pts[i * 2], pts[i * 2 + 1], mx * k, my * k, 1, pts[i * 2], pts[i * 2 + 1], -mx * k, -my * k, -1);
    if (i < count - 1) {
      const v = base + i * 2;
      idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  }
  const cap = (i: number, nx: number, ny: number, fx: number, fy: number) => {
    const c = verts.length / 5;
    verts.push(pts[i * 2], pts[i * 2 + 1], 0, 0, 0);
    for (let s = 0; s <= CAP; s++) {
      const t = (Math.PI * s) / CAP;
      verts.push(pts[i * 2], pts[i * 2 + 1], nx * Math.cos(t) + fx * Math.sin(t), ny * Math.cos(t) + fy * Math.sin(t), 1);
    }
    for (let s = 0; s < CAP; s++) idx.push(c, c + 1 + s, c + 2 + s);
  };
  const [n0x, n0y] = [normals[0], normals[1]];
  const [nlx, nly] = [normals[normals.length - 2], normals[normals.length - 1]];
  cap(0, n0x, n0y, -n0y, n0x);
  cap(count - 1, nlx, nly, nly, -nlx);
  return new Uint32Array(idx);
}
