export function withExternalUrl(req: Request, pdsUrl: string): Request {
	const url = new URL(req.url);
	const externalUrl = new URL(url.pathname + url.search, pdsUrl);
	return new Request(externalUrl.href, req);
}

export function handlePreflight(): Response {
	return new Response(null, {
		status: 204,
		headers: {
			"access-control-allow-origin": "*",
			"access-control-allow-methods": "GET, POST, OPTIONS",
			"access-control-allow-headers":
				"Content-Type, Authorization, DPoP, atproto-proxy, atproto-accept-labelers",
		},
	});
}

export function withCors(res: Response): Response {
	const corsRes = new Response(res.body, res);
	corsRes.headers.set("access-control-allow-origin", "*");
	corsRes.headers.set(
		"access-control-expose-headers",
		"DPoP-Nonce, WWW-Authenticate",
	);
	return corsRes;
}
