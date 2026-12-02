import { describe, expect, mock, test } from "bun:test";
import { createCacheMonitor } from "../agent/extensions/pi-sub-anthropic/cache-health";

// pi ships as a compiled binary, so its packages aren't importable here. stream.ts
// needs only these two runtime values from pi-ai.
mock.module("@earendil-works/pi-ai", () => ({
	calculateCost: () => {},
	createAssistantMessageEventStream: () => {
		const events: any[] = [];
		let finish!: () => void;
		const done = new Promise<void>((resolve) => (finish = resolve));
		return { events, done, push: (e: any) => events.push(e), end: () => finish() };
	},
}));
const { createPiSubAnthropicStream } = await import("../agent/extensions/pi-sub-anthropic/stream");

const model = {
	id: "claude-opus-5-5",
	api: "anthropic-messages",
	provider: "pi-sub-anthropic",
	baseUrl: "https://api.anthropic.com",
	reasoning: true,
	maxTokens: 128000,
	compat: { forceAdaptiveThinking: true },
} as any;

const tools = ["read", "bash", "edit"].map((name) => ({
	name,
	description: `${name} tool`,
	parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
}));

/** Send one request through the real provider stream and capture its JSON body. */
async function requestBody(messages: any[], apiKey: string, extra: Record<string, unknown> = {}): Promise<any> {
	let body: any;
	const fetch = async (_url: string, init: any) => {
		body = JSON.parse(Buffer.from(init.body).toString());
		const sse = [
			{ type: "message_start", message: { usage: {} } },
			{ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: {} },
			{ type: "message_stop" },
		]
			.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
			.join("");
		return new Response(sse, { headers: { "content-type": "text/event-stream" } });
	};
	const stream: any = createPiSubAnthropicStream()(
		model,
		{ systemPrompt: "You are a helpful harness. ".repeat(50), messages, tools } as any,
		{ apiKey, fetch, reasoning: "high", ...extra } as any,
	);
	await stream.done;
	const failed = stream.events.find((e: any) => e.type === "error");
	if (failed) throw new Error(failed.error.errorMessage ?? "stream error");
	return body;
}

/** Every cache_control in a request, in Anthropic's order: tools, system, messages. */
function cacheControls(body: any): any[] {
	const out: any[] = [];
	for (const t of body.tools ?? []) if (t.cache_control) out.push(t.cache_control);
	for (const s of body.system ?? []) if (s.cache_control) out.push(s.cache_control);
	for (const m of body.messages)
		if (Array.isArray(m.content)) for (const c of m.content) if (c.cache_control) out.push(c.cache_control);
	return out;
}

type Block = { key: string; breakpoint: boolean };

/**
 * Flatten a request into Anthropic's cache order (tools, system, messages) with
 * one entry per content block. Keys drop cache_control and the per-request cch
 * attestation, which don't take part in prefix matching.
 */
function blocks(body: any): Block[] {
	const out: Block[] = [];
	const add = (where: string, block: any) => {
		const { cache_control, ...rest } = block;
		const key = `${where}:${JSON.stringify(rest).replace(/cch=[0-9a-f]+/, "cch=_")}`;
		out.push({ key, breakpoint: !!cache_control });
	};
	for (const t of body.tools ?? []) add("tool", t);
	for (const s of body.system ?? []) add("system", s);
	body.messages.forEach((m: any, i: number) => {
		const content = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;
		for (const c of content) add(`${i}:${m.role}`, c);
	});
	return out;
}

/**
 * How many leading blocks of `before` a follow-up request `after` can read
 * from cache: the longest prefix that ends at a breakpoint in `before`, is
 * identical in `after`, and is covered by a breakpoint in `after` within
 * Anthropic's 20-block lookback.
 */
function reusedPrefix(before: Block[], after: Block[]): number {
	let same = 0;
	while (same < before.length && same < after.length && before[same].key === after[same].key) same++;
	for (let end = same; end > 0; end--) {
		if (!before[end - 1].breakpoint) continue;
		if (after.some((b, j) => b.breakpoint && j >= end - 1 && j - (end - 1) <= 20)) return end;
	}
	return 0;
}

// An agent loop: tool calls with thinking, plus the transient string-content
// user message pi-lens / context-mode append to every request (the shape that
// broke caching in Nov 2026).
const history: any[] = [{ role: "user", content: [{ type: "text", text: "Fix the bug in app.ts" }] }];
const transient = (n: number) => ({ role: "user", content: `[lens] turn ${n}: 0 findings` });
const turn = (n: number) => [
	{
		role: "assistant",
		api: "anthropic-messages",
		content: [
			{ type: "thinking", thinking: `plan ${n}`, thinkingSignature: `sig${n}` },
			{ type: "text", text: `Reading file ${n}` },
			{ type: "toolCall", id: `call_${n}`, name: "read", arguments: { path: `f${n}.ts` } },
		],
	},
	{
		role: "toolResult",
		toolCallId: `call_${n}`,
		toolName: "read",
		content: [{ type: "text", text: `contents of f${n}.ts `.repeat(200) }],
		isError: false,
	},
];

for (const [label, apiKey] of [
	["OAuth", "sk-ant-oat01-test"],
	["API key", "sk-ant-api03-test"],
] as const) {
	describe(`prompt caching (${label})`, () => {
		test("every request stays within 4 breakpoints and caches its tail", async () => {
			let messages = [...history];
			for (let n = 1; n <= 4; n++) {
				const b = blocks(await requestBody([...messages, transient(n)], apiKey));
				expect(b.filter((x) => x.breakpoint).length).toBeLessThanOrEqual(4);
				expect(b.at(-1)!.breakpoint).toBe(true);
				messages = [...messages, ...turn(n)];
			}
		});

		// The previous request's tail (last tool result + transient message) is
		// written again as part of the new prefix; everything through its last
		// assistant turn must be read. Before the fix only tools + system were.
		test("each request reads the previous one from cache through its last assistant turn", async () => {
			let messages = [...history];
			let previous: Block[] | undefined;
			let checked = 0;
			for (let n = 1; n <= 4; n++) {
				const current = blocks(await requestBody([...messages, transient(n)], apiKey));
				const anchor = previous?.findLastIndex((b) => b.key.includes(":assistant:")) ?? -1;
				if (previous && anchor >= 0) {
					expect(reusedPrefix(previous, current)).toBe(anchor + 1);
					checked++;
				}
				previous = current;
				messages = [...messages, ...turn(n)];
			}
			expect(checked).toBeGreaterThanOrEqual(2);
		});
	});
}

describe("cache retention (PI_CACHE_RETENTION / cacheRetention)", () => {
	const messages = [...history, ...turn(1), transient(2)];
	const withEnv = async (value: string | undefined, run: () => Promise<void>) => {
		const saved = process.env.PI_CACHE_RETENTION;
		if (value === undefined) delete process.env.PI_CACHE_RETENTION;
		else process.env.PI_CACHE_RETENTION = value;
		try {
			await run();
		} finally {
			if (saved === undefined) delete process.env.PI_CACHE_RETENTION;
			else process.env.PI_CACHE_RETENTION = saved;
		}
	};

	for (const [label, apiKey] of [
		["OAuth", "sk-ant-oat01-test"],
		["API key", "sk-ant-api03-test"],
	] as const) {
		test(`${label}: unset sends 5-minute breakpoints (no ttl)`, () =>
			withEnv(undefined, async () => {
				const cc = cacheControls(await requestBody(messages, apiKey));
				expect(cc.length).toBe(4);
				for (const c of cc) expect(c).toEqual({ type: "ephemeral" });
			}),
		);

		test(`${label}: PI_CACHE_RETENTION=long puts ttl 1h on every breakpoint`, () =>
			withEnv("long", async () => {
				const body = await requestBody(messages, apiKey);
				const cc = cacheControls(body);
				expect(cc.length).toBe(4);
				for (const c of cc) expect(c).toEqual({ type: "ephemeral", ttl: "1h" });
				// The tail breakpoint lands on the transient string message too.
				expect(body.messages.at(-1).content.at(-1).cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
			}),
		);

		test(`${label}: the cacheRetention option wins over the env var`, () =>
			withEnv("long", async () => {
				for (const c of cacheControls(await requestBody(messages, apiKey, { cacheRetention: "short" })))
					expect(c).toEqual({ type: "ephemeral" });
				const none = await requestBody(messages, apiKey, { cacheRetention: "none" });
				expect(JSON.stringify(none)).not.toContain("cache_control");
			}),
		);

		test(`${label}: cacheRetention long in the option, or in options.env, sends ttl 1h`, () =>
			withEnv(undefined, async () => {
				for (const extra of [{ cacheRetention: "long" }, { env: { PI_CACHE_RETENTION: "long" } }]) {
					const cc = cacheControls(await requestBody(messages, apiKey, extra));
					expect(cc.length).toBe(4);
					for (const c of cc) expect(c.ttl).toBe("1h");
				}
			}),
		);
	}
});

describe("cache monitor", () => {
	const t0 = Date.parse("2026-11-10T00:00:00Z");
	const at = (s: number) => t0 + s * 1000;
	const usage = (input: number, cacheRead: number, cacheWrite: number) => ({ input, cacheRead, cacheWrite });
	const sample = (s: number, u: ReturnType<typeof usage>, m = "claude-opus-5-5") => ({ model: m, usage: u, timestamp: at(s) });

	test("stays quiet on healthy traffic (real post-fix numbers)", () => {
		const mon = createCacheMonitor();
		const seq = [usage(4, 0, 41025), usage(2, 41025, 1800), usage(2, 42825, 950), usage(3, 43775, 12000)];
		for (const [i, u] of seq.entries()) expect(mon.observe(sample(i * 20, u))).toBeUndefined();
		expect(mon.unhealthy).toBe(false);
	});

	test("alerts on the first request that bills history as input (real pre-fix numbers)", () => {
		const mon = createCacheMonitor();
		const alert = mon.observe(sample(0, usage(11971, 0, 29312)));
		expect(alert?.kind).toBe("uncached");
		expect(mon.unhealthy).toBe(true);
		// No repeat while still broken, even with clean requests in between.
		expect(mon.observe(sample(10, usage(2, 41000, 500)))).toBeUndefined();
		expect(mon.observe(sample(20, usage(15020, 29312, 0)))).toBeUndefined();
	});

	test("alerts when the prefix churns: everything written, nothing read", () => {
		const mon = createCacheMonitor();
		expect(mon.observe(sample(0, usage(2, 0, 40000)))).toBeUndefined();
		expect(mon.observe(sample(10, usage(2, 1000, 41000)))).toBeUndefined();
		expect(mon.observe(sample(20, usage(2, 1000, 42000)))?.kind).toBe("misses");
	});

	test("ignores misses that are expected: cache expiry, compaction, model switch", () => {
		const mon = createCacheMonitor();
		mon.observe(sample(0, usage(2, 0, 40000)));
		expect(mon.observe(sample(600, usage(2, 0, 41000)))).toBeUndefined(); // > 5 min idle
		expect(mon.observe(sample(610, usage(2, 0, 9000)))).toBeUndefined(); // compacted
		expect(mon.observe(sample(620, usage(2, 0, 9500), "claude-sonnet-5-5"))).toBeUndefined();
		expect(mon.observe(sample(630, usage(2, 0, 9900), "claude-opus-5-5"))).toBeUndefined();
		expect(mon.unhealthy).toBe(false);
	});

	test("re-alerts after recovering", () => {
		const mon = createCacheMonitor({ recoverAfter: 3 });
		expect(mon.observe(sample(0, usage(20000, 0, 30000)))).toBeDefined();
		for (let i = 1; i <= 3; i++) mon.observe(sample(i * 10, usage(2, 50000 + i, 100)));
		expect(mon.unhealthy).toBe(false);
		expect(mon.observe(sample(50, usage(20000, 30000, 0)))?.kind).toBe("uncached");
	});
});

// pi >= 0.99 transcripts: the prompt and tools ride in `role: "system"` messages,
// and pi appends section updates mid-session (a changed AGENTS.md, context-mode's
// note after a restart, MCP server instructions). Folding those into the leading
// prompt rewrote the start of the request and threw away the whole cache.
describe("mid-conversation system messages", () => {
	const lead = {
		role: "system",
		content: "You are a helpful harness. ".repeat(50),
		sections: { project_context: "<project>v1</project>", context_mode: "<context_mode>a</context_mode>" },
		toolsAdded: tools,
		timestamp: 0,
	};
	const update = {
		role: "system",
		content: "",
		sections: { context_mode: "<context_mode>b</context_mode>" },
		timestamp: 1,
	};
	async function transcriptBody(messages: any[], apiKey: string): Promise<any> {
		let body: any;
		const fetch = async (_url: string, init: any) => {
			body = JSON.parse(Buffer.from(init.body).toString());
			const sse = [{ type: "message_start", message: { usage: {} } }, { type: "message_stop" }]
				.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
				.join("");
			return new Response(sse, { headers: { "content-type": "text/event-stream" } });
		};
		const stream: any = createPiSubAnthropicStream()(model, { messages } as any, { apiKey, fetch } as any);
		await stream.done;
		return body;
	}

	for (const [label, apiKey] of [
		["OAuth", "sk-ant-oat01-test"],
		["API key", "sk-ant-api03-test"],
	] as const) {
		test(`${label}: an update keeps the cached prefix and reaches the model in place`, async () => {
			const before = [lead, ...history, ...turn(1), ...turn(2)];
			const after = [...before, update, { role: "user", content: [{ type: "text", text: "continue" }] }];
			const b1 = blocks(await transcriptBody(before, apiKey));
			const body2 = await transcriptBody(after, apiKey);
			const b2 = blocks(body2);
			const anchor = b1.findLastIndex((b) => b.key.includes(":assistant:"));
			expect(reusedPrefix(b1, b2)).toBeGreaterThanOrEqual(anchor + 1);
			const text = JSON.stringify(body2.messages.at(-1));
			expect(text).toContain("<system-reminder>");
			expect(text).toContain('Updated system prompt section \\"context_mode\\"');
			expect(JSON.stringify(body2.system ?? "") + JSON.stringify(body2.messages[0])).not.toContain("<context_mode>b");
			expect(body2.tools.length).toBe(3);
		});

		test(`${label}: an update between tool results keeps them in one turn`, async () => {
			const t = turn(3);
			const body = await transcriptBody([lead, ...history, t[0], update, t[1]], apiKey);
			const last = body.messages.at(-1);
			expect(last.role).toBe("user");
			expect(last.content[0].type).toBe("tool_result");
			expect(JSON.stringify(last)).toContain("<system-reminder>");
		});
	}
});
