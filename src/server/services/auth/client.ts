import { lookup } from "node:dns/promises";
import { BlockList } from "node:net";
import { z } from "zod";
import type { ParRequest } from "./store.ts";

const blockList = new BlockList();
blockList.addSubnet("127.0.0.0", 8, "ipv4");
blockList.addSubnet("10.0.0.0", 8, "ipv4");
blockList.addSubnet("172.16.0.0", 12, "ipv4");
blockList.addSubnet("192.168.0.0", 16, "ipv4");
blockList.addSubnet("169.254.0.0", 16, "ipv4");
blockList.addAddress("::1", "ipv6");
blockList.addSubnet("fc00::", 7, "ipv6");
blockList.addSubnet("fe80::", 10, "ipv6");

export async function isPrivateHost(hostname: string): Promise<boolean> {
	const addresses = await lookup(hostname, { all: true }).catch(() => []);
	if (addresses.length === 0) return true;
	return addresses.some((address) =>
		blockList.check(address.address, address.family === 6 ? "ipv6" : "ipv4"),
	);
}

const clientMetadataSchema = z.object({
	client_id: z.string(),
	application_type: z.enum(["web", "native"]).default("web"),
	grant_types: z
		.array(z.string())
		.refine((types) => types.includes("authorization_code"), {
			message: "grant_types must include authorization_code",
		}),
	response_types: z
		.array(z.string())
		.refine((types) => types.includes("code"), {
			message: "response_types must include code",
		}),
	redirect_uris: z.array(z.string()).min(1),
	scope: z.string().refine((scope) => scope.split(" ").includes("atproto"), {
		message: "scope must include atproto",
	}),
	dpop_bound_access_tokens: z.literal(true),
	token_endpoint_auth_method: z.literal("none").optional(),
});

function isValidRedirectUri(
	uri: string,
	clientId: URL,
	applicationType: "web" | "native",
): boolean {
	const url = URL.parse(uri);
	if (!url) return false;
	if (url.protocol === "https:") {
		if (applicationType === "native") return url.origin === clientId.origin;
		return true;
	}
	if (url.protocol === "http:") {
		return url.hostname === "127.0.0.1" || url.hostname === "[::1]";
	}
	if (applicationType === "native") {
		const scheme = clientId.hostname.split(".").reverse().join(".");
		return uri.startsWith(`${scheme}:/`) && !uri.startsWith(`${scheme}://`);
	}
	return false;
}

export async function checkClient(
	params: ParRequest["params"],
): Promise<string | null> {
	const url = URL.parse(params.client_id);
	if (url?.protocol !== "https:") return "client_id must be https URL";
	if (await isPrivateHost(url.hostname)) return "client_id host is not allowed";

	const res = await fetch(url, { redirect: "error" }).catch(() => null);
	if (res?.status !== 200) return "failed to fetch client metadata";
	if (!res.headers.get("content-type")?.startsWith("application/json")) {
		return "client metadata must be application/json";
	}

	const result = clientMetadataSchema.safeParse(
		await res.json().catch(() => null),
	);
	if (!result.success) return z.prettifyError(result.error);
	const metadata = result.data;

	if (metadata.client_id !== params.client_id) return "client_id mismatch";
	if (!metadata.redirect_uris.includes(params.redirect_uri)) {
		return "redirect_uri not registered";
	}
	if (
		!isValidRedirectUri(params.redirect_uri, url, metadata.application_type)
	) {
		return "invalid redirect_uri for application_type";
	}
	const allowedScopes = metadata.scope.split(" ");
	for (const scope of params.scope.split(" ")) {
		if (!allowedScopes.includes(scope)) return `scope not allowed: ${scope}`;
	}
	return null;
}
