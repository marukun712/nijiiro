import { createHash } from "node:crypto";
import { z } from "zod";
import { corsHeaders } from "../../../utils/http.ts";
import { REPO_DID } from "../../env.ts";
import { checkDpop, getNonce } from "../../services/auth/dpop.ts";
import {
	accessTokens,
	authCodes,
	refreshTokens,
} from "../../services/auth/store.ts";
import { errorResponse } from "./response.ts";

const accessLifetime = 15 * 60;
const refreshLifetime = 7 * 24 * 60 * 60;

// grant_type の値を見て、どちらの z.object で検証するかを切り替える
// 検証後は data.grant_type で分岐すると、その中で使えるプロパティが型で絞り込まれる
const tokenSchema = z.discriminatedUnion("grant_type", [
	z.object({
		grant_type: z.literal("authorization_code"),
		client_id: z.string().min(1),
		code: z.string().min(1),
		redirect_uri: z.string().min(1),
		code_verifier: z.string().min(1),
	}),
	z.object({
		grant_type: z.literal("refresh_token"),
		client_id: z.string().min(1),
		refresh_token: z.string().min(1),
	}),
]);

function issueTokens(clientId: string, jkt: string, scope: string): Response {
	const accessToken = crypto.randomUUID();
	const refreshToken = crypto.randomUUID();
	accessTokens.set(accessToken, {
		clientId,
		jkt,
		scope,
		expiresAt: Date.now() + accessLifetime * 1000,
	});
	refreshTokens.set(refreshToken, {
		clientId,
		jkt,
		scope,
		expiresAt: Date.now() + refreshLifetime * 1000,
	});

	return Response.json(
		{
			access_token: accessToken,
			token_type: "DPoP",
			expires_in: accessLifetime,
			refresh_token: refreshToken,
			scope,
			sub: REPO_DID,
		},
		{
			headers: {
				...corsHeaders,
				"DPoP-Nonce": getNonce(),
				"cache-control": "no-store",
			},
		},
	);
}

export async function handleToken(req: Request): Promise<Response> {
	if (req.method !== "POST") return errorResponse("method must be POST");

	const jkt = await checkDpop(req);
	// checkDpop は成功時にサムプリント(string)、失敗時にエラーの内容を返す
	if (typeof jkt !== "string") return errorResponse(jkt.description, jkt.error);

	const body = new URLSearchParams(await req.text());
	const result = tokenSchema.safeParse(Object.fromEntries(body));
	if (!result.success) return errorResponse(z.prettifyError(result.error));
	const data = result.data;

	if (data.grant_type === "authorization_code") {
		const authCode = authCodes.get(data.code);
		authCodes.delete(data.code);
		if (!authCode || authCode.expiresAt < Date.now()) {
			return errorResponse("invalid code", "invalid_grant");
		}
		if (
			authCode.params.client_id !== data.client_id ||
			authCode.params.redirect_uri !== data.redirect_uri
		) {
			return errorResponse(
				"client_id or redirect_uri mismatch",
				"invalid_grant",
			);
		}
		if (authCode.jkt !== jkt) {
			return errorResponse("DPoP key mismatch", "invalid_grant");
		}
		const challenge = createHash("sha256")
			.update(data.code_verifier)
			.digest("base64url");
		if (challenge !== authCode.params.code_challenge) {
			return errorResponse("invalid code_verifier", "invalid_grant");
		}
		return issueTokens(data.client_id, jkt, authCode.params.scope);
	}

	const session = refreshTokens.get(data.refresh_token);
	refreshTokens.delete(data.refresh_token);
	if (!session || session.expiresAt < Date.now()) {
		return errorResponse("invalid refresh_token", "invalid_grant");
	}
	if (session.clientId !== data.client_id || session.jkt !== jkt) {
		return errorResponse("client_id or DPoP key mismatch", "invalid_grant");
	}
	return issueTokens(session.clientId, jkt, session.scope);
}
