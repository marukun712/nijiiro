import { createHash } from "node:crypto";
import {
	calculateJwkThumbprint,
	EmbeddedJWK,
	type JWK,
	type JWTPayload,
	jwtVerify,
} from "jose";

const nonceLifetime = 5 * 60 * 1000;

let nonce = crypto.randomUUID();
let previousNonce = crypto.randomUUID();
let nonceCreatedAt = Date.now();
let usedJtis = new Set<string>();
let previousJtis = new Set<string>();

export function getNonce(): string {
	if (Date.now() - nonceCreatedAt > nonceLifetime) {
		previousNonce = nonce;
		previousJtis = usedJtis;
		nonce = crypto.randomUUID();
		usedJtis = new Set();
		nonceCreatedAt = Date.now();
	}
	return nonce;
}

export type DpopError = {
	error: string;
	description: string;
};

export async function checkDpop(
	req: Request,
	accessToken?: string,
): Promise<string | DpopError> {
	const proof = req.headers.get("DPoP");
	if (!proof) {
		return { error: "invalid_dpop_proof", description: "missing DPoP header" };
	}

	let payload: JWTPayload;
	let jwk: JWK | undefined;
	try {
		const verified = await jwtVerify(proof, EmbeddedJWK, {
			typ: "dpop+jwt",
			algorithms: ["ES256"],
			maxTokenAge: "5m",
		});
		payload = verified.payload;
		jwk = verified.protectedHeader.jwk;
	} catch {
		return { error: "invalid_dpop_proof", description: "invalid DPoP proof" };
	}
	if (!jwk) {
		return { error: "invalid_dpop_proof", description: "missing DPoP jwk" };
	}

	const url = new URL(req.url);
	if (payload.htm !== req.method || payload.htu !== url.origin + url.pathname) {
		return {
			error: "invalid_dpop_proof",
			description: "DPoP htm or htu mismatch",
		};
	}
	if (accessToken !== undefined) {
		const ath = createHash("sha256").update(accessToken).digest("base64url");
		if (payload.ath !== ath) {
			return { error: "invalid_dpop_proof", description: "DPoP ath mismatch" };
		}
	}
	let jtis: Set<string>;
	if (payload.nonce === getNonce()) {
		jtis = usedJtis;
	} else if (payload.nonce === previousNonce) {
		jtis = previousJtis;
	} else {
		return { error: "use_dpop_nonce", description: "DPoP nonce required" };
	}
	if (typeof payload.jti !== "string") {
		return { error: "invalid_dpop_proof", description: "missing DPoP jti" };
	}
	if (jtis.has(payload.jti)) {
		return { error: "invalid_dpop_proof", description: "DPoP jti reused" };
	}
	jtis.add(payload.jti);

	return calculateJwkThumbprint(jwk);
}
