import { describe, expect, test } from 'bun:test';
import { markdownText, renderMarkdown } from './markdown';

describe('renderMarkdown', () => {
	test('escapes HTML the writer typed', () => {
		expect(renderMarkdown('<script>alert(1)</script> & <3')).toBe('<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; &lt;3</p>');
	});

	test('paragraphs, line breaks, bold and italics', () => {
		expect(renderMarkdown('**Hi** there\n_we_ make *stuff*\n\nsecond')).toBe(
			'<p><strong>Hi</strong> there<br><em>we</em> make <em>stuff</em></p><p>second</p>'
		);
	});

	test('leaves underscores inside words alone', () => {
		expect(renderMarkdown('snake_case_name')).toBe('<p>snake_case_name</p>');
	});

	test('links, bare URLs and bold links', () => {
		expect(renderMarkdown('**[kidney.wiki](https://kidney.wiki)** or https://x.dev/a_b_c.')).toBe(
			'<p><strong><a href="https://kidney.wiki" rel="nofollow ugc noopener" target="_blank">kidney.wiki</a></strong> or ' +
				'<a href="https://x.dev/a_b_c" rel="nofollow ugc noopener" target="_blank">https://x.dev/a_b_c</a>.</p>'
		);
	});

	test('only links to http, https and mailto', () => {
		expect(renderMarkdown('[hi](javascript:alert(1))')).not.toContain('<a');
		expect(renderMarkdown('[x](https://a.b/?q="><img>)')).not.toContain('<img');
	});

	test('images become links', () => {
		expect(renderMarkdown('![logo](https://a.b/l.png)')).toBe(
			'<p><a href="https://a.b/l.png" rel="nofollow ugc noopener" target="_blank">logo</a></p>'
		);
	});

	test('headings and lists, with or without a blank line before them', () => {
		expect(renderMarkdown('# Fund\nThis can include:\n- one\n- two\n  more\n\n1. a\n2. b')).toBe(
			'<p><strong>Fund</strong></p><p>This can include:</p><ul><li>one</li><li>two more</li></ul><ol><li>a</li><li>b</li></ol>'
		);
	});

	test('code spans keep their text as is', () => {
		expect(renderMarkdown('run `**x** <b>`')).toBe('<p>run <code>**x** &lt;b&gt;</code></p>');
	});
});

test('markdownText', () => {
	expect(markdownText('# Hi\n**[site](https://a.b)** is `cool`')).toBe('Hi site is cool');
});
