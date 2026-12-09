// The preview images link previews show (og:image): a dark 1200×630 PNG. Slack crops it to the
// middle square and shows that at about 110px, so everything sits in that square and nothing is drawn
// small: a picture and the name, one figure, and a row of faces. Drawn with satori (layout to SVG) and
// resvg (SVG to PNG), using the fonts next to this file only, so every server draws the same text.
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import { proxied } from '#lib/image.ts';
import { loadImage } from '#lib/server/images.ts';
import regularFont from './fonts/NotoSans-Regular.ttf?inline';
import boldFont from './fonts/NotoSans-Bold.ttf?inline';

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

export interface Face {
	/** A logo or photo address, drawn through the image cache. Left out of the card without one. */
	src: string | null;
	name: string;
	/** People are round, organizations are rounded squares. */
	round?: boolean;
}

export interface Card {
	title: string;
	/** The big picture beside the title, left out when it has none. Null draws the site's icon. */
	picture: Face | null;
	figure?: { value: string; label: string } | null;
	/** The row along the bottom: members, a person's orgs, or the one person a page is about. */
	faces?: Face[];
	/** How many there are in all, when that's more than the row shows. */
	facesTotal?: number;
	/** Said beside the row, as a single person's name. */
	facesLabel?: string | null;
}

const fromDataUrl = (url: string) => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
const FONTS = [
	{ name: 'Noto Sans', data: fromDataUrl(regularFont), weight: 400 as const, style: 'normal' as const },
	{ name: 'Noto Sans', data: fromDataUrl(boldFont), weight: 700 as const, style: 'normal' as const }
];

// The fonts cover Latin, Greek and Cyrillic. Anything else (emoji, CJK) would draw as nothing,
// so it's taken out and the spaces around it closed up.
const OUTSIDE_FONTS = /[^ -~ -ɏͰ-ϿЀ-ӿḀ-ỿ -⁯₠-⃏℀-⅏]/gu;
const printable = (s: string) => s.replace(OUTSIDE_FONTS, '').replace(/\s+/g, ' ').trim();

// Formats both satori and resvg can draw.
const DRAWABLE = new Set(['image/png', 'image/jpeg', 'image/gif']);

async function picture(src: string | null | undefined) {
	if (!src) return null;
	let url: URL;
	try {
		url = new URL(src);
	} catch {
		return null;
	}
	if (!proxied(url)) return null;
	const image = await loadImage(url);
	const type = image?.type.split(';')[0].trim();
	if (!image || !type || !DRAWABLE.has(type)) return null;
	return `data:${type};base64,${Buffer.from(image.body).toString('base64')}`;
}

type Node = { type: string; props: Record<string, unknown> };
const el = (type: string, style: Record<string, unknown>, children?: unknown, props: Record<string, unknown> = {}): Node => ({
	type,
	props: { ...props, style, children }
});

const LAVENDER = '#d7baff';
const PURPLE = '#3f0a87';
// The site's dark look, with the main figure in lavender.
const COLORS = { bg: '#131518', text: '#e3e6ea', muted: '#9ba5b0', figure: LAVENDER };
// The middle square, which a square crop keeps whole.
const SIDE = OG_HEIGHT;
const PAD = 48;
const PICTURE = 100;
const FACE = 88;
const ROW = 5;

/** Money as a headline: $62.50, $3.9K, $145K, $3.6M. */
export function shortMoney(cents: number) {
	const sign = cents < 0 ? '−' : '';
	const d = Math.abs(cents) / 100;
	const trim = (s: string) => s.replace(/\.0$/, '');
	if (d >= 1e9) return `${sign}$${trim((d / 1e9).toFixed(1))}B`;
	if (d >= 1e6) return `${sign}$${trim((d / 1e6).toFixed(d >= 1e8 ? 0 : 1))}M`;
	if (d >= 1e4) return `${sign}$${Math.round(d / 1e3)}K`;
	if (d >= 1e3) return `${sign}$${trim((d / 1e3).toFixed(1))}K`;
	return `${sign}$${Number.isInteger(d) ? d : d.toFixed(2)}`;
}

/** A count as a headline: 537, 7.4K, 361K. */
export function shortCount(n: number) {
	if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
	if (n >= 1e4) return `${Math.round(n / 1e3)}K`;
	if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
	return String(n);
}

function siteIcon(size: number): Node {
	return el('svg', { flexShrink: 0 }, [
		el('path', {}, undefined, {
			d: 'M31.125 16c0 6.406-.822 10.06-2.944 12.181C26.06 30.303 22.406 31.125 16 31.125s-10.06-.822-12.181-2.944C1.697 26.06.875 22.406.875 16S1.697 5.94 3.819 3.819C5.94 1.697 9.594.875 16 .875s10.06.822 12.181 2.944C30.303 5.94 31.125 9.594 31.125 16Z',
			fill: '#fff',
			stroke: PURPLE,
			'stroke-width': 1.75
		}),
		el('circle', {}, undefined, { cx: 13.75, cy: 13.75, r: 6.5, fill: 'none', stroke: PURPLE, 'stroke-width': 3 }),
		el('path', {}, undefined, { d: 'm18.75 18.75 6 6', fill: 'none', stroke: PURPLE, 'stroke-width': 3, 'stroke-linecap': 'round' })
	], { width: size, height: size, viewBox: '0 0 32 32' });
}

/** A logo or photo, on its own background so transparent logos stay transparent. */
function face(f: Face, src: string, size: number, ring?: { width: number; color: string }): Node {
	const radius = f.round ? size / 2 : size * 0.22;
	const img = el('img', { width: size, height: size, flexShrink: 0, borderRadius: radius, objectFit: 'cover' }, undefined, { src, width: size, height: size });
	if (!ring) return img;
	// The ring keeps overlapping faces apart. A solid disc behind the picture, rather than a border on it,
	// so the picture's soft edge can't show past the ring.
	const outer = size + 2 * ring.width;
	return el(
		'div',
		{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: outer, height: outer, flexShrink: 0, borderRadius: f.round ? outer / 2 : radius + ring.width, background: ring.color },
		[img]
	);
}

function layout(card: Card, pictures: Map<string, string>): Node {
	const colors = COLORS;
	const pic = (f: Face) => (f.src && pictures.get(f.src)) || null;
	const picture = card.picture && pic(card.picture);
	const title = printable(card.title) || 'Untitled';
	const titleSize = title.length <= 10 ? 64 : title.length <= 18 ? 54 : 46;
	const value = card.figure?.value ?? '';
	const figureSize = value.length <= 5 ? 170 : value.length <= 7 ? 140 : 110;
	// Only faces with a picture, and the rest counted after them.
	const faces = (card.faces ?? []).flatMap((f) => {
		const src = pic(f);
		return src ? [{ f, src }] : [];
	}).slice(0, ROW);
	const more = (card.facesTotal ?? card.faces?.length ?? 0) - faces.length;
	return el(
		'div',
		{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', background: colors.bg, fontFamily: 'Noto Sans', color: colors.text },
		[
			// satori adds padding to the size, so the box is the square less its padding.
			el('div', { display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: SIDE - 2 * PAD, height: SIDE - 2 * PAD }, [
				el('div', { display: 'flex', alignItems: 'center', gap: 24 }, [
					card.picture ? picture && face(card.picture, picture, PICTURE) : siteIcon(PICTURE),
					el('div', { display: 'block', flexShrink: 1, minWidth: 0, fontSize: titleSize, fontWeight: 700, lineHeight: 1.1, lineClamp: 2 }, title)
				].filter(Boolean)),
				card.figure
					? el('div', { display: 'flex', flexDirection: 'column' }, [
							el('div', { display: 'flex', fontSize: figureSize, fontWeight: 700, lineHeight: 1, letterSpacing: -4, color: colors.figure }, value),
							el('div', { display: 'block', fontSize: 54, marginTop: 6, lineClamp: 1, color: colors.muted }, printable(card.figure.label))
						])
					: el('div', { display: 'flex' }),
				faces.length > 0 || card.facesLabel
					? el('div', { display: 'flex', alignItems: 'center' }, [
							...faces.map(({ f, src }, i) => el('div', { display: 'flex', marginLeft: i === 0 ? 0 : -22 }, [face(f, src, FACE, { width: 5, color: colors.bg })])),
							more > 0 ? el('div', { display: 'flex', fontSize: 50, fontWeight: 700, marginLeft: 18 }, `+${shortCount(more)}`) : null,
							card.facesLabel
								? el('div', { display: 'block', flexShrink: 1, minWidth: 0, fontSize: 44, fontWeight: 700, marginLeft: faces.length ? 20 : 0, lineClamp: 1 }, printable(card.facesLabel))
								: null
						].filter(Boolean))
					: el('div', { display: 'flex' })
			])
		]
	);
}

// Drawing takes a moment of CPU, so a crawler opening many pages at once waits in line.
const AT_ONCE = 2;
let running = 0;
const waiting: (() => void)[] = [];

async function turn<T>(work: () => Promise<T>): Promise<T> {
	if (running >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
	running++;
	try {
		return await work();
	} finally {
		running--;
		waiting.shift()?.();
	}
}

// Recent cards, so a link pasted in a few chats is drawn once. Figures change, so not for long.
const KEEP_MS = 60 * 60 * 1000;
const KEEP_BYTES = 4 * 1024 * 1024;
const drawn = new Map<string, { at: number; png: Uint8Array<ArrayBuffer> }>();
let drawnBytes = 0;

function remember(key: string, png: Uint8Array<ArrayBuffer>) {
	const old = drawn.get(key);
	if (old) drawnBytes -= old.png.byteLength;
	drawn.delete(key);
	drawn.set(key, { at: Date.now(), png });
	drawnBytes += png.byteLength;
	for (const [k, v] of drawn) {
		if (drawnBytes <= KEEP_BYTES) break;
		drawn.delete(k);
		drawnBytes -= v.png.byteLength;
	}
}

/** The card as a PNG. `key` names it in the short-lived cache. */
export async function drawCard(key: string, card: () => Promise<Card | null>): Promise<Uint8Array<ArrayBuffer> | null> {
	const hit = drawn.get(key);
	if (hit && Date.now() - hit.at < KEEP_MS) return hit.png;
	const c = await card();
	if (!c) return null;
	const png = await turn(async () => {
		const sources = [c.picture?.src, ...(c.faces ?? []).slice(0, ROW * 2).map((f) => f.src)].filter((x): x is string => !!x);
		const pictures = new Map<string, string>();
		await Promise.all(
			[...new Set(sources)].map(async (src) => {
				const data = await picture(src).catch(() => null);
				if (data) pictures.set(src, data);
			})
		);
		let svg: string;
		try {
			svg = await satori(layout(c, pictures) as never, { width: OG_WIDTH, height: OG_HEIGHT, fonts: FONTS });
		} catch {
			// A picture satori can't read: the card without pictures.
			svg = await satori(layout(c, new Map()) as never, { width: OG_WIDTH, height: OG_HEIGHT, fonts: FONTS });
		}
		return new Uint8Array(new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng());
	});
	remember(key, png);
	return png;
}
