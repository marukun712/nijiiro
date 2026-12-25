import type { DidDocument } from "@atcute/identity";
import type { Did } from "@atcute/lexicons/syntax";

export function createDidDoc(
	did: Did,
	handle: string,
	publicKey: string,
	pdsUrl: string,
): DidDocument {
	return {
		"@context": [
			"https://www.w3.org/ns/did/v1",
			"https://w3id.org/security/multikey/v1",
			"https://w3id.org/security/suites/secp256k1-2019/v1",
		],
		id: did,
		alsoKnownAs: [`at://${handle}`],
		verificationMethod: [
			{
				id: `${did}#atproto`,
				type: "Multikey",
				controller: did,
				publicKeyMultibase: publicKey,
			},
		],
		service: [
			{
				id: "#atproto_pds",
				type: "AtprotoPersonalDataServer",
				serviceEndpoint: pdsUrl,
			},
		],
	};
}
