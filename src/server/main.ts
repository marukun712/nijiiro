import { Secp256k1PrivateKeyExportable } from "@atcute/crypto";
import { XRPCRouter } from "@atcute/xrpc-server";
import type { Server } from "bun";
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
import {
	handleSubscribeRepos,
	registerSyncHandlers,
} from "./routes/xrpc/sync.ts";
import { checkAuth, verifyToken } from "./services/auth/auth.ts";
import { requestCrawl } from "./services/network/crawl.ts";
import { createProxyMiddleware } from "./services/network/proxy.ts";
import {
	FirehoseService,
	type SubscriberData,
} from "./services/repo/firehose.ts";
import { RepoService } from "./services/repo/repo.ts";
import { emitBuildSync, loadRepo } from "./services/repo/startup.ts";

const keypair = await Secp256k1PrivateKeyExportable.importRaw(
	Buffer.from(REPO_SIGNING_KEY_HEX, "hex"),
);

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
const firehose = new FirehoseService();
service.onCommit = (data) => firehose.emit(data);

const router = new XRPCRouter();
registerRepoHandlers(router, service, REPO_HANDLE, didDoc, verifyToken);
registerServerHandlers(router, REPO_DID, REPO_HANDLE, verifyToken);
registerSyncHandlers(router, service);

const handler = createProxyMiddleware(
	router.fetch.bind(router),
	REPO_DID,
	keypair,
	verifyToken,
);

// 起動直後に1回、以後は15分おきにクロールリクエストをする
await requestCrawl(PDS_URL);
setInterval(() => requestCrawl(PDS_URL), 15 * 60 * 1000);

console.log("[main] starting server on port:", PORT);

const server = Bun.serve<SubscriberData>({
	port: PORT,
	websocket: {
		open: (ws) => handleSubscribeRepos(ws, firehose, service),
		close: (ws) => firehose.removeSubscriber(ws),
	},
	fetch: async (req, server) => {
		if (req.method === "OPTIONS") return handlePreflight(req);
		const res = await route(req, server);
		return res && withCors(res);
	},
	error: (err) => {
		console.error(err);
		return withCors(new Response("Internal Server Error", { status: 500 }));
	},
});

async function route(
	req: Request,
	server: Server<SubscriberData>,
): Promise<Response | undefined> {
	const url = new URL(req.url);
	if (
		url.pathname === "/xrpc/com.atproto.sync.subscribeRepos" &&
		req.headers.get("upgrade") === "websocket"
	) {
		const cursorParam = url.searchParams.get("cursor");
		const cursor = cursorParam !== null ? Number(cursorParam) : undefined;
		if (server.upgrade(req, { data: { cursor } })) return;
		return new Response("Upgrade failed", { status: 400 });
	}
	if (url.pathname === "/xrpc/_health") {
		return Response.json({ version: "nijiiro" });
	}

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
	const authError = await checkAuth(externalReq);
	if (authError) return authError;

	return handler(externalReq);
}

process.on("SIGTERM", async () => {
	console.log("[main] SIGTERM received, stopping server");
	await server.stop();
	process.exit(0);
});

await emitBuildSync(service, firehose);
