// The card that shows a time in full while it's hovered. Every time on a page shares one card
// (TimeCard.svelte, in the layout), which moves to whichever time the pointer is over.

export const timeCard = $state<{ at: number | null; anchor: Element | null }>({ at: null, anchor: null });

let timer: ReturnType<typeof setTimeout> | undefined;

function show(at: number, anchor: Element) {
	timeCard.at = at;
	timeCard.anchor = anchor;
}

function hide() {
	timeCard.at = null;
	timeCard.anchor = null;
}

/** Spread onto an element to show `at` in the card while the pointer rests on it. */
export function hoverTime(at: Date | string | null | undefined) {
	if (!at) return {};
	const ms = new Date(at).getTime();
	if (Number.isNaN(ms)) return {};
	return {
		onpointerenter(e: PointerEvent) {
			if (e.pointerType === 'touch') return;
			const anchor = e.currentTarget as Element;
			clearTimeout(timer);
			// Opens after a short rest, then follows the pointer from time to time right away.
			if (timeCard.at !== null) show(ms, anchor);
			else timer = setTimeout(() => show(ms, anchor), 300);
		},
		onpointerleave() {
			clearTimeout(timer);
			timer = setTimeout(hide, 100);
		}
	};
}

export function hideTimeCard() {
	clearTimeout(timer);
	hide();
}
