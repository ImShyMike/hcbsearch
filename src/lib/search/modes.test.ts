import { expect, test } from 'bun:test';
import { isSearchMode, modeHref } from './modes';

test('modeHref leaves defaults out of the URL', () => {
	expect(modeHref('transactions', '')).toBe('/');
	expect(modeHref('transactions', 'uber')).toBe('/?q=uber');
	expect(modeHref('orgs', 'robotics club', 2)).toBe('/?mode=orgs&q=robotics+club&page=2');
});

test('isSearchMode only accepts known modes', () => {
	expect(isSearchMode('cards')).toBe(true);
	expect(isSearchMode('constructor')).toBe(false);
	expect(isSearchMode(null)).toBe(false);
});
