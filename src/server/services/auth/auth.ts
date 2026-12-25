import { AuthRequiredError, ForbiddenError } from "@atcute/xrpc-server";
import {
	ScopeMissingError,
	ScopePermissionsTransition,
} from "@atproto/oauth-scopes";
import { checkDpop, getNonce } from "./dpop.ts";
import { accessTokens, type Session } from "./store.ts";

function getAccessToken(req: Request): string | null {
	const authorization = req.headers.get("authorization");
	if (!authorization?.startsWith("DPoP ")) return null;
	return authorization.slice("DPoP ".length);
}

function findSession(token: string): Session | null {
	const session = accessTokens.get(token);
	if (!session) return null;
	if (session.expiresAt < Date.now()) {
		accessTokens.delete(token);
		return null;
	}
	return session;
}

function unauthorized(error: string, description: string): Response {
	return Response.json(
		{ error, message: description },
		{
			status: 401,
			headers: {
				"DPoP-Nonce": getNonce(),
				"WWW-Authenticate": `DPoP error="${error}", error_description="${description}"`,
			},
		},
	);
}

export async function checkAuth(req: Request): Promise<Response | null> {
	if (!req.headers.get("authorization")) return null;

	const token = getAccessToken(req);
	if (!token) return unauthorized("invalid_token", "DPoP token required");
	const session = findSession(token);
	if (!session)
		return unauthorized("invalid_token", "invalid or expired token");

	const jkt = await checkDpop(req, token);
	// checkDpop は成功時にサムプリント(string)、失敗時にエラーの内容を返す
	if (typeof jkt !== "string") return unauthorized(jkt.error, jkt.description);
	if (jkt !== session.jkt) {
		return unauthorized("invalid_dpop_proof", "DPoP key mismatch");
	}
	return null;
}

export type PermissionCheck = (permissions: ScopePermissionsTransition) => void;

export type VerifyToken = (
	req: Request,
	check?: PermissionCheck,
) => Promise<void>;

export async function verifyToken(
	req: Request,
	check?: PermissionCheck,
): Promise<void> {
	const token = getAccessToken(req);
	const session = token ? findSession(token) : null;
	if (!session) {
		throw new AuthRequiredError({ message: "authentication required" });
	}
	if (!check) return;
	try {
		check(new ScopePermissionsTransition(session.scope));
	} catch (err) {
		if (err instanceof ScopeMissingError) {
			throw new ForbiddenError({ message: err.message });
		}
		throw err;
	}
}
