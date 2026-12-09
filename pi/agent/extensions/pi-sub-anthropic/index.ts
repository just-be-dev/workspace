/**
 * pi-sub-anthropic — Anthropic provider for pi, ported from omp (oh-my-pi).
 *
 * PORTED CODE. The Anthropic logic here is derived from omp
 * (@oh-my-pi/pi-coding-agent, @oh-my-pi/pi-ai) v17.4.2 — MIT, (c) Mario Zechner,
 * Can Bölük, Stencil Labs, Inc. See README "Attribution".
 *
 * WHAT IT ENABLES
 * The same Anthropic access omp has, inside pi: logging in with a Claude
 * Pro/Max account (`/login pi-sub-anthropic`) bills requests against that
 * SUBSCRIPTION PLAN QUOTA rather than per-token API credits. That works only
 * because the OAuth request reproduces omp's wire fingerprint byte-for-byte —
 * user-agent, beta profile, system-block layout, 64k output clamp, `_` tool
 * prefix, billing header + cch attestation. Change any of those and the
 * subscription credential stops being honoured.
 *
 * Registers a SEPARATE provider id (`pi-sub-anthropic`) so pi's built-in
 * `anthropic` provider is left completely untouched. Existing sessions,
 * models.json entries and `~/.pi/agent/auth.json` credentials keep working
 * exactly as before; this provider stores its own OAuth credential under its
 * own id and can be removed at any time by deleting this directory.
 *
 * USAGE
 *   /login pi-sub-anthropic          # one-time OAuth (Claude Pro/Max subscription)
 *   /model pi-sub-anthropic/claude-opus-5-5
 *
 *   # or with an API key instead (billed as API credits, not the plan):
 *   PI_SUB_ANTHROPIC_API_KEY=sk-ant-... pi
 *
 * WHY THIS EXISTS
 * omp ships raw .ts under node_modules and targets bun, so a pi extension
 * cannot import it (Node: "Stripping types is currently unsupported for files
 * under node_modules"). Its Anthropic logic is therefore ported here in pure
 * Node-compatible TypeScript, including a BigInt XXH64 that replaces bun's
 * native Bun.hash.xxHash64 (verified 836/836 against bun — see compare-bun.ts).
 *
 * DIVERGENCES FROM pi 0.83.0's BUILT-IN ANTHROPIC PROVIDER
 *   token URL      api.anthropic.com/v1/oauth/token   (pi: platform.claude.com)
 *   user-agent     claude-cli/2.1.322 (external, claude-desktop)  (pi: claude-cli/2.1.75)
 *   identity       "You are a Claude agent...Agent SDK"  (pi: "You are Claude Code...")
 *   max_tokens     clamped to 64k on OAuth              (pi: sends model.maxTokens)
 *   tool names     prefixed `_`                         (pi: renamed to Read/Write/Bash)
 *   extras         billing header + cch attestation, X-Stainless-*, bootstrap identity
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createCacheMonitor } from "./cache-health.ts";
import { MODELS } from "./models.ts";
import { loginAnthropic, refreshAnthropicToken, type PiSubOAuthCredentials } from "./oauth.ts";
import { createPiSubAnthropicStream } from "./stream.ts";

const PROVIDER_ID = "pi-sub-anthropic";
const BASE_URL = "https://api.anthropic.com";

export default function (pi: ExtensionAPI) {
	const debug = process.env.PI_SUB_ANTHROPIC_DEBUG === "1";
	const extraBetas = (process.env.PI_SUB_ANTHROPIC_EXTRA_BETAS ?? "")
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);

	pi.registerProvider(PROVIDER_ID, {
		name: "Anthropic Subscription (pi-sub)",
		baseUrl: BASE_URL,
		api: "anthropic-messages",
		// Falls back to an API key when no OAuth credential is stored.
		apiKey: "$PI_SUB_ANTHROPIC_API_KEY",
		streamSimple: createPiSubAnthropicStream({ extraBetas, debug }),

		oauth: {
			name: "Anthropic Subscription (Claude Pro/Max)",
			login: loginAnthropic,
			refreshToken: (credentials) =>
				refreshAnthropicToken(credentials as PiSubOAuthCredentials),
			getApiKey: (credentials) => credentials.access,
		},

		models: MODELS.map((m) => ({
			id: m.id,
			name: m.name,
			api: "anthropic-messages" as const,
			baseUrl: BASE_URL,
			reasoning: true,
			input: ["text", "image"] as ("text" | "image")[],
			cost: m.cost,
			contextWindow: m.contextWindow,
			maxTokens: m.maxTokens,
			thinkingLevelMap: m.thinkingLevelMap,
			compat: m.compat as any,
		})),
	});

	// Prompt-cache health (see cache-health.ts). One monitor per runtime, and pi
	// replaces the runtime per session, so state never leaks across sessions.
	// With PI_CACHE_RETENTION=long the entries live 1h (stream.ts), so a miss
	// after a 5-60 min gap is a real miss, not an expected expiry.
	const cache = createCacheMonitor({
		ttlMs: process.env.PI_CACHE_RETENTION === "long" ? 60 * 60_000 : 5 * 60_000,
	});
	const CACHE_STATUS = "pi-sub-cache";
	pi.on("message_end", (event, ctx) => {
		const message = event.message;
		if (message.role !== "assistant" || message.provider !== PROVIDER_ID) return;
		const wasUnhealthy = cache.unhealthy;
		const alert = cache.observe({
			model: message.model,
			usage: message.usage,
			timestamp: message.timestamp ?? Date.now(),
		});
		if (alert) {
			// Headless runs (subagents, print mode) have no UI, so every alert is
			// also logged where it can be found afterwards.
			try {
				appendFileSync(
					join(homedir(), ".pi", "agent", "cache-health.log"),
					`${JSON.stringify({
						time: new Date().toISOString(),
						kind: alert.kind,
						model: message.model,
						usage: alert.sample.usage,
						session: ctx.sessionManager?.getSessionFile?.(),
						cwd: process.cwd(),
					})}\n`,
				);
			} catch {}
			if (ctx.hasUI) ctx.ui.notify(`[pi-sub-anthropic] ${alert.message}`, "warning");
			else process.stderr.write(`[pi-sub-anthropic] ${alert.message}\n`);
		}
		if (ctx.hasUI && cache.unhealthy !== wasUnhealthy) {
			ctx.ui.setStatus(CACHE_STATUS, cache.unhealthy ? ctx.ui.theme.fg("error", "cache broken") : undefined);
		}
	});

	if (debug) {
		process.stderr.write(
			`[pi-sub-anthropic] registered provider "${PROVIDER_ID}" with ${MODELS.length} models\n`,
		);
	}
}
