function getEnv(name: string, fallback?: string): string {
	const value = process.env[name] || fallback;
	if (value === undefined) throw new Error(`missing required env var: ${name}`);
	return value;
}

export const REPO_DID = getEnv("REPO_DID");
export const REPO_HANDLE = getEnv("REPO_HANDLE");
export const REPO_SIGNING_KEY_HEX = getEnv("REPO_SIGNING_KEY");
export const ADMIN_PASSWORD = getEnv("ADMIN_PASSWORD");
export const PDS_URL = getEnv("PDS_URL", "http://localhost:8080");
export const PORT = Number(getEnv("PORT", "8080"));
