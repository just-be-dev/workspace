export type ModelSpec = {
	id: string;
	name: string;
	contextWindow: number;
	maxTokens: number;
	cost: {
		input: number;
		output: number;
		cacheRead: number;
		cacheWrite: number;
		/** Long-prompt pricing: applies when total request input exceeds `inputTokensAbove`. */
		tiers?: { inputTokensAbove: number; input: number; output: number; cacheRead: number; cacheWrite: number }[];
	};
	/** pi level -> Anthropic effort; null hides a level. Mirrors pi's anthropic catalog. */
	thinkingLevelMap?: Record<string, string | null>;
	compat?: Record<string, unknown>;
};

/**
 * Catalog mirrors pi's own models-store.json for the anthropic provider (the
 * source of truth; pi/tests/pi-sub-anthropic-models.test.ts diffs against it),
 * so `/model pi-sub-anthropic/<id>` offers the same set you already have.
 * `maxTokens` stays at the true model ceiling; the OAuth 64k clamp is applied
 * per-request in stream.ts, so API-key users keep the full ceiling.
 */
export const MODELS: ModelSpec[] = [
	{
		id: "claude-fable-5-2",
		name: "Claude Fable 5.2 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 8, "output": 40, "cacheRead": 0.2, "cacheWrite": 10},
		thinkingLevelMap: {"xhigh": "xhigh", "max": "max", "off": null},
		compat: {"forceAdaptiveThinking": true, "supportsMidConvoEffort": true, "supportsMidConvoSystemMessages": true, "supportsMidConvoToolChanges": true, "supportsStrictTools": true, "allowedFallbackModels": [{"provider": "anthropic", "model": "claude-opus-5", "cost": {"input": 5, "output": 25, "cacheRead": 0.5, "cacheWrite": 6.25}}]},
	},
	{
		id: "claude-fable-5-1",
		name: "Claude Fable 5.1 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 10, "output": 50, "cacheRead": 0.25, "cacheWrite": 12.5},
		thinkingLevelMap: {"xhigh": "xhigh", "max": "max", "off": null},
		compat: {"forceAdaptiveThinking": true, "supportsMidConvoEffort": true, "supportsMidConvoSystemMessages": true, "supportsMidConvoToolChanges": true, "supportsStrictTools": true},
	},
	// Mythos = the same model as Fable at the same price, for organizations
	// verified through Anthropic's programs (upstream 0.1.13). Not in pi's
	// catalog (allowlisted in the models test); unverified accounts get an error.
	{
		id: "claude-mythos-5-2",
		name: "Claude Mythos 5.2 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 8, "output": 40, "cacheRead": 0.2, "cacheWrite": 10},
		thinkingLevelMap: {"xhigh": "xhigh", "max": "max", "off": null},
		compat: {"forceAdaptiveThinking": true, "supportsMidConvoEffort": true, "supportsMidConvoSystemMessages": true, "supportsMidConvoToolChanges": true, "supportsStrictTools": true, "allowedFallbackModels": [{"provider": "anthropic", "model": "claude-opus-5", "cost": {"input": 5, "output": 25, "cacheRead": 0.5, "cacheWrite": 6.25}}]},
	},
	{
		id: "claude-mythos-5-1",
		name: "Claude Mythos 5.1 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 10, "output": 50, "cacheRead": 0.25, "cacheWrite": 12.5},
		thinkingLevelMap: {"xhigh": "xhigh", "max": "max", "off": null},
		compat: {"forceAdaptiveThinking": true, "supportsMidConvoEffort": true, "supportsMidConvoSystemMessages": true, "supportsMidConvoToolChanges": true, "supportsStrictTools": true},
	},
	{
		id: "claude-fable-5",
		name: "Claude Fable 5 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 10, "output": 50, "cacheRead": 1, "cacheWrite": 12.5},
		thinkingLevelMap: {"xhigh": "xhigh", "max": "max", "off": null},
		compat: {"forceAdaptiveThinking": true, "supportsMidConvoSystemMessages": true, "supportsMidConvoToolChanges": true, "supportsStrictTools": true, "allowedFallbackModels": [{"provider": "anthropic", "model": "claude-opus-4-8", "cost": {"input": 5, "output": 25, "cacheRead": 0.5, "cacheWrite": 6.25}}, {"provider": "anthropic", "model": "claude-opus-5", "cost": {"input": 5, "output": 25, "cacheRead": 0.5, "cacheWrite": 6.25}}]},
	},
	{
		id: "claude-opus-5-6",
		name: "Claude Opus 5.6 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 4, "output": 20, "cacheRead": 0.2, "cacheWrite": 5},
		thinkingLevelMap: {"minimal": null, "low": "low", "medium": "medium", "high": "high", "xhigh": "xhigh", "max": "max", "off": null},
		compat: {"forceAdaptiveThinking": true, "supportsTemperature": false, "supportsMidConvoEffort": true, "supportsMidConvoSystemMessages": true, "supportsMidConvoToolChanges": true, "supportsStrictTools": true},
	},
	{
		id: "claude-opus-5-5",
		name: "Claude Opus 5.5 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 4, "output": 20, "cacheRead": 0.2, "cacheWrite": 5},
		thinkingLevelMap: {"minimal": null, "low": "low", "medium": "medium", "high": "high", "xhigh": "xhigh", "max": "max", "off": null},
		compat: {"forceAdaptiveThinking": true, "supportsTemperature": false, "supportsMidConvoEffort": true, "supportsMidConvoSystemMessages": true, "supportsMidConvoToolChanges": true, "supportsStrictTools": true},
	},
	{
		id: "claude-opus-5",
		name: "Claude Opus 5 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 5, "output": 25, "cacheRead": 0.5, "cacheWrite": 6.25},
		thinkingLevelMap: {"xhigh": "xhigh", "max": "max"},
		compat: {"forceAdaptiveThinking": true, "supportsTemperature": false, "supportsMidConvoEffort": true, "supportsMidConvoSystemMessages": true, "supportsMidConvoToolChanges": true, "supportsStrictTools": true},
	},
	{
		id: "claude-opus-4-8",
		name: "Claude Opus 4.8 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 5, "output": 25, "cacheRead": 0.5, "cacheWrite": 6.25},
		thinkingLevelMap: {"xhigh": "xhigh", "max": "max"},
		compat: {"forceAdaptiveThinking": true, "supportsTemperature": false, "supportsMidConvoSystemMessages": true, "supportsMidConvoToolChanges": true, "supportsStrictTools": true},
	},
	{
		id: "claude-opus-4-7",
		name: "Claude Opus 4.7 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 5, "output": 25, "cacheRead": 0.5, "cacheWrite": 6.25},
		thinkingLevelMap: {"xhigh": "xhigh", "max": "max"},
		compat: {"forceAdaptiveThinking": true, "supportsTemperature": false, "supportsStrictTools": true},
	},
	{
		id: "claude-opus-4-6",
		name: "Claude Opus 4.6 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 5, "output": 25, "cacheRead": 0.5, "cacheWrite": 6.25},
		thinkingLevelMap: {"max": "max"},
		compat: {"forceAdaptiveThinking": true, "supportsStrictTools": true},
	},
	{
		id: "claude-opus-4-5",
		name: "Claude Opus 4.5 (pi-sub)",
		contextWindow: 200000,
		maxTokens: 64000,
		cost: {"input": 5, "output": 25, "cacheRead": 0.5, "cacheWrite": 6.25},
		compat: {"supportsStrictTools": true},
	},
	{
		id: "claude-sonnet-5-6",
		name: "Claude Sonnet 5.6 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 2, "output": 10, "cacheRead": 0.1, "cacheWrite": 2.5},
		thinkingLevelMap: {"minimal": null, "low": "low", "medium": "medium", "high": "high", "xhigh": "xhigh", "max": "max", "off": null},
		compat: {"forceAdaptiveThinking": true, "supportsTemperature": false, "supportsMidConvoEffort": true, "supportsMidConvoSystemMessages": true, "supportsMidConvoToolChanges": true, "supportsStrictTools": true},
	},
	{
		id: "claude-sonnet-5-5",
		name: "Claude Sonnet 5.5 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 2, "output": 10, "cacheRead": 0.1, "cacheWrite": 2.5},
		thinkingLevelMap: {"minimal": null, "low": "low", "medium": "medium", "high": "high", "xhigh": "xhigh", "max": "max", "off": null},
		compat: {"forceAdaptiveThinking": true, "supportsTemperature": false, "supportsMidConvoEffort": true, "supportsMidConvoSystemMessages": true, "supportsMidConvoToolChanges": true, "supportsStrictTools": true},
	},
	{
		id: "claude-sonnet-5",
		name: "Claude Sonnet 5 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 2, "output": 10, "cacheRead": 0.2, "cacheWrite": 2.5},
		thinkingLevelMap: {"xhigh": "xhigh", "max": "max"},
		compat: {"forceAdaptiveThinking": true, "supportsTemperature": false, "supportsStrictTools": true},
	},
	{
		id: "claude-sonnet-4-6",
		name: "Claude Sonnet 4.6 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 3, "output": 15, "cacheRead": 0.3, "cacheWrite": 3.75},
		thinkingLevelMap: {"max": "max"},
		compat: {"forceAdaptiveThinking": true, "supportsStrictTools": true},
	},
	{
		id: "claude-haiku-5-5",
		name: "Claude Haiku 5.5 (pi-sub)",
		contextWindow: 1000000,
		maxTokens: 128000,
		cost: {"input": 0.1, "output": 0.5, "cacheRead": 0.01, "cacheWrite": 0.125, "tiers": [{"inputTokensAbove": 100000, "input": 0.5, "output": 2.5, "cacheRead": 0.05, "cacheWrite": 0.625}]},
		thinkingLevelMap: {"minimal": null, "low": "low", "medium": "medium", "high": "high", "xhigh": "xhigh", "max": "max"},
		compat: {"forceAdaptiveThinking": true, "supportsTemperature": false, "supportsMidConvoEffort": true, "supportsMidConvoSystemMessages": true, "supportsMidConvoToolChanges": true, "supportsStrictTools": true},
	},
	{
		id: "claude-haiku-4-5",
		name: "Claude Haiku 4.5 (pi-sub)",
		contextWindow: 200000,
		maxTokens: 64000,
		cost: {"input": 1, "output": 5, "cacheRead": 0.1, "cacheWrite": 1.25},
		compat: {"supportsStrictTools": true},
	},
];
