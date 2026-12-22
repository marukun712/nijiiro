import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import type { BlockMap, ReadonlyBlockStore } from "@atcute/mst";

export class LocalBlockStore implements ReadonlyBlockStore {
	constructor(readonly repoPath: string) {}

	async get(cid: string): Promise<Uint8Array<ArrayBuffer> | null> {
		const path = `${this.repoPath}/${cid}`;
		const file = Bun.file(path);
		const exists = await file.exists();
		if (!exists) return null;
		return await file.bytes();
	}

	async getMany(
		cids: string[],
	): Promise<{ found: BlockMap; missing: string[] }> {
		const found: BlockMap = new Map();
		const missing: string[] = [];
		for (const cid of cids) {
			const bytes = await this.get(cid);
			if (bytes) found.set(cid, bytes);
			else missing.push(cid);
		}
		return { found, missing };
	}

	async has(cid: string): Promise<boolean> {
		const bytes = await this.get(cid);
		return bytes !== null;
	}

	async getRoot(): Promise<string | null> {
		const path = `${this.repoPath}/refs/root`;
		const file = Bun.file(path);
		const exists = await file.exists();
		if (!exists) return null;
		const text = await file.text();
		return text.trim();
	}

	async *iterAllBlocks(): AsyncIterable<{ cidStr: string; bytes: Uint8Array }> {
		if (!existsSync(this.repoPath)) return;
		const entries = await readdir(this.repoPath, { withFileTypes: true });
		for (const entry of entries) {
			if (!entry.isFile() || entry.name === "refs") continue;
			const bytes = await Bun.file(`${this.repoPath}/${entry.name}`).bytes();
			yield { cidStr: entry.name, bytes };
		}
	}
}
