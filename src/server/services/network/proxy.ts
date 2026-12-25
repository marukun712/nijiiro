import { posix } from "node:path";
import type { PrivateKey } from "@atcute/crypto";
import {
	CompositeDidDocumentResolver,
	PlcDidDocumentResolver,
	WebDidDocumentResolver,
} from "@atcute/identity-resolver";
import type { Did, Nsid } from "@atcute/lexicons/syntax";
import { isDid, isNsid } from "@atcute/lexicons/syntax";
import { XRPCError } from "@atcute/xrpc-server";
import { createServiceJwt } from "@atcute/xrpc-server/auth";
import { isPrivateHost } from "../auth/client.ts";

const didResolver = new CompositeDidDocumentResolver({
	methods: {
		plc: new PlcDidDocumentResolver(),
		web: new WebDidDocumentResolver(),
	},
});

function nsidFromPath(path: string): Nsid | null {
	const [, prefix, nsid] = path.split("/");
	if (prefix !== "xrpc" || !isNsid(nsid)) return null;
	return nsid;
}

function isResolvableDid(
	did: Did,
): did is `did:plc:${string}` | `did:web:${string}` {
	return did.startsWith("did:plc:") || did.startsWith("did:web:");
}

async function resolveService(
	service: string,
): Promise<{ did: Did; url: string } | null> {
	const hashIdx = service.indexOf("#");
	if (hashIdx === -1) return null;

	const did = service.slice(0, hashIdx);
	const fragment = service.slice(hashIdx);

	if (!isDid(did) || !isResolvableDid(did)) return null;

	let didDoc: Awaited<ReturnType<typeof didResolver.resolve>>;
	try {
		didDoc = await didResolver.resolve(did);
	} catch {
		return null;
	}

	for (const svc of didDoc.service ?? []) {
		if (svc.id === fragment && typeof svc.serviceEndpoint === "string") {
			const endpoint = URL.parse(svc.serviceEndpoint);
			if (endpoint?.protocol !== "https:") return null;
			if (await isPrivateHost(endpoint.hostname)) return null;
			return { did, url: svc.serviceEndpoint };
		}
	}
	return null;
}

async function proxyToService(
	req: Request,
	nsid: Nsid,
	did: Did,
	keypair: PrivateKey,
	verifyToken: (req: Request) => Promise<void>,
	serviceUrl: string,
	serviceDid: Did,
): Promise<Response> {
	const url = new URL(req.url);
	const targetUrl = new URL(url.pathname + url.search, serviceUrl).href;
	const headers = new Headers(req.headers);
	headers.delete("host");
	headers.delete("atproto-proxy");

	await verifyToken(req);
	const serviceToken = await createServiceJwt({
		keypair,
		issuer: did,
		audience: serviceDid,
		lxm: nsid,
	});
	headers.set("authorization", `Bearer ${serviceToken}`);

	return fetch(targetUrl, {
		method: req.method,
		headers,
		body: req.method !== "GET" && req.method !== "HEAD" ? req.body : null,
	});
}

export function createProxyMiddleware(
	next: (req: Request) => Promise<Response> | Response,
	did: string,
	keypair: PrivateKey,
	verifyToken: (req: Request) => Promise<void>,
): (req: Request) => Promise<Response> {
	return async (req: Request) => {
		const url = new URL(req.url);
		const normalizedPathname = posix.normalize(url.pathname);
		if (normalizedPathname !== url.pathname) {
			url.pathname = normalizedPathname;
			req = new Request(url.href, req);
		}
		console.log("[proxy]", req.method, url.pathname);

		const nsid = nsidFromPath(url.pathname);
		if (!nsid || !isDid(did)) return next(req);

		const proxyHeader = req.headers.get("atproto-proxy");

		let serviceUrl: string;
		let serviceDid: Did;

		if (proxyHeader && !nsid.startsWith("com.atproto.")) {
			const resolved = await resolveService(proxyHeader);
			if (!resolved) {
				return new Response(
					JSON.stringify({
						error: "InvalidRequest",
						message: `unable to resolve service: ${proxyHeader}`,
					}),
					{ status: 400, headers: { "content-type": "application/json" } },
				);
			}
			serviceUrl = resolved.url;
			serviceDid = resolved.did;
		} else {
			return next(req);
		}

		console.log("[proxy] forwarding to service:", serviceDid, nsid);
		try {
			return await proxyToService(
				req,
				nsid,
				did,
				keypair,
				verifyToken,
				serviceUrl,
				serviceDid,
			);
		} catch (err) {
			if (err instanceof XRPCError) {
				console.log("[proxy] service error:", err.status, err.error, nsid);
				return new Response(
					JSON.stringify({ error: err.error, message: err.message }),
					{
						status: err.status,
						headers: { "content-type": "application/json" },
					},
				);
			}
			throw err;
		}
	};
}
