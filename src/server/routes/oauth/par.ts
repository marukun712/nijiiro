import { z } from "zod";
import { corsHeaders } from "../../../utils/http.ts";
import { checkClient } from "../../services/auth/client.ts";
import { checkDpop, getNonce } from "../../services/auth/dpop.ts";
import {
	parRequests,
	parSchema,
	usedChallenges,
} from "../../services/auth/store.ts";
import { errorResponse } from "./response.ts";

const requestLifetime = 300;
const challengeLifetime = 24 * 60 * 60 * 1000;

export async function handlePar(req: Request): Promise<Response> {
	if (req.method !== "POST") return errorResponse("method must be POST");

	const jkt = await checkDpop(req);
	// checkDpop は成功時にサムプリント(string)、失敗時にエラーの内容を返す
	if (typeof jkt !== "string") return errorResponse(jkt.description, jkt.error);

	const body = new URLSearchParams(await req.text());

	const result = parSchema.safeParse(Object.fromEntries(body));
	if (!result.success) return errorResponse(z.prettifyError(result.error));

	const challenge = result.data.code_challenge;
	const challengeExpiresAt = usedChallenges.get(challenge);
	if (challengeExpiresAt && challengeExpiresAt > Date.now()) {
		return errorResponse("code_challenge already used");
	}

	const clientError = await checkClient(result.data);
	if (clientError) return errorResponse(clientError, "invalid_client");

	usedChallenges.set(challenge, Date.now() + challengeLifetime);

	const requestUri = `urn:ietf:params:oauth:request_uri:${crypto.randomUUID()}`;
	parRequests.set(requestUri, {
		params: result.data,
		jkt,
		expiresAt: Date.now() + requestLifetime * 1000,
	});

	return Response.json(
		{ request_uri: requestUri, expires_in: requestLifetime },
		{ status: 201, headers: { ...corsHeaders, "DPoP-Nonce": getNonce() } },
	);
}
