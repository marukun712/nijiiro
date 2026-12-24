import {
	ComAtprotoServerDescribeServer,
	ComAtprotoServerGetSession,
} from "@atcute/atproto";
import { isDid, isHandle } from "@atcute/lexicons/syntax";
import type { XRPCRouter } from "@atcute/xrpc-server";
import { json } from "@atcute/xrpc-server";
import { withErrorLog } from "../../../utils/log.ts";

export function registerServerHandlers(
	router: XRPCRouter,
	did: string,
	handle: string,
	verifyToken: (req: Request) => Promise<void>,
) {
	if (!isDid(did)) {
		throw new Error(`configured DID is invalid: ${did}`);
	}
	if (!isHandle(handle)) {
		throw new Error(`configured handle is invalid: ${handle}`);
	}
	const validDid = did;
	const validHandle = handle;

	router.addQuery(ComAtprotoServerDescribeServer.mainSchema, {
		handler: () =>
			withErrorLog("describeServer", () =>
				Promise.resolve(
					json({
						did: validDid,
						availableUserDomains: [],
					}),
				),
			),
	});

	router.addQuery(ComAtprotoServerGetSession.mainSchema, {
		handler: ({ request }) =>
			withErrorLog("getSession", async () => {
				await verifyToken(request);

				return json({
					did: validDid,
					handle: validHandle,
					active: true,
				});
			}),
	});
}
