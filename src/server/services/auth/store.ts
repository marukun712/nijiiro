import { z } from "zod";

export const parSchema = z.object({
	client_id: z.string().min(1),
	response_type: z.literal("code"),
	response_mode: z.enum(["query", "fragment"]).default("query"),
	redirect_uri: z.string().min(1),
	code_challenge: z.string().min(1),
	code_challenge_method: z.literal("S256"),
	scope: z.string().refine((scope) => scope.split(" ").includes("atproto"), {
		message: "scope must include atproto",
	}),
	state: z.string().min(1),
	login_hint: z.string().optional(),
});

export type ParRequest = {
	params: z.infer<typeof parSchema>;
	jkt: string;
	expiresAt: number;
};

export type AuthCode = {
	params: ParRequest["params"];
	jkt: string;
	expiresAt: number;
};

export type Session = {
	clientId: string;
	jkt: string;
	scope: string;
	expiresAt: number;
};

export const parRequests = new Map<string, ParRequest>();
export const authCodes = new Map<string, AuthCode>();
export const accessTokens = new Map<string, Session>();
export const refreshTokens = new Map<string, Session>();
export const usedChallenges = new Map<string, number>();
