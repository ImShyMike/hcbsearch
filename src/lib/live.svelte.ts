// Reloads the page's data every so often while the tab is visible and focused,
// and right away when you come back to it. Call during component setup.
import { refreshAll } from '$app/navigation';

export function liveRefresh(everyMs: number, enabled: () => boolean = () => true) {
	const state = $state({ paused: false });
	$effect(() => {
		const active = () => document.visibilityState === 'visible' && document.hasFocus();
		let busy = false;
		const tick = async () => {
			state.paused = !active();
			if (busy || state.paused || !enabled()) return;
			busy = true;
			await refreshAll().finally(() => (busy = false));
		};
		const timer = setInterval(tick, everyMs);
		const blur = () => (state.paused = true);
		window.addEventListener('focus', tick);
		window.addEventListener('blur', blur);
		document.addEventListener('visibilitychange', tick);
		return () => {
			clearInterval(timer);
			window.removeEventListener('blur', blur);
			window.removeEventListener('focus', tick);
			document.removeEventListener('visibilitychange', tick);
		};
	});
	return state;
}
