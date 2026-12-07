// Light, dark or whatever the system says. The choice lives in localStorage and as data-theme on <html>;
// app.html sets the attribute before the first paint so a saved choice never flashes the other theme.

export type ThemeChoice = 'system' | 'light' | 'dark';

export const THEMES: { value: ThemeChoice; label: string }[] = [
	{ value: 'system', label: 'System' },
	{ value: 'light', label: 'Light' },
	{ value: 'dark', label: 'Dark' }
];

export const theme = $state({ choice: 'system' as ThemeChoice, systemDark: false });

export function isDark() {
	return theme.choice === 'dark' || (theme.choice === 'system' && theme.systemDark);
}

/** Reads the saved choice and follows system changes. Call once, in the browser. */
export function initTheme() {
	const media = matchMedia('(prefers-color-scheme: dark)');
	theme.systemDark = media.matches;
	media.addEventListener('change', (e) => (theme.systemDark = e.matches));
	const saved = document.documentElement.dataset.theme;
	theme.choice = saved === 'light' || saved === 'dark' ? saved : 'system';
}

export function setTheme(choice: ThemeChoice) {
	theme.choice = choice;
	const root = document.documentElement;
	try {
		if (choice === 'system') localStorage.removeItem('theme');
		else localStorage.setItem('theme', choice);
	} catch {
		// Storage can be off (private windows, blocked cookies). The choice still holds for this page.
	}
	if (choice === 'system') delete root.dataset.theme;
	else root.dataset.theme = choice;
}
