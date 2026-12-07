// Shared by the crawler and the status page.

/** Requests to HCB allowed in any 5 minutes: 85% of HCB's 1,000 per IP, leaving room for a browser on the same IP. */
export const MAX_REQUESTS = Number(process.env.HCB_MAX_REQUESTS ?? 850);
