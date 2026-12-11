import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { type Component, visibleWidth } from "@earendil-works/pi-tui";
import { runtime } from "./runtime.ts";
import { fit, formatDuration, formatTokens } from "./ui.ts";

/** 会话里的一条自定义条目：消息回复之后的本轮统计。值已写进 session 文件，改名会让已有会话的统计行消失。 */
const CUSTOM_TYPE = "pi-tui.turn";

/** 和消息正文同列（pi 的对话正文左缩进 1 列）。 */
const MARGIN = 1;

/** 窄终端下按重要性丢弃的字段：缓存 → 速度。 */
const DROP_ORDER = ["cached", "speed"];

/** 每轮一份，随会话持久化，重开会话也能看到。 */
export interface TurnRecord {
	/** 未命中缓存的输入 token（整轮所有请求之和）。 */
	input: number;
	output: number;
	/** 命中缓存的 token：cacheRead + cacheWrite（整轮所有请求之和）。 */
	cached: number;
	/** 本轮费用，美元。 */
	cost: number;
	/** 生成窗口秒数（message_start → message_end 之和），用来算 tok/s。 */
	streamSeconds: number;
	/** 整轮秒数，含工具调用。 */
	seconds: number;
	/**
	 * 新版统计（旧记录没有这些字段）：本轮最后一次有效请求的 prompt 与缓存，
	 * 即本轮结束时的上下文输入，不是所有请求之和。
	 */
	lastPrompt?: number;
	lastCached?: number;
	/** 新版统计：本轮结束时的上下文占用，窗口未知时省略。 */
	contextUsed?: number | null;
	contextWindow?: number;
}

export function registerTurnStats(pi: ExtensionAPI): void {
	pi.registerEntryRenderer<TurnRecord>(CUSTOM_TYPE, (entry, options, theme) =>
		entry.data === undefined ? undefined : new TurnStatsLine(entry.data, options.expanded, theme),
	);
}

/** 把当前运行时里这一轮的统计落成条目，位置就在这轮回复之后。 */
export function appendTurnStats(pi: ExtensionAPI): void {
	const turn = runtime.turn;
	const last = turn.lastPrompt;
	if (turn.startedAt === 0 || last === undefined) return;

	const endedAt = turn.endedAt ?? Date.now();
	pi.appendEntry<TurnRecord>(CUSTOM_TYPE, {
		input: turn.input,
		output: turn.output,
		cached: turn.cached,
		cost: turn.cost,
		seconds: (endedAt - turn.startedAt) / 1000,
		streamSeconds: turn.streamMs / 1000,
		lastPrompt: last.prompt,
		lastCached: last.cachedRead + last.cachedWrite,
		...(turn.contextWindow !== undefined
			? { contextUsed: turn.contextUsed ?? null, contextWindow: turn.contextWindow }
			: {}),
	});
}

/** 单行统计：◷ 耗时 · ↯ 速度 · ⇡ 本轮上下文 (缓存) ⇣ 本轮输出。 */
class TurnStatsLine implements Component {
	private readonly record: TurnRecord;
	private readonly expanded: boolean;
	private readonly theme: Theme;

	constructor(record: TurnRecord, expanded: boolean, theme: Theme) {
		this.record = record;
		this.expanded = expanded;
		this.theme = theme;
	}

	invalidate(): void {}

	render(width: number): string[] {
		const dim = (text: string) => this.theme.fg("dim", text);
		const muted = (text: string) => this.theme.fg("muted", text);

		// 极快的回复（不足 0.1 秒）按 0.1 秒计，避免出现几千 tok/s 的假数字。
		const speed = this.record.output > 0 ? this.record.output / Math.max(this.record.streamSeconds, 0.1) : undefined;
		// 新版记录带 lastPrompt：⇡ 是最后一次请求的上下文输入；旧记录仍是旧的输入 + 缓存。
		const current = this.record.lastPrompt !== undefined;
		const cached = current ? (this.record.lastCached ?? 0) : this.record.cached;
		const hidden = new Set<string>();
		// 没命中缓存时，tokens 里的括号整段不显示。
		if (cached === 0) hidden.add("cached");

		// cached 嵌在 tokens 里，所以按 key 标隐藏，宽度不够时整段括号一起消失。
		const parts: [string, () => string][] = [
			["time", () => `${dim("◷")} ${muted(formatDuration(this.record.seconds * 1000))}`],
			[
				"speed",
				() =>
					speed === undefined
						? ""
						: `${dim("↯")} ${muted(`${speed >= 100 ? Math.round(speed) : Math.round(speed * 10) / 10}tok/s`)}`,
			],
			[
				"tokens",
				() => {
					const prompt = current ? (this.record.lastPrompt ?? 0) : this.record.input;
					const cache = hidden.has("cached") ? "" : dim(` (${formatTokens(cached)} cached)`);
					return `${dim("⇡")} ${muted(formatTokens(prompt))}${cache} ${dim("⇣")} ${muted(formatTokens(this.record.output))}`;
				},
			],
			["gen", () => (this.expanded ? dim(`gen ${formatDuration(this.record.streamSeconds * 1000)}`) : "")],
			[
				"ctx",
				() =>
					this.expanded && this.record.contextWindow !== undefined
						? dim(
								`ctx ${
									this.record.contextUsed == null
										? "—"
										: `${formatTokens(this.record.contextUsed)}/${formatTokens(this.record.contextWindow)}`
								}`,
							)
						: "",
			],
		];

		const build = () =>
			parts
				.filter(([key]) => !hidden.has(key))
				.map(([, text]) => text())
				.filter((text) => text.length > 0);

		const sep = dim(" · ");
		let line = build();
		for (const key of DROP_ORDER) {
			if (visibleWidth(line.join(sep)) + MARGIN <= width) break;
			hidden.add(key);
			line = build();
		}

		return [fit(`${" ".repeat(MARGIN)}${line.join(sep)}`, width)];
	}
}
