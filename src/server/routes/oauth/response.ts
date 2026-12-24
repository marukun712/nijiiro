import { corsHeaders } from "../../../utils/http.ts";
import { getNonce } from "../../services/auth/dpop.ts";

export function errorResponse(
	description: string,
	error = "invalid_request",
): Response {
	return Response.json(
		{ error, error_description: description },
		{ status: 400, headers: { ...corsHeaders, "DPoP-Nonce": getNonce() } },
	);
}
