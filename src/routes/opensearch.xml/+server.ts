// Lets browsers add this site as a search engine (linked from app.html).
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
	const o = url.origin;
	const body = `<?xml version="1.0" encoding="UTF-8"?>
<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/" xmlns:moz="http://www.mozilla.org/2006/browser/search/">
	<ShortName>HCB Search</ShortName>
	<Description>Search public HCB transactions</Description>
	<InputEncoding>UTF-8</InputEncoding>
	<Image width="64" height="64" type="image/png">${o}/favicon.png</Image>
	<Url type="text/html" method="get" template="${o}/?q={searchTerms}"/>
	<Url type="application/x-suggestions+json" method="get" template="${o}/api/suggest?q={searchTerms}"/>
	<Url type="application/opensearchdescription+xml" rel="self" template="${o}/opensearch.xml"/>
	<moz:SearchForm>${o}/</moz:SearchForm>
</OpenSearchDescription>
`;
	return new Response(body, {
		headers: { 'content-type': 'application/opensearchdescription+xml; charset=utf-8', 'cache-control': 'public, max-age=86400' }
	});
};
