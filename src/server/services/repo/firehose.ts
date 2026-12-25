import type { ComAtprotoSyncSubscribeRepos } from "@atcute/atproto";
import { toBytes } from "@atcute/cbor";
import type { Did } from "@atcute/lexicons/syntax";

const BUFFER_SIZE = 100;

type SyncMessage = ComAtprotoSyncSubscribeRepos.Sync & {
	$type: "com.atproto.sync.subscribeRepos#sync";
};

type Message =
	| (ComAtprotoSyncSubscribeRepos.Commit & {
			$type: "com.atproto.sync.subscribeRepos#commit";
	  })
	| SyncMessage;

export type CommitOp = {
	action: "create" | "update" | "delete";
	path: string;
	cid: string | null;
	prev?: string;
};

export type CommitData = {
	rev: string;
	since: string | null;
	commitCid: string;
	diffCar: Uint8Array;
	ops: CommitOp[];
	prevData: string | null;
};

export class FirehoseService {
	private buffer: Message[] = [];
	private waiters = new Set<() => void>();
	lastSeq = Date.now();

	constructor(private did: Did) {}

	nextSeq(): number {
		const now = Date.now();
		this.lastSeq = Math.max(now, this.lastSeq + 1);
		return this.lastSeq;
	}

	private publish(message: Message): void {
		this.buffer.push(message);
		if (this.buffer.length > BUFFER_SIZE) this.buffer.shift();
		for (const wake of this.waiters) wake();
		this.waiters.clear();
	}

	emit(data: CommitData): void {
		this.publish({
			$type: "com.atproto.sync.subscribeRepos#commit",
			seq: this.nextSeq(),
			repo: this.did,
			time: new Date().toISOString(),
			rev: data.rev,
			since: data.since,
			commit: { $link: data.commitCid },
			blocks: toBytes(data.diffCar),
			ops: data.ops.map((op) => ({
				action: op.action,
				path: op.path,
				cid: op.cid !== null ? { $link: op.cid } : null,
				prev: op.prev !== undefined ? { $link: op.prev } : undefined,
			})),
			prevData: data.prevData !== null ? { $link: data.prevData } : undefined,
			blobs: [],
			rebase: false,
			tooBig: false,
		});
	}

	createSync(rev: string, blocks: Uint8Array): SyncMessage {
		return {
			$type: "com.atproto.sync.subscribeRepos#sync",
			seq: this.nextSeq(),
			did: this.did,
			time: new Date().toISOString(),
			rev,
			blocks: toBytes(blocks),
		};
	}

	emitSync(rev: string, blocks: Uint8Array): void {
		this.publish(this.createSync(rev, blocks));
	}

	isExpired(cursor: number): boolean {
		return this.buffer.length === 0 || cursor < this.buffer[0].seq;
	}

	async *listen(cursor: number, signal: AbortSignal): AsyncGenerator<Message> {
		let wake = () => {};
		signal.addEventListener("abort", () => wake());
		while (!signal.aborted) {
			const next = this.buffer.find((message) => message.seq > cursor);
			if (next) {
				cursor = next.seq;
				yield next;
				continue;
			}
			await new Promise<void>((resolve) => {
				wake = resolve;
				this.waiters.add(resolve);
			});
		}
	}
}
