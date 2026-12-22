import { existsSync } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import { z } from "zod";
import config from "../../config.ts";

const recordSchema = z.record(z.string(), z.unknown());

function collectionDir(collection: string): string {
	const override = config.collections[collection];
	if (override) return override;
	return `${config.defaultPath}/${collection}`;
}

function recordPath(collection: string, rkey: string): string {
	return `${collectionDir(collection)}/${rkey}.json`;
}

export async function readRecord(
	collection: string,
	rkey: string,
): Promise<Record<string, unknown> | null> {
	const path = recordPath(collection, rkey);
	const file = Bun.file(path);
	const exists = await file.exists();
	if (!exists) return null;
	const text = await file.text();
	const parsed = recordSchema.safeParse(JSON.parse(text));
	return parsed.success ? parsed.data : null;
}

export async function writeRecord(
	collection: string,
	rkey: string,
	record: Record<string, unknown>,
): Promise<void> {
	const dir = collectionDir(collection);
	await mkdir(dir, { recursive: true });
	await Bun.write(
		recordPath(collection, rkey),
		JSON.stringify(record, null, 2),
	);
}

export async function removeRecord(
	collection: string,
	rkey: string,
): Promise<void> {
	const path = recordPath(collection, rkey);
	const file = Bun.file(path);
	const exists = await file.exists();
	if (!exists) return;
	await file.delete();
}

export async function readAllRecords(
	collection: string,
): Promise<{ rkey: string; record: Record<string, unknown> }[]> {
	const dir = collectionDir(collection);
	if (!existsSync(dir)) return [];
	const results: { rkey: string; record: Record<string, unknown> }[] = [];
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
		const rkey = entry.name.slice(0, -5);
		const text = await Bun.file(`${dir}/${entry.name}`).text();
		const parsed = recordSchema.safeParse(JSON.parse(text));
		if (!parsed.success) continue;
		results.push({ rkey, record: parsed.data });
	}
	return results;
}

export async function listAllCollections(): Promise<string[]> {
	const collections = new Set<string>();
	const overridden = new Set(Object.keys(config.collections));

	if (existsSync(config.defaultPath)) {
		const entries = await readdir(config.defaultPath, { withFileTypes: true });
		for (const entry of entries) {
			if (entry.isDirectory() && !overridden.has(entry.name)) {
				collections.add(entry.name);
			}
		}
	}

	for (const collection of Object.keys(config.collections)) {
		collections.add(collection);
	}

	return Array.from(collections);
}
