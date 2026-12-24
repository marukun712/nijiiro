import config from "../../../config.ts";

export function handleWellKnown(
	pathname: string,
	did: string,
	pdsUrl: string,
): Response | null {
	const origin = new URL(pdsUrl).origin;
	if (pathname === "/.well-known/oauth-protected-resource") {
		console.log("[main] serving oauth-protected-resource");
		return Response.json(
			{ resource: origin, authorization_servers: [origin] },
			{ headers: { "access-control-allow-origin": "*" } },
		);
	}
	if (pathname === "/.well-known/oauth-authorization-server") {
		console.log("[main] serving oauth-authorization-server");
		return Response.json(
			{
				issuer: origin,
				authorization_endpoint: `${origin}/oauth/authorize`,
				token_endpoint: `${origin}/oauth/token`,
				pushed_authorization_request_endpoint: `${origin}/oauth/par`,
				response_types_supported: ["code"],
				grant_types_supported: ["authorization_code", "refresh_token"],
				code_challenge_methods_supported: ["S256"],
				token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
				token_endpoint_auth_signing_alg_values_supported: ["ES256"],
				scopes_supported: ["atproto", "transition:generic"],
				dpop_signing_alg_values_supported: ["ES256"],
				authorization_response_iss_parameter_supported: true,
				require_pushed_authorization_requests: true,
				client_id_metadata_document_supported: true,
			},
			{ headers: { "access-control-allow-origin": "*" } },
		);
	}
	if (pathname === "/.well-known/did.json") {
		console.log("[main] serving did.json");
		return new Response(JSON.stringify(config.didDoc, null, 2), {
			headers: {
				"content-type": "application/json",
				"access-control-allow-origin": "*",
			},
		});
	}
	if (pathname === "/.well-known/atproto-did") {
		console.log("[main] serving atproto-did");
		return new Response(did, {
			headers: {
				"content-type": "text/plain",
				"access-control-allow-origin": "*",
			},
		});
	}
	return null;
}
