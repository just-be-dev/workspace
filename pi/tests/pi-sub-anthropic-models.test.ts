import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { MODELS } from "../agent/extensions/pi-sub-anthropic/models";

// pi's own anthropic catalog (refreshed by `pi update --models`) is the source
// of truth for ids, prices, limits and compat flags.
const storePath = join(process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent"), "models-store.json");

/** Models we keep on purpose although the catalog doesn't list them. Add with a reason. */
const ALLOWLIST: Record<string, string> = {
	"claude-mythos-5-2": "upstream 0.1.13: Fable 5.2 for verified organizations; pi's catalog doesn't list Mythos",
	"claude-mythos-5-1": "upstream 0.1.13: Fable 5.1 for verified organizations; pi's catalog doesn't list Mythos",
};

describe("pi-sub-anthropic model list vs pi's anthropic catalog", () => {
	if (!existsSync(storePath)) {
		test.skip(`models-store.json not found at ${storePath}; skipping catalog comparison`, () => {});
		return;
	}
	const raw = JSON.parse(readFileSync(storePath, "utf8")).anthropic?.models;
	const catalog: Record<string, any> = Array.isArray(raw) ? Object.fromEntries(raw.map((m: any) => [m.id, m])) : (raw ?? {});

	test("every model is in the catalog or explicitly allowlisted", () => {
		const unknown = MODELS.map((m) => m.id).filter((id) => !(id in catalog) && !(id in ALLOWLIST));
		expect(unknown).toEqual([]);
	});

	for (const m of MODELS) {
		const c = catalog[m.id];
		if (!c) continue;
		test(`${m.id} matches the catalog`, () => {
			expect(m.contextWindow).toBe(c.contextWindow);
			expect(m.maxTokens).toBe(c.maxTokens);
			expect(m.cost).toEqual(c.cost);
			expect(m.thinkingLevelMap ?? {}).toEqual(c.thinkingLevelMap ?? {});
			// Catalog compat is the reference; we set exactly its flags.
			expect(m.compat ?? {}).toEqual(c.compat ?? {});
		});
	}
});
