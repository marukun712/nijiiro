import { Secp256k1PrivateKeyExportable } from "@atcute/crypto";
import { isDid } from "@atcute/lexicons/syntax";
import { XRPCRouter } from "@atcute/xrpc-server";
import { createBunWebSocket } from "@atcute/xrpc-server-bun";
import { build } from "../build.ts";
import { REPO_DIR } from "../paths.ts";
import { handlePreflight, withCors, withExternalUrl } from "../utils/http.ts";
import { createDidDoc } from "./did.ts";
import {
	PDS_URL,
	PORT,
	REPO_DID,
	REPO_HANDLE,
	REPO_SIGNING_KEY_HEX,
} from "./env.ts";
import { handleAuthorize } from "./routes/oauth/authorize.ts";
import { handlePar } from "./routes/oauth/par.ts";
import { handleToken } from "./routes/oauth/token.ts";
import { handleWellKnown } from "./routes/well-known.ts";
import { registerRepoHandlers } from "./routes/xrpc/repo.ts";
import { registerServerHandlers } from "./routes/xrpc/server.ts";
import { registerSyncHandlers } from "./routes/xrpc/sync.ts";
import { authenticate, requirePermission } from "./services/auth/auth.ts";
import { requestCrawl } from "./services/network/crawl.ts";
import { createProxyMiddleware } from "./services/network/proxy.ts";
import { FirehoseService } from "./services/repo/firehose.ts";
import { RepoService } from "./services/repo/repo.ts";
import { emitBuildSync, loadRepo } from "./services/repo/startup.ts";

const keypair = await Secp256k1PrivateKeyExportable.importRaw(
	Buffer.from(REPO_SIGNING_KEY_HEX, "hex"),
);

if (!isDid(REPO_DID)) {
	throw new Error(`configured DID is invalid: ${REPO_DID}`);
}

const didDoc = createDidDoc(
	REPO_DID,
	REPO_HANDLE,
	await keypair.exportPublicKey("multikey"),
	PDS_URL,
);

if (!(await Bun.file(`${REPO_DIR}/refs/root`).exists())) {
	await build(true);
}

const service = new RepoService(await loadRepo(REPO_DIR));
const firehose = new FirehoseService(REPO_DID);
service.onCommit = (data) => firehose.emit(data);

const ws = createBunWebSocket();
const router = new XRPCRouter({
	websocket: ws.adapter,
	middlewares: [createProxyMiddleware(REPO_DID, keypair, requirePermission)],
	handleHealthCheck: () => Response.json({ version: "nijiiro" }),
	onError: ({ error, request }) => {
		console.error("[handler] error:", new URL(request.url).pathname, error);
	},
});
registerRepoHandlers(router, service, REPO_HANDLE, didDoc, requirePermission);
registerServerHandlers(router, REPO_DID, REPO_HANDLE, requirePermission);
registerSyncHandlers(router, service, firehose);
const app = ws.wrap(router);

// 起動直後に1回、以後は15分おきにクロールリクエストをする
await requestCrawl(PDS_URL);
setInterval(() => requestCrawl(PDS_URL), 15 * 60 * 1000);

console.log("[main] starting server on port:", PORT);

const server = Bun.serve({
	port: PORT,
	websocket: app.websocket,
	fetch: async (req, server) => {
		if (req.method === "OPTIONS") return handlePreflight(req);
		if (new URL(req.url).pathname === "/xrpc/com.atproto.sync.subscribeRepos") {
			return app.fetch(req, server);
		}
		return withCors(await route(req));
	},
	error: (err) => {
		console.error(err);
		return withCors(new Response("Internal Server Error", { status: 500 }));
	},
});

async function route(req: Request): Promise<Response> {
	const url = new URL(req.url);
	const wellKnown = handleWellKnown(url.pathname, REPO_DID, PDS_URL, didDoc);
	if (wellKnown) return wellKnown;

	if (url.pathname === "/oauth/authorize") {
		return handleAuthorize(withExternalUrl(req, PDS_URL));
	}
	if (url.pathname === "/oauth/par")
		return handlePar(withExternalUrl(req, PDS_URL));
	if (url.pathname === "/oauth/token") {
		return handleToken(withExternalUrl(req, PDS_URL));
	}

	const externalReq = withExternalUrl(req, PDS_URL);
	const authError = await authenticate(externalReq);
	if (authError) return authError;

	return router.fetch(externalReq);
}

process.on("SIGTERM", async () => {
	console.log("[main] SIGTERM received, stopping server");
	await server.stop();
	process.exit(0);
});

await emitBuildSync(service, firehose);
