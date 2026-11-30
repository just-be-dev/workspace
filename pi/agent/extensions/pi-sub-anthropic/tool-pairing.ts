/**
 * Keep every tool call paired with its result before a request goes out.
 *
 * pi's built-in providers run history through pi-ai's `transformMessages`, which
 * skips aborted/errored assistant messages and adds a placeholder result for any
 * tool call that never got one. pi does not export it to extensions, and this fork
 * builds its own request, so without this step an abort that lands mid-stream (a
 * restart, an interrupt, a stop or a timeout) leaves an assistant message with a
 * tool call and no result, and Anthropic rejects every later request with
 * "tool_use ids were found without tool_result blocks immediately after".
 *
 * Same rules as Helm's `pairToolCalls` context hook:
 * - an aborted or errored assistant message holding a tool call without a result
 *   is dropped (pi runs no tools for such a turn), together with any results
 *   that follow it;
 * - any other tool call without a result before the next user/assistant message
 *   gets an error result;
 * - a tool result that matches no pending call (orphan or duplicate) is dropped.
 *
 * Messages of other roles (e.g. `system`) are passed through and don't end a
 * tool-call turn; `convertMessages` doesn't send them as turns.
 *
 * When nothing needs repair the input array itself is returned, so the request
 * stays byte-identical and the prompt cache prefix is untouched.
 */

import type { Message, ToolCall, ToolResultMessage } from "@earendil-works/pi-ai";

/** Text of the result added for a tool call that never got one. */
export const MISSING_RESULT_TEXT =
	"No result: this tool call was cut short (the run was aborted or the process stopped) and did not run to completion.";

function toolCallsOf(message: Message): ToolCall[] {
	if (message.role !== "assistant" || !Array.isArray(message.content)) return [];
	return message.content.filter(
		(block): block is ToolCall =>
			typeof block === "object" && block !== null && block.type === "toolCall" && typeof block.id === "string",
	);
}

function isCutShort(message: Message): boolean {
	return message.role === "assistant" && (message.stopReason === "aborted" || message.stopReason === "error");
}

function missingResult(call: ToolCall): ToolResultMessage {
	return {
		role: "toolResult",
		toolCallId: call.id,
		toolName: call.name,
		content: [{ type: "text", text: MISSING_RESULT_TEXT }],
		isError: true,
		timestamp: Date.now(),
	};
}

/** Whether every call of the assistant message at `index` has a result in the tool-result run after it. */
function hasAllResults(messages: readonly Message[], index: number, calls: readonly ToolCall[]): boolean {
	const ids = new Set<string>();
	for (let j = index + 1; j < messages.length; j++) {
		const m = messages[j];
		if (m.role === "toolResult") ids.add(m.toolCallId);
		else if (m.role === "user" || m.role === "assistant") break;
	}
	return calls.every((call) => ids.has(call.id));
}

/** Repair tool-call pairing. Returns `messages` itself when nothing changed. */
export function repairToolPairing(messages: Message[]): Message[] {
	const out: Message[] = [];
	let changed = false;
	let pending: ToolCall[] = [];
	let answered = new Set<string>();

	const close = () => {
		for (const call of pending) {
			if (answered.has(call.id)) continue;
			out.push(missingResult(call));
			changed = true;
		}
		pending = [];
		answered = new Set();
	};

	for (let i = 0; i < messages.length; i++) {
		const message = messages[i];
		if (message.role === "toolResult") {
			const id = message.toolCallId;
			if (pending.some((call) => call.id === id) && !answered.has(id)) {
				answered.add(id);
				out.push(message);
			} else changed = true; // orphan or duplicate result
			continue;
		}
		if (message.role !== "user" && message.role !== "assistant") {
			out.push(message); // e.g. system: not a turn, keep the tool-call turn open
			continue;
		}
		close();
		if (message.role === "assistant") {
			const calls = toolCallsOf(message);
			if (calls.length > 0 && isCutShort(message) && !hasAllResults(messages, i, calls)) {
				// Its tools never ran; results that did come (if any) go with it.
				changed = true;
				continue;
			}
			pending = calls;
		}
		out.push(message);
	}
	close();
	return changed ? out : messages;
}
