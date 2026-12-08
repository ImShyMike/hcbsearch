// Builds src/lib/data/world.json, the map on /stats: Natural Earth 1:110m countries as SVG paths
// (Equal Earth projection), keyed by ISO alpha-2. Run from a folder holding the two inputs:
//   curl -LO https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json
//   curl -LO https://cdn.jsdelivr.net/npm/i18n-iso-countries@7/codes.json
//   bun <this file> <repo>/src/lib/data/world.json
const topo = await Bun.file('countries-110m.json').json();
const codes: string[][] = await Bun.file('codes.json').json();
const alpha2 = new Map(codes.map(([a2, , num]) => [num, a2]));
const { scale: [sx, sy], translate: [tx, ty] } = topo.transform;
// Decode delta-encoded, quantized arcs to [lon, lat].
const arcs: [number, number][][] = topo.arcs.map((arc: number[][]) => {
	let x = 0, y = 0;
	return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty] as [number, number]; });
});
const ring = (ids: number[]) => {
	const pts: [number, number][] = [];
	for (const i of ids) {
		const a = i < 0 ? [...arcs[~i]].reverse() : arcs[i];
		pts.push(...(pts.length ? a.slice(1) : a));
	}
	return pts;
};
// Equal Earth (Šavrič, Patterson and Jenny 2018).
const [A1, A2, A3, A4] = [1.340264, -0.081106, 0.000893, 0.003796];
const M = Math.sqrt(3) / 2;
const project = ([lon, lat]: [number, number]) => {
	const l = (lon * Math.PI) / 180, p = (lat * Math.PI) / 180;
	const t = Math.asin(M * Math.sin(p)), t2 = t * t, t6 = t2 * t2 * t2;
	return [(l * Math.cos(t)) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))), t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))];
};
const geoms = topo.objects.countries.geometries.filter((g: any) => g.id !== '010'); // no Antarctica
// Rings that cross the 180° line (Russia, Fiji) jump across the whole map: pin their far points to the
// edge the ring mostly sits on.
const unwrap = (r: [number, number][]) => {
	if (!r.some((p, i) => i && Math.abs(p[0] - r[i - 1][0]) > 180)) return r;
	const east = r.reduce((n, p) => n + p[0], 0) / r.length > 0;
	return r.map(([lon, lat]) => [east ? (lon < 0 ? 180 : lon) : lon > 0 ? -180 : lon, lat] as [number, number]);
};
const polys = geoms.map((g: any) => (g.type === 'Polygon' ? [g.arcs] : g.arcs).map((p: number[][]) => p.map((r) => unwrap(ring(r)).map(project))));
// Fit to 1000 wide.
const all = polys.flat(3) as number[][];
const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
const W = 1000, k = W / (x1 - x0), H = Math.round((y1 - y0) * k);
const r1 = (n: number) => Math.round(n * 10) / 10;
const path = (poly: number[][][][]) =>
	poly.map((p) => p.map((r) => {
		let out = '', px = 0, py = 0;
		r.forEach(([x, y], i) => {
			const X = r1((x - x0) * k), Y = r1((y1 - y) * k);
			if (i === 0) out += `M${X} ${Y}`;
			else { const dx = r1(X - px), dy = r1(Y - py); if (dx || dy) out += `l${dx} ${dy}`; }
			px = X; py = Y;
		});
		return out + 'z';
	}).join('')).join('');
const countries = geoms.map((g: any, i: number) => ({ code: alpha2.get(g.id) ?? null, name: g.properties.name, d: path(polys[i]) }));
// Places too small for 1:110m, drawn as dots: [lon, lat].
const SMALL: Record<string, [number, number]> = {
	SG: [103.82, 1.35], HK: [114.17, 22.32], MO: [113.55, 22.17], MP: [145.75, 15.18], GU: [144.79, 13.44], NF: [167.95, -29.04],
	KM: [43.87, -11.88], CW: [-68.99, 12.17], AW: [-69.97, 12.52], VI: [-64.9, 18.34], AG: [-61.8, 17.08], BB: [-59.54, 13.19],
	BM: [-64.75, 32.3], BH: [50.56, 26.07], SC: [55.49, -4.68], MU: [57.55, -20.35], MV: [73.22, 3.2], MT: [14.38, 35.94],
	LU: [6.13, 49.61], AD: [1.52, 42.5], MC: [7.42, 43.74], LI: [9.55, 47.16], SM: [12.46, 43.94]
};
const points = Object.fromEntries(Object.entries(SMALL).map(([c, ll]) => { const [x, y] = project(ll); return [c, [r1((x - x0) * k), r1((y1 - y) * k)]]; }));
const out = { width: W, height: H, countries, points };
await Bun.write(process.argv[2], JSON.stringify(out));
console.log(W, H, countries.length, 'no code:', countries.filter((c: any) => !c.code).map((c: any) => c.name).join(', '));
