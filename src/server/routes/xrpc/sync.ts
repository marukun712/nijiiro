import {
	ComAtprotoSyncGetBlob,
	ComAtprotoSyncGetLatestCommit,
	ComAtprotoSyncGetRepo,
	ComAtprotoSyncGetRepoStatus,
	ComAtprotoSyncListBlobs,
	ComAtprotoSyncListRepos,
	ComAtprotoSyncSubscribeRepos,
} from "@atcute/atproto";
import type { XRPCRouter } from "@atcute/xrpc-server";
import { XRPCError, XRPCSubscriptionError } from "@atcute/xrpc-server";
import { fileTypeFromBuffer } from "file-type";
import type { FirehoseService } from "../../services/repo/firehose.ts";
import type { RepoService } from "../../services/repo/repo.ts";

function requireSameDid(did: string, service: RepoService) {
	if (did !== service.did) {
		throw new XRPCError({
			status: 404,
			error: "RepoNotFound",
			message: "repo not found",
		});
	}
}

export function registerSyncHandlers(
	router: XRPCRouter,
	service: RepoService,
	firehose: FirehoseService,
) {
	router.addSubscription(ComAtprotoSyncSubscribeRepos, {
		async *handler({ params, signal }) {
			let cursor = params.cursor ?? firehose.lastSeq;
			if (cursor > firehose.lastSeq) {
				throw new XRPCSubscriptionError({
					error: "FutureCursor",
					message: "cursor is in the future",
				});
			}
			if (params.cursor !== undefined && firehose.isExpired(cursor)) {
				const syncCarBytes = await service.getSyncCarBytes();
				const sync = firehose.createSync(service.commitRev, syncCarBytes);
				cursor = sync.seq;
				yield sync;
			}
			yield* firehose.listen(cursor, signal);
		},
	});

	router.addQuery(ComAtprotoSyncGetRepo, {
		handler: ({ params }) => {
			console.log("[handler] getRepo:", params.did);
			requireSameDid(params.did, service);
			return service.getRepoCar();
		},
	});

	router.addQuery(ComAtprotoSyncListRepos, {
		handler: () => {
			console.log("[handler] listRepos");
			return Response.json({
				repos: [
					{
						did: service.did,
						head: service.commitCid,
						rev: service.commitRev,
						active: true,
					},
				],
			});
		},
	});

	router.addQuery(ComAtprotoSyncGetLatestCommit, {
		handler: ({ params }) => {
			requireSameDid(params.did, service);
			return Response.json({ cid: service.commitCid, rev: service.commitRev });
		},
	});

	router.addQuery(ComAtprotoSyncGetRepoStatus, {
		handler: ({ params }) => {
			requireSameDid(params.did, service);
			return Response.json({
				did: service.did,
				active: true,
				rev: service.commitRev,
			});
		},
	});

	router.addQuery(ComAtprotoSyncGetBlob, {
		handler: async ({ params }) => {
			requireSameDid(params.did, service);
			const bytes = await service.getBlobBytes(params.cid);
			if (!bytes) {
				throw new XRPCError({
					status: 404,
					error: "BlobNotFound",
					message: "blob not found",
				});
			}
			const uint8 = new Uint8Array(bytes);
			const detected = await fileTypeFromBuffer(uint8);
			const mimeType = detected?.mime ?? "application/octet-stream";
			return new Response(uint8, {
				headers: { "content-type": mimeType },
			});
		},
	});

	router.addQuery(ComAtprotoSyncListBlobs, {
		handler: async ({ params }) => {
			requireSameDid(params.did, service);
			const result = await service.listBlobCids(
				params.limit ?? 500,
				params.cursor,
			);
			return Response.json(result);
		},
	});
}
