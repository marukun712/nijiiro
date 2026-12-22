import { existsSync } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import * as CID from "@atcute/cid";
import config from "../../config.ts";

const blobDir = `${config.defaultPath}/blobs`;

export async function putBlob(bytes: Uint8Array): Promise<string> {
	const cid = await CID.create(CID.CODEC_RAW, bytes);
	const cidStr = CID.toString(cid);
	await mkdir(blobDir, { recursive: true });
	await Bun.write(`${blobDir}/${cidStr}`, bytes);
	return cidStr;
}

export async function getBlob(cid: string): Promise<Uint8Array | null> {
	const path = `${blobDir}/${cid}`;
	const file = Bun.file(path);
	const exists = await file.exists();
	if (!exists) return null;
	return await file.bytes();
}

export async function listBlobCids(): Promise<string[]> {
	if (!existsSync(blobDir)) return [];
	const cids: string[] = [];
	for (const entry of await readdir(blobDir, { withFileTypes: true })) {
		if (entry.isFile()) cids.push(entry.name);
	}
	return cids.sort();
}
