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
let usedJtis = new Set<string>();

setInterval(() => {
	nonce = crypto.randomUUID();
	usedJtis = new Set();
}, nonceLifetime).unref();

export function getNonce(): string {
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

	// proofに含まれる鍵で検証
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

	// proofに含まれるHTTP情報と一致しているか
	const url = new URL(req.url);
	if (payload.htm !== req.method || payload.htu !== url.origin + url.pathname) {
		return {
			error: "invalid_dpop_proof",
			description: "DPoP htm or htu mismatch",
		};
	}

	// アクセストークンを検証
	if (accessToken !== undefined) {
		const ath = createHash("sha256").update(accessToken).digest("base64url");
		if (payload.ath !== ath) {
			return { error: "invalid_dpop_proof", description: "DPoP ath mismatch" };
		}
	}

	// nonceが現在のものか
	if (payload.nonce !== getNonce()) {
		return { error: "use_dpop_nonce", description: "DPoP nonce required" };
	}
	// 使用済みのproofではないか
	if (typeof payload.jti !== "string") {
		return { error: "invalid_dpop_proof", description: "missing DPoP jti" };
	}
	if (usedJtis.has(payload.jti)) {
		return { error: "invalid_dpop_proof", description: "DPoP jti reused" };
	}
	usedJtis.add(payload.jti);

	return calculateJwkThumbprint(jwk);
}
