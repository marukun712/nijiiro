import { mkdir, rm } from "node:fs/promises";
import { encode, toBytes } from "@atcute/cbor";
import * as CID from "@atcute/cid";
import { Secp256k1PrivateKeyExportable } from "@atcute/crypto";
import { isNsid } from "@atcute/lexicons/syntax";
import {
	MemoryBlockStore,
	MSTNode,
	NodeStore,
	NodeWrangler,
} from "@atcute/mst";
import { now as tidNow } from "@atcute/tid";
import { REPO_DIR } from "./paths.ts";
import { listAllCollections, readAllRecords } from "./store/json.ts";

function getEnv(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`missing required env var: ${name}`);
	return value;
}

export async function build(isStatic: boolean): Promise<void> {
	const REPO_DID = getEnv("REPO_DID");
	const REPO_SIGNING_KEY_HEX = getEnv("REPO_SIGNING_KEY");

	console.log("[build] loading keypair");
	const keyBytes = Buffer.from(REPO_SIGNING_KEY_HEX, "hex");
	const keypair = await Secp256k1PrivateKeyExportable.importRaw(keyBytes);

	const memory = new MemoryBlockStore();
	const ns = new NodeStore(memory);
	const wrangler = new NodeWrangler(ns);

	console.log("[build] scanning collections");
	const collections = await listAllCollections();
	console.log("[build] found collections:", collections);

	let rootCid: string | null = null;

	for (const collection of collections) {
		if (!isNsid(collection)) {
			console.log(`[build] skipping invalid nsid: ${collection}`);
			continue;
		}
		const records = await readAllRecords(collection);
		console.log(`[build] ${collection}: ${records.length} records`);
		for (const { rkey, record } of records) {
			const recordBytes = encode(record);
			const recordCid = await CID.create(CID.CODEC_DCBOR, recordBytes);
			const recordCidStr = CID.toString(recordCid);
			await memory.put(recordCidStr, recordBytes);
			rootCid = await wrangler.putRecord(
				rootCid,
				`${collection}/${rkey}`,
				CID.toCidLink(recordCid),
			);
		}
	}

	if (rootCid === null) {
		const emptyNode = await ns.put(MSTNode.empty());
		const emptyCid = await emptyNode.cid();
		rootCid = emptyCid.$link;
	}

	const rev = tidNow();
	const commitWithoutSig = {
		version: 3,
		did: REPO_DID,
		data: { $link: rootCid },
		rev,
		prev: null,
	};

	const sigInput = encode(commitWithoutSig);
	const sigBytes = await keypair.sign(sigInput);
	const commit = { ...commitWithoutSig, sig: toBytes(sigBytes) };

	const commitBytes = encode(commit);
	const commitCid = await CID.create(CID.CODEC_DCBOR, commitBytes);
	const commitCidStr = CID.toString(commitCid);
	await memory.put(commitCidStr, commitBytes);

	const rootFile = Bun.file(`${REPO_DIR}/refs/root`);
	const rootExists = await rootFile.exists();
	let prevRoot: string | null = null;
	if (rootExists) {
		const text = await rootFile.text();
		prevRoot = text.trim();
	}

	console.log("[build] cleaning", REPO_DIR);
	await rm(REPO_DIR, { recursive: true, force: true });
	await mkdir(REPO_DIR, { recursive: true });

	console.log("[build] writing blocks");
	for (const [cidStr, bytes] of memory.blocks) {
		await Bun.write(`${REPO_DIR}/${cidStr}`, bytes);
	}

	console.log("[build] writing refs");
	await mkdir(`${REPO_DIR}/refs`, { recursive: true });
	await Bun.write(`${REPO_DIR}/refs/root`, commitCidStr);

	if (isStatic && prevRoot !== commitCidStr) {
		await Bun.write(`${REPO_DIR}/refs/status`, "1");
	}

	console.log("[build] done. root:", commitCidStr);
}
