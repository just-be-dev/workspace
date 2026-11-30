import { describe, expect, mock, test } from "bun:test";
import { MISSING_RESULT_TEXT, repairToolPairing } from "../agent/extensions/pi-sub-anthropic/tool-pairing";

// pi ships as a compiled binary, so its packages aren't importable here (see
// pi-sub-anthropic-cache.test.ts).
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

const tools = [{ name: "bash", description: "bash", parameters: { type: "object", properties: {} } }];

async function requestBody(messages: any[], apiKey: string): Promise<any> {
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
		{ systemPrompt: "You are a harness.", messages, tools } as any,
		{ apiKey, fetch, reasoning: "high" } as any,
	);
	await stream.done;
	const failed = stream.events.find((e: any) => e.type === "error");
	if (failed) throw new Error(failed.error.errorMessage ?? "stream error");
	return body;
}

/** Anthropic's rule: every tool_use is answered by a tool_result in the very next message, and vice versa. */
function pairingErrors(body: any): string[] {
	const errors: string[] = [];
	const msgs = body.messages;
	msgs.forEach((m: any, i: number) => {
		const content = Array.isArray(m.content) ? m.content : [];
		const uses = content.filter((c: any) => c.type === "tool_use").map((c: any) => c.id);
		if (uses.length) {
			const next = msgs[i + 1];
			const results = new Set(
				(Array.isArray(next?.content) ? next.content : [])
					.filter((c: any) => c.type === "tool_result")
					.map((c: any) => c.tool_use_id),
			);
			for (const id of uses) if (!results.has(id)) errors.push(`orphan tool_use ${id} at ${i}`);
		}
		const prev = msgs[i - 1];
		const prevUses = new Set(
			(Array.isArray(prev?.content) ? prev.content : []).filter((c: any) => c.type === "tool_use").map((c: any) => c.id),
		);
		for (const c of content)
			if (c.type === "tool_result" && !prevUses.has(c.tool_use_id))
				errors.push(`orphan tool_result ${c.tool_use_id} at ${i}`);
	});
	return errors;
}

const user = (text: string) => ({ role: "user", content: [{ type: "text", text }], timestamp: 0 });
const assistant = (content: any[], stopReason = "toolUse") => ({
	role: "assistant",
	api: "anthropic-messages",
	provider: "pi-sub-anthropic",
	model: "claude-opus-5-5",
	stopReason,
	content,
	timestamp: 0,
});
const call = (id: string) => ({ type: "toolCall", id, name: "bash", arguments: { command: "ls" } });
const result = (id: string) => ({
	role: "toolResult",
	toolCallId: id,
	toolName: "bash",
	content: [{ type: "text", text: "ok" }],
	isError: false,
	timestamp: 0,
});

const clean = [
	user("list files"),
	assistant([{ type: "text", text: "Listing." }, call("toolu_1")]),
	result("toolu_1"),
	assistant([{ type: "text", text: "Done." }], "stop"),
	user("thanks"),
];

// helm-24: an abort landed while the model streamed a tool call; the next user message followed.
const helm24 = [
	user("list files"),
	assistant([{ type: "text", text: "Listing." }, call("toolu_aborted")], "aborted"),
	user("are you there?"),
];

describe("repairToolPairing", () => {
	test("returns the same array for a clean history", () => {
		expect(repairToolPairing(clean as any)).toBe(clean as any);
	});

	test("drops an aborted assistant message whose tool call never ran (helm-24)", () => {
		const out = repairToolPairing(helm24 as any);
		expect(out.map((m) => m.role)).toEqual(["user", "user"]);
	});

	test("keeps a cut-short assistant message whose calls all have results", () => {
		const msgs = [user("go"), assistant([call("a")], "error"), result("a"), user("next")];
		expect(repairToolPairing(msgs as any)).toBe(msgs as any);
	});

	test("drops a cut-short message and the partial results that follow it", () => {
		const msgs = [user("go"), assistant([call("a"), call("b")], "aborted"), result("a"), user("next")];
		expect(repairToolPairing(msgs as any).map((m) => m.role)).toEqual(["user", "user"]);
	});

	test("adds an error result for an unanswered call of a completed message", () => {
		const msgs = [user("go"), assistant([call("a"), call("b")]), result("a"), user("next")];
		const out = repairToolPairing(msgs as any);
		expect(out.map((m) => m.role)).toEqual(["user", "assistant", "toolResult", "toolResult", "user"]);
		const added = out[3] as any;
		expect(added).toMatchObject({ toolCallId: "b", toolName: "bash", isError: true });
		expect(added.content[0].text).toBe(MISSING_RESULT_TEXT);
	});

	test("adds an error result for an unanswered call at the end of history", () => {
		const out = repairToolPairing([user("go"), assistant([call("a")])] as any);
		expect(out.at(-1)).toMatchObject({ role: "toolResult", toolCallId: "a", isError: true });
	});

	test("drops orphan and duplicate tool results", () => {
		const msgs = [user("go"), result("ghost"), assistant([call("a")]), result("a"), result("a"), user("next")];
		expect(repairToolPairing(msgs as any).map((m) => m.role)).toEqual(["user", "assistant", "toolResult", "user"]);
	});
});

for (const [label, apiKey] of [
	["OAuth", "sk-ant-oat01-test"],
	["API key", "sk-ant-api03-test"],
] as const) {
	describe(`request pairing (${label})`, () => {
		test("helm-24 sequence sends no orphan tool_use", async () => {
			const body = await requestBody(helm24, apiKey);
			expect(pairingErrors(body)).toEqual([]);
			expect(JSON.stringify(body.messages)).not.toContain("toolu_aborted");
		});

		test("unanswered call of a completed message gets an error tool_result", async () => {
			const body = await requestBody([user("go"), assistant([call("toolu_x")]), user("next")], apiKey);
			expect(pairingErrors(body)).toEqual([]);
			const results = body.messages.flatMap((m: any) => (Array.isArray(m.content) ? m.content : []));
			expect(results.find((c: any) => c.type === "tool_result")).toMatchObject({
				tool_use_id: "toolu_x",
				is_error: true,
			});
		});

		test("clean history is sent unchanged", async () => {
			const a = await requestBody(clean, apiKey);
			expect(pairingErrors(a)).toEqual([]);
			// Same as converting the untouched messages: compare against a copy
			// that cannot be the same reference.
			const b = await requestBody(structuredClone(clean), apiKey);
			const strip = (body: any) => JSON.stringify(body.messages);
			expect(strip(a)).toBe(strip(b));
			expect(strip(a)).not.toContain(MISSING_RESULT_TEXT);
		});
	});
}
