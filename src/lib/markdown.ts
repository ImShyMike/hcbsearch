// The small part of Markdown organizations use in their message on HCB: paragraphs, headings, lists,
// bold, italics, code and links. Text is escaped piece by piece and only tags made here are added, so
// nothing the writer typed ends up as HTML.

const escape = (s: string) =>
	s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const SAFE_URL = /^(https?:\/\/|mailto:)/i;

function link(url: string, label: string) {
	return `<a href="${escape(url)}" rel="nofollow ugc noopener" target="_blank">${label}</a>`;
}

function emphasis(s: string) {
	return s
		.replace(/\*\*(?=\S)(.+?)\*\*/g, '<strong>$1</strong>')
		.replace(/__(?=\S)(.+?)__/g, '<strong>$1</strong>')
		.replace(/\*(?=[^\s*])([^*]+?)\*/g, '<em>$1</em>')
		.replace(/(^|[^\w])_(?=[^\s_])([^_]+?)_(?![\w])/g, '$1<em>$2</em>');
}

// Links, bare URLs and code spans, found in the raw text. Each becomes a placeholder so the rules
// for the rest of the text leave it alone.
const TOKENS = /`([^`\n]+)`|!?\[([^\]\n]*)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>()[\]"'`]*[^\s<>()[\]"'`.,;:!?*_])/g;

function inline(text: string): string {
	const held: string[] = [];
	const hold = (html: string) => `\u0000${held.push(html) - 1}\u0000`;
	let out = '';
	let last = 0;
	for (const m of text.matchAll(TOKENS)) {
		out += text.slice(last, m.index);
		last = m.index + m[0].length;
		const [whole, code, label, url, bare] = m;
		if (code !== undefined) out += hold(`<code>${escape(code)}</code>`);
		else if (bare !== undefined) out += hold(link(bare, escape(bare)));
		else if (SAFE_URL.test(url)) out += hold(link(url, emphasis(escape(label || url))));
		else out += whole;
	}
	out += text.slice(last);
	return emphasis(escape(out)).replace(/\u0000(\d+)\u0000/g, (_, i) => held[Number(i)]);
}

/** The message as HTML blocks (paragraphs and lists), each with how much text it holds. */
export function markdownBlocks(text: string): { html: string; length: number }[] {
	const blocks: { html: string; length: number }[] = [];
	let para: string[] = [];
	// Cast so TypeScript doesn't treat it as always null: flush() changes it.
	let list = null as { tag: 'ul' | 'ol'; items: string[] } | null;

	const flush = () => {
		if (para.length) blocks.push({ html: `<p>${para.map(inline).join('<br>')}</p>`, length: para.join(' ').length });
		if (list) {
			const items = list.items.map((i) => `<li>${inline(i)}</li>`).join('');
			blocks.push({ html: `<${list.tag}>${items}</${list.tag}>`, length: list.items.join(' ').length });
		}
		para = [];
		list = null;
	};

	for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
		const line = raw.replace(/^\s*>\s?/, '');
		if (!line.trim() || /^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
			flush();
			continue;
		}
		const heading = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
		if (heading) {
			flush();
			blocks.push({ html: `<p><strong>${inline(heading[1])}</strong></p>`, length: heading[1].length });
			continue;
		}
		const item = /^\s*(?:([-*+])|\d+[.)])\s+(.*)$/.exec(line);
		if (item) {
			const tag = item[1] ? 'ul' : 'ol';
			if (list?.tag !== tag) flush();
			list ??= { tag, items: [] };
			list.items.push(item[2]);
			continue;
		}
		if (list && /^\s/.test(raw)) {
			list.items[list.items.length - 1] += ' ' + line.trim();
			continue;
		}
		if (list) flush();
		para.push(line.trim());
	}
	flush();
	return blocks;
}

/** The message as HTML. */
export const renderMarkdown = (text: string) =>
	markdownBlocks(text)
		.map((b) => b.html)
		.join('');

/** The message as plain text, for places that can't show formatting. */
export const markdownText = (text: string) =>
	text
		.replace(/!?\[([^\]\n]*)\]\(([^)\s]+)\)/g, (_, label, url) => label || url)
		.replace(/^\s*#{1,6}\s+/gm, '')
		.replace(/\*\*|__|`/g, '')
		.replace(/\s+/g, ' ')
		.trim();
