// The preview images link previews show (og:image): a 1200×630 PNG with a page's name, picture and
// main figures. Drawn with satori (layout to SVG) and resvg (SVG to PNG), using the fonts next to this
// file only, so every server draws the same text.
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import { proxied } from '#lib/image.ts';
import { loadImage } from '#lib/server/images.ts';
import regularFont from './fonts/NotoSans-Regular.ttf?inline';
import boldFont from './fonts/NotoSans-Bold.ttf?inline';

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

export interface Card {
	title: string;
	subtitle?: string | null;
	/** A logo or photo address, drawn through the image cache. */
	image?: string | null;
	round?: boolean;
	figures?: { label: string; value: string }[];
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

const INK = '#1f2328';
const MUTED = '#59636e';

function layout(card: Card, image: string | null): Node {
	const title = printable(card.title) || 'Untitled';
	const subtitle = card.subtitle ? printable(card.subtitle) : '';
	const figures = (card.figures ?? []).slice(0, 3);
	return el(
		'div',
		{
			display: 'flex',
			flexDirection: 'column',
			width: '100%',
			height: '100%',
			background: '#fbfbfc',
			fontFamily: 'Noto Sans',
			color: INK
		},
		[
			el('div', { display: 'flex', flexDirection: 'column', flexGrow: 1, padding: '60px 72px 56px' }, [
				el('div', { display: 'flex', fontSize: 30, fontWeight: 700, color: '#3f0a87' }, 'HCB Search'),
				el('div', { display: 'flex', alignItems: 'center', flexGrow: 1, gap: 44 }, [
					image &&
						el('img', { width: 150, height: 150, flexShrink: 0, borderRadius: card.round ? 75 : 26, border: '2px solid #e5e8eb', background: '#fff', objectFit: 'cover' }, undefined, {
							src: image,
							width: 150,
							height: 150
						}),
					el('div', { display: 'flex', flexDirection: 'column', flexShrink: 1, minWidth: 0 }, [
						el('div', { display: 'block', fontSize: title.length > 36 ? 58 : 70, fontWeight: 700, lineHeight: 1.15, lineClamp: 2 }, title),
						subtitle && el('div', { display: 'block', fontSize: 32, color: MUTED, marginTop: 14, lineClamp: 1 }, subtitle)
					].filter(Boolean))
				].filter(Boolean)),
				figures.length > 0 &&
					el(
						'div',
						{ display: 'flex', gap: 80 },
						figures.map((f) =>
							el('div', { display: 'flex', flexDirection: 'column' }, [
								el('div', { display: 'flex', fontSize: 28, color: MUTED }, f.label),
								el('div', { display: 'flex', fontSize: 50, fontWeight: 700, marginTop: 2 }, f.value)
							])
						)
					)
			].filter(Boolean)),
			el('div', { display: 'flex', height: 16, background: '#d7baff' })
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
		const image = await picture(c.image).catch(() => null);
		let svg: string;
		try {
			svg = await satori(layout(c, image) as never, { width: OG_WIDTH, height: OG_HEIGHT, fonts: FONTS });
		} catch {
			// A picture satori can't read: the card without it.
			svg = await satori(layout(c, null) as never, { width: OG_WIDTH, height: OG_HEIGHT, fonts: FONTS });
		}
		return new Uint8Array(new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng());
	});
	remember(key, png);
	return png;
}
