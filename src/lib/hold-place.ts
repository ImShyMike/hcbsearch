// Keeps a control at the same spot on screen across a navigation: a pager's buttons stay under the pointer
// even when the next page's rows are taller or shorter. Put data-hold="<name>" on the control's box and
// holdPlace on its links' clicks; the layout calls restorePlace after every navigation.

let pending: { name: string; top: number; at: number } | null = null;

export function holdPlace(e: MouseEvent) {
	// A new tab or window leaves this page as it is.
	if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
	const box = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-hold]');
	if (box?.dataset.hold) pending = { name: box.dataset.hold, top: box.getBoundingClientRect().top, at: Date.now() };
}

export function restorePlace() {
	const held = pending;
	pending = null;
	// Only right after the click: a navigation that started some other way doesn't move the page.
	if (!held || Date.now() - held.at > 15_000) return;
	const box = document.querySelector(`[data-hold="${CSS.escape(held.name)}"]`);
	if (box) window.scrollBy(0, box.getBoundingClientRect().top - held.top);
}
