import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';

// The build's version, served at /_app/version.json: the commit, so a deploy can check which one is live.
// Uncommitted changes add the time, so two builds of a dirty tree still differ and open pages see an update.
function version() {
	try {
		const commit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
		const dirty = execSync('git status --porcelain --untracked-files=no', { encoding: 'utf8' }).trim();
		return dirty ? `${commit}-dirty-${Date.now()}` : commit;
	} catch {
		return String(Date.now());
	}
}

export default defineConfig({
	plugins: [
		sveltekit({
			adapter: adapter(),
			version: { name: version() },
			// Everything a page loads comes from this site. SvelteKit adds a nonce for its own inline
			// scripts, and app.html's script uses %sveltekit.nonce%. Styles stay 'unsafe-inline' since a
			// few elements set style="" (the status page's bars), which a nonce can't cover.
			csp: {
				mode: 'auto',
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:'],
					'connect-src': ['self'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self'],
					'frame-ancestors': ['none']
				}
			}
		})
	]
});
