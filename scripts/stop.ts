// Stopping on SIGTERM (systemd, a deploy, a process manager) or SIGINT (Ctrl+C): the first one runs `stop` and
// exits when it's done, a second one quits right away. `stop` gets `limit` seconds before the process quits anyway.
export function onStop(stop: (signal: string) => Promise<void>, limit = 20) {
	let stopping = false;
	const handle = (signal: NodeJS.Signals) => {
		if (stopping) {
			console.log(`${signal} again, quitting now`);
			process.exit(1);
		}
		stopping = true;
		console.log(`${signal}: stopping (send it again to quit now)`);
		setTimeout(() => {
			console.log(`still stopping after ${limit}s, quitting`);
			process.exit(1);
		}, limit * 1000).unref();
		stop(signal).then(
			() => process.exit(0),
			(err) => {
				console.error('stop failed:', err);
				process.exit(1);
			}
		);
	};
	process.on('SIGTERM', handle);
	process.on('SIGINT', handle);
}
