/**
 * WebGL2 drawing for the replay: round dots and thin lines, each kind in one instanced draw. Positions are in
 * world units and the camera is applied on the GPU, so moving it costs nothing and nothing gets redrawn on the CPU.
 */

/** Numbers for one draw, grown as needed and reused between frames. */
export class Batch {
	data: Float32Array;
	n = 0;
	constructor(readonly stride: number) {
		this.data = new Float32Array(stride * 1024);
	}
	reset() {
		this.n = 0;
	}
	/** Makes room for one more and returns where it starts. */
	next(): number {
		if ((this.n + 1) * this.stride > this.data.length) {
			const more = new Float32Array(this.data.length * 2);
			more.set(this.data);
			this.data = more;
		}
		return this.n++ * this.stride;
	}
}

const rgbs = new Map<string, [number, number, number]>();
/** A #rrggbb color as 0–1 channels. */
export function rgb(hex: string): [number, number, number] {
	let c = rgbs.get(hex);
	if (!c) {
		const v = parseInt(hex.slice(1), 16);
		c = [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
		rgbs.set(hex, c);
	}
	return c;
}

/** A dot: x, y, radius in CSS pixels (0 means the org dot size), r, g, b, alpha. */
export const DOT = 7;
export function dot(b: Batch, x: number, y: number, r: number, c: [number, number, number], a: number) {
	const i = b.next();
	const d = b.data;
	d[i] = x;
	d[i + 1] = y;
	d[i + 2] = r;
	d[i + 3] = c[0];
	d[i + 4] = c[1];
	d[i + 5] = c[2];
	d[i + 6] = a;
}

/** A line: x0, y0, x1, y1, r, g, b, alpha. */
export const LINE = 8;
export function line(b: Batch, x0: number, y0: number, x1: number, y1: number, c: [number, number, number], a: number) {
	const i = b.next();
	const d = b.data;
	d[i] = x0;
	d[i + 1] = y0;
	d[i + 2] = x1;
	d[i + 3] = y1;
	d[i + 4] = c[0];
	d[i + 5] = c[1];
	d[i + 6] = c[2];
	d[i + 7] = a;
}

export interface View {
	x: number;
	y: number;
	scale: number;
	width: number;
	height: number;
	dpr: number;
	/** Radius of an org dot, in CSS pixels. */
	dot: number;
}

const HEAD = `#version 300 es
precision highp float;
uniform vec2 cam;
uniform float scale;
uniform vec2 size;
uniform float dpr;
uniform float orgDot;
vec4 clip(vec2 s) {
	return vec4(s.x / size.x * 2.0 - 1.0, 1.0 - s.y / size.y * 2.0, 0.0, 1.0);
}
vec2 screen(vec2 p) {
	return (p - cam) * scale + size * 0.5;
}
`;

// Each dot is a square a pixel bigger than it, cut round in the fragment shader with a one pixel soft edge.
const DOT_VS = `${HEAD}
layout(location = 0) in vec2 corner;
layout(location = 1) in vec2 pos;
layout(location = 2) in float rad;
layout(location = 3) in vec4 col;
out vec2 v;
out float r;
out vec4 c;
void main() {
	r = rad > 0.0 ? rad : orgDot;
	v = corner * (r + 1.0 / dpr);
	gl_Position = clip(screen(pos) + v);
	c = col;
}`;
const DOT_FS = `${HEAD}
in vec2 v;
in float r;
in vec4 c;
out vec4 o;
void main() {
	float a = c.a * clamp((r - length(v)) * dpr + 0.5, 0.0, 1.0);
	o = vec4(c.rgb * a, a);
}`;

// Each line is a one pixel wide quad along it, with soft long edges.
const LINE_VS = `${HEAD}
layout(location = 0) in vec2 corner;
layout(location = 1) in vec4 ends;
layout(location = 2) in vec4 col;
out float v;
out vec4 c;
void main() {
	vec2 a = screen(ends.xy);
	vec2 b = screen(ends.zw);
	vec2 d = b - a;
	float len = length(d);
	vec2 n = len > 0.0 ? vec2(-d.y, d.x) / len : vec2(0.0, 1.0);
	v = corner.y * (0.5 + 1.0 / dpr);
	gl_Position = clip(mix(a, b, corner.x) + n * v);
	c = col;
}`;
const LINE_FS = `${HEAD}
in float v;
in vec4 c;
out vec4 o;
void main() {
	float a = c.a * clamp((0.5 - abs(v)) * dpr + 0.5, 0.0, 1.0);
	o = vec4(c.rgb * a, a);
}`;

type Program = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
type Layer = { vao: WebGLVertexArrayObject; buf: WebGLBuffer; n: number; prog: Program; stride: number };

export class ReplayGl {
	private constructor(
		private gl: WebGL2RenderingContext,
		private bg: [number, number, number],
		private treeLines: Layer,
		private treeDots: Layer,
		private beams: Layer,
		private dots: Layer,
	) {}

	/** Null when the browser has no WebGL2, or only a slow software one. */
	static create(canvas: HTMLCanvasElement, background: string, lost: () => void): ReplayGl | null {
		const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, failIfMajorPerformanceCaveat: true });
		if (!gl) return null;
		canvas.addEventListener('webglcontextlost', (e) => {
			e.preventDefault();
			lost();
		});
		const program = (vs: string, fs: string): Program | null => {
			const p = gl.createProgram();
			for (const [type, src] of [
				[gl.VERTEX_SHADER, vs],
				[gl.FRAGMENT_SHADER, fs],
			] as const) {
				const s = gl.createShader(type)!;
				gl.shaderSource(s, src);
				gl.compileShader(s);
				if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
					console.warn(gl.getShaderInfoLog(s));
					return null;
				}
				gl.attachShader(p, s);
			}
			gl.linkProgram(p);
			if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
				console.warn(gl.getProgramInfoLog(p));
				return null;
			}
			const u: Program['u'] = {};
			for (const name of ['cam', 'scale', 'size', 'dpr', 'orgDot']) u[name] = gl.getUniformLocation(p, name);
			return { p, u };
		};
		const dotProg = program(DOT_VS, DOT_FS);
		const lineProg = program(LINE_VS, LINE_FS);
		if (!dotProg || !lineProg) return null;

		const quad = (pts: number[]) => {
			const b = gl.createBuffer();
			gl.bindBuffer(gl.ARRAY_BUFFER, b);
			gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.STATIC_DRAW);
			return b;
		};
		const dotCorners = quad([-1, -1, 1, -1, -1, 1, 1, 1]);
		const lineCorners = quad([0, -1, 1, -1, 0, 1, 1, 1]);
		// Attribute sizes after the corner, which is always location 0.
		const layer = (prog: Program, corners: WebGLBuffer, sizes: number[]): Layer => {
			const vao = gl.createVertexArray();
			gl.bindVertexArray(vao);
			gl.bindBuffer(gl.ARRAY_BUFFER, corners);
			gl.enableVertexAttribArray(0);
			gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
			const buf = gl.createBuffer();
			gl.bindBuffer(gl.ARRAY_BUFFER, buf);
			const stride = sizes.reduce((a, b) => a + b, 0);
			let at = 0;
			sizes.forEach((size, i) => {
				gl.enableVertexAttribArray(i + 1);
				gl.vertexAttribPointer(i + 1, size, gl.FLOAT, false, stride * 4, at * 4);
				gl.vertexAttribDivisor(i + 1, 1);
				at += size;
			});
			gl.bindVertexArray(null);
			return { vao, buf, n: 0, prog, stride };
		};
		const dotLayer = () => layer(dotProg, dotCorners, [2, 1, 4]);
		const lineLayer = () => layer(lineProg, lineCorners, [4, 4]);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		return new ReplayGl(gl, rgb(background), lineLayer(), dotLayer(), lineLayer(), dotLayer());
	}

	private upload(l: Layer, b: Batch) {
		const gl = this.gl;
		gl.bindBuffer(gl.ARRAY_BUFFER, l.buf);
		gl.bufferData(gl.ARRAY_BUFFER, b.data.subarray(0, b.n * b.stride), gl.DYNAMIC_DRAW);
		l.n = b.n;
	}

	/** The branches and org dots, kept on the GPU until the layout changes. */
	setTree(lines: Batch, dots: Batch) {
		this.upload(this.treeLines, lines);
		this.upload(this.treeDots, dots);
	}

	/** Draws the tree, then beams under the moving dots. */
	render(v: View, beams: Batch, dots: Batch) {
		const gl = this.gl;
		const w = Math.round(v.width * v.dpr);
		const h = Math.round(v.height * v.dpr);
		const canvas = gl.canvas as HTMLCanvasElement;
		if (canvas.width !== w || canvas.height !== h) {
			canvas.width = w;
			canvas.height = h;
		}
		this.upload(this.beams, beams);
		this.upload(this.dots, dots);
		gl.viewport(0, 0, w, h);
		gl.clearColor(this.bg[0], this.bg[1], this.bg[2], 1);
		gl.clear(gl.COLOR_BUFFER_BIT);
		let used: Program | null = null;
		for (const l of [this.treeLines, this.treeDots, this.beams, this.dots]) {
			if (!l.n) continue;
			if (used !== l.prog) {
				used = l.prog;
				gl.useProgram(l.prog.p);
				gl.uniform2f(l.prog.u.cam, v.x, v.y);
				gl.uniform1f(l.prog.u.scale, v.scale);
				gl.uniform2f(l.prog.u.size, v.width, v.height);
				gl.uniform1f(l.prog.u.dpr, v.dpr);
				gl.uniform1f(l.prog.u.orgDot, v.dot);
			}
			gl.bindVertexArray(l.vao);
			gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, l.n);
		}
		gl.bindVertexArray(null);
	}
}
