import {
	ComAtprotoRepoApplyWrites,
	ComAtprotoRepoCreateRecord,
	ComAtprotoRepoDeleteRecord,
	ComAtprotoRepoDescribeRepo,
	ComAtprotoRepoGetRecord,
	ComAtprotoRepoListRecords,
	ComAtprotoRepoPutRecord,
	ComAtprotoRepoUploadBlob,
} from "@atcute/atproto";
import { isResourceUri } from "@atcute/lexicons";
import { isDid, isHandle, isNsid } from "@atcute/lexicons/syntax";
import { now as tidNow } from "@atcute/tid";
import {
	InternalServerError,
	json,
	XRPCError,
	type XRPCRouter,
} from "@atcute/xrpc-server";
import type { VerifyToken } from "../../services/auth/auth.ts";
import type { RepoService, WriteOp } from "../../services/repo/repo.ts";

type WriteEntry =
	| ComAtprotoRepoApplyWrites.Create
	| ComAtprotoRepoApplyWrites.Update
	| ComAtprotoRepoApplyWrites.Delete;

function toWriteOp(w: WriteEntry): WriteOp {
	if (!("value" in w)) {
		return { action: "delete", collection: w.collection, rkey: w.rkey };
	}
	if (w.$type === "com.atproto.repo.applyWrites#update") {
		return {
			action: "update",
			collection: w.collection,
			rkey: w.rkey,
			value: w.value,
		};
	}
	return {
		action: "create",
		collection: w.collection,
		rkey: w.rkey ?? tidNow(),
		value: w.value,
	};
}

function toUri(uriStr: string) {
	if (!isResourceUri(uriStr)) {
		throw new InternalServerError({
			message: `constructed an invalid resource uri: ${uriStr}`,
		});
	}
	return uriStr;
}

export function registerRepoHandlers(
	router: XRPCRouter,
	service: RepoService,
	handle: string,
	didDoc: Record<string, unknown>,
	requirePermission: VerifyToken,
) {
	router.addProcedure(ComAtprotoRepoApplyWrites, {
		handler: async ({ input, request }) => {
			console.log("[handler] applyWrites:", input.writes.length, "ops");
			const ops = input.writes.map(toWriteOp);
			await requirePermission(request, (p) => {
				for (const op of ops) {
					p.assertRepo({ collection: op.collection, action: op.action });
				}
			});
			const { commit, items } = await service.applyWrites(ops);

			const results = items.map((item) => {
				if (item.type === "delete") {
					return {
						$type: "com.atproto.repo.applyWrites#deleteResult" as const,
					};
				}
				return {
					$type: `com.atproto.repo.applyWrites#${item.type}Result` as const,
					uri: toUri(item.uri),
					cid: item.cid,
				};
			});

			return json({ commit, results });
		},
	});

	router.addProcedure(ComAtprotoRepoCreateRecord, {
		handler: async ({ input, request }) => {
			console.log("[handler] createRecord:", input.collection);
			await requirePermission(request, (p) =>
				p.assertRepo({ collection: input.collection, action: "create" }),
			);
			const rkey = input.rkey ?? tidNow();
			const result = await service.createRecord(
				input.collection,
				rkey,
				input.record,
			);
			return json({ ...result, uri: toUri(result.uri) });
		},
	});

	router.addProcedure(ComAtprotoRepoPutRecord, {
		handler: async ({ input, request }) => {
			console.log("[handler] putRecord:", `${input.collection}/${input.rkey}`);
			await requirePermission(request, (p) => {
				p.assertRepo({ collection: input.collection, action: "create" });
				p.assertRepo({ collection: input.collection, action: "update" });
			});
			const result = await service.putRecord(
				input.collection,
				input.rkey,
				input.record,
			);
			return json({ ...result, uri: toUri(result.uri) });
		},
	});

	router.addProcedure(ComAtprotoRepoDeleteRecord, {
		handler: async ({ input, request }) => {
			console.log(
				"[handler] deleteRecord:",
				`${input.collection}/${input.rkey}`,
			);
			await requirePermission(request, (p) =>
				p.assertRepo({ collection: input.collection, action: "delete" }),
			);
			const result = await service.deleteRecord(input.collection, input.rkey);
			return json(result);
		},
	});

	router.addQuery(ComAtprotoRepoGetRecord, {
		handler: async ({ params }) => {
			console.log(
				"[handler] getRecord:",
				`${params.collection}/${params.rkey}`,
			);
			const record = await service.getRecord(params.collection, params.rkey);
			if (!record) {
				throw new XRPCError({
					status: 400,
					error: "RecordNotFound",
					message: "record not found",
				});
			}
			return json({ ...record, uri: toUri(record.uri), value: record.value });
		},
	});

	router.addQuery(ComAtprotoRepoListRecords, {
		handler: async ({ params }) => {
			console.log(
				"[handler] listRecords:",
				params.collection,
				"limit:",
				params.limit ?? 50,
			);
			const records = await service.listRecords(
				params.collection,
				params.limit ?? 50,
			);
			return json({
				records: records.map((r) => ({ ...r, uri: toUri(r.uri) })),
			});
		},
	});

	router.addQuery(ComAtprotoRepoDescribeRepo, {
		handler: async () => {
			if (!isHandle(handle)) {
				throw new InternalServerError({
					message: `configured handle is invalid: ${handle}`,
				});
			}
			if (!isDid(service.did)) {
				throw new InternalServerError({
					message: `repo did is invalid: ${service.did}`,
				});
			}

			const rawCollections = await service.getCollections();
			const collections = rawCollections.filter(isNsid);

			return json({
				handle,
				did: service.did,
				didDoc,
				collections,
				handleIsCorrect: true,
			});
		},
	});

	router.addProcedure(ComAtprotoRepoUploadBlob, {
		handler: async ({ request }) => {
			const mimeType =
				request.headers.get("content-type") ?? "application/octet-stream";
			await requirePermission(request, (p) => p.assertBlob({ mime: mimeType }));
			const bytes = await request.bytes();
			console.log("[handler] uploadBlob:", mimeType, `(${bytes.length} bytes)`);
			const { ref, size } = await service.putBlob(bytes);
			return json({
				blob: {
					$type: "blob",
					ref: { $link: ref },
					mimeType,
					size,
				},
			});
		},
	});
}
