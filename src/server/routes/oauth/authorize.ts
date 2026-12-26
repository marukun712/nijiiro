import { ADMIN_PASSWORD } from "../../env.ts";
import {
	authCodes,
	type ParRequest,
	parRequests,
} from "../../services/auth/store.ts";

const codeLifetime = 60 * 1000;

function findParRequest(requestUri: string): ParRequest | null {
	const request = parRequests.get(requestUri);
	if (!request) return null;
	if (request.expiresAt < Date.now()) {
		parRequests.delete(requestUri);
		return null;
	}
	return request;
}

const template = await Bun.file(`${import.meta.dir}/authorize.html`).text();

function renderPage(
	requestUri: string,
	params: ParRequest["params"],
	message: string,
): Response {
	const html = template
		.replace("{{client_id}}", () => Bun.escapeHTML(params.client_id))
		.replace("{{scope}}", () => Bun.escapeHTML(params.scope))
		.replace("{{request_uri}}", () => Bun.escapeHTML(requestUri))
		.replace("{{message}}", () =>
			message ? `<p><mark>${Bun.escapeHTML(message)}</mark></p>` : "",
		);
	return new Response(html, {
		headers: { "content-type": "text/html; charset=utf-8" },
	});
}

// response_modeに応じてリダイレクト方法を分ける
function redirectBack(
	params: ParRequest["params"],
	query: URLSearchParams,
): Response {
	const redirect = new URL(params.redirect_uri);
	if (params.response_mode === "fragment") {
		redirect.hash = query.toString();
	} else {
		for (const [key, value] of query) redirect.searchParams.set(key, value);
	}
	return Response.redirect(redirect.href, 302);
}

export async function handleAuthorize(req: Request): Promise<Response> {
	const url = new URL(req.url);

	// 認可画面を返す場合
	if (req.method === "GET") {
		const requestUri = url.searchParams.get("request_uri") ?? "";
		const request = findParRequest(requestUri);
		if (
			!request ||
			request.params.client_id !== url.searchParams.get("client_id")
		) {
			return new Response("invalid request", { status: 400 });
		}
		return renderPage(requestUri, request.params, "");
	}

	if (req.method !== "POST") {
		return new Response("method not allowed", { status: 405 });
	}

	// 認可画面の戻り
	const form = await req.formData();
	const requestUri = form.get("request_uri");
	if (typeof requestUri !== "string") {
		return new Response("invalid request", { status: 400 });
	}
	const request = findParRequest(requestUri);
	if (!request) return new Response("invalid request", { status: 400 });

	const params = request.params;
	const query = new URLSearchParams({ state: params.state, iss: url.origin });

	// 認可されなければ戻す
	if (form.get("action") === "deny") {
		parRequests.delete(requestUri);
		query.set("error", "access_denied");
		return redirectBack(params, query);
	}

	if (form.get("password") !== ADMIN_PASSWORD) {
		return renderPage(requestUri, params, "パスワードが違います");
	}

	parRequests.delete(requestUri);
	const code = crypto.randomUUID();
	authCodes.set(code, {
		params,
		jkt: request.jkt,
		expiresAt: Date.now() + codeLifetime,
	});
	query.set("code", code);
	return redirectBack(params, query);
}
