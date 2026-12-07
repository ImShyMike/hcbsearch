// What the server needs to know about the viewer's screen to render a page the way their
// browser would: their time zone and language for times, and how wide charts were last time.
// The browser sets the cookies (src/app.html, MonthChart); until it has, those parts fill in on load.

export interface View {
	tz: string | null;
	locale: string | null;
	chartWidth: number | null;
}

function validZone(tz: string | undefined) {
	if (!tz || !/^[\w+\-/]{1,64}$/.test(tz)) return null;
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: tz });
		return tz;
	} catch {
		return null;
	}
}

function validLocale(locale: string | undefined) {
	if (!locale || !/^[\w-]{2,35}$/.test(locale)) return null;
	try {
		return Intl.DateTimeFormat.supportedLocalesOf(locale).length ? locale : null;
	} catch {
		return null;
	}
}

export function viewFrom(cookies: { get(name: string): string | undefined }): View {
	const w = Number(cookies.get('cw'));
	return {
		tz: validZone(cookies.get('tz')),
		locale: validLocale(cookies.get('locale')),
		chartWidth: Number.isInteger(w) && w >= 100 && w <= 4000 ? w : null
	};
}

/** Remembers a chart's width for the next page the server renders. */
export function saveChartWidth(width: number) {
	document.cookie = `cw=${Math.round(width)}; path=/; max-age=31536000; samesite=lax`;
}
