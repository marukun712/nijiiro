import { mkdir } from "node:fs/promises";
import { Secp256k1PrivateKeyExportable } from "@atcute/crypto";
import { RECORDS_DIR } from "../src/paths.ts";

const keypair = await Secp256k1PrivateKeyExportable.createKeypair();
const signingKeyHex = await keypair.exportPrivateKey("rawHex");

const adminPasswordBytes = crypto.getRandomValues(new Uint8Array(16));
const adminPassword = Buffer.from(adminPasswordBytes).toString("base64");

console.log(`REPO_SIGNING_KEY=${signingKeyHex}`);
console.log(`ADMIN_PASSWORD=${adminPassword}`);

const displayName = prompt("Display name:");
if (displayName) {
	const profileDir = `${RECORDS_DIR}/app.bsky.actor.profile`;
	await mkdir(profileDir, { recursive: true });
	await Bun.write(
		`${profileDir}/self.json`,
		JSON.stringify({ $type: "app.bsky.actor.profile", displayName }, null, 2),
	);
	console.log(`Profile created: ${profileDir}/self.json`);
}
