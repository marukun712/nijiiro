import { decode } from "@atcute/cbor";
import { isCommit } from "@atcute/repo";
import { LocalBlockStore } from "../../../blockstore/local.ts";
import { REPO_DIR } from "../../../paths.ts";
import type { FirehoseService } from "./firehose.ts";
import type { RepoContext, RepoService } from "./repo.ts";

export async function loadRepo(path: string): Promise<RepoContext> {
	console.log("[main] loading repo from", path);
	const storage = new LocalBlockStore(path);
	const rootCid = await storage.getRoot();
	if (!rootCid) {
		throw new Error(`${path} not found. run: bun run build`);
	}

	const rootBytes = await storage.get(rootCid);
	if (!rootBytes) {
		throw new Error(`commit block missing in ${path}`);
	}

	const commit = decode(rootBytes);
	if (!isCommit(commit)) {
		throw new Error(`invalid commit in ${path}`);
	}

	console.log("[main] repo ready:", commit.did);
	return { storage, commit, rootCid };
}

// 手動buildがあった時に自動で#syncを投げる
export async function emitBuildSync(
	service: RepoService,
	firehose: FirehoseService,
): Promise<void> {
	const statusFile = Bun.file(`${REPO_DIR}/refs/status`);
	if (!(await statusFile.exists())) return;

	const text = await statusFile.text();
	if (text.trim() !== "1") return;

	console.log("[main] static build detected, emitting #sync");
	const syncCarBytes = await service.getSyncCarBytes();
	firehose.emitSync(service.commitRev, syncCarBytes);
	await statusFile.delete();
}
