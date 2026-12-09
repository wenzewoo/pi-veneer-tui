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
	/** 未命中缓存的输入 token。 */
	input: number;
	output: number;
	/** 命中缓存的 token：cacheRead + cacheWrite。 */
	cached: number;
	/** 本轮费用，美元。 */
	cost: number;
	/** 生成窗口秒数（首个 token 到结束），用来算 tok/s。 */
	streamSeconds: number;
	/** 整轮秒数，含工具调用。 */
	seconds: number;
}

export function registerTurnStats(pi: ExtensionAPI): void {
	pi.registerEntryRenderer<TurnRecord>(CUSTOM_TYPE, (entry, options, theme) =>
		entry.data === undefined ? undefined : new TurnStatsLine(entry.data, options.expanded, theme),
	);
}

/** 把当前运行时里这一轮的统计落成条目，位置就在这轮回复之后。 */
export function appendTurnStats(pi: ExtensionAPI): void {
	const turn = runtime.turn;
	const input = turn.input ?? 0;
	const output = turn.output ?? 0;
	if (turn.startedAt === 0 || (input === 0 && output === 0)) return;

	const endedAt = turn.endedAt ?? Date.now();
	pi.appendEntry<TurnRecord>(CUSTOM_TYPE, {
		input,
		output,
		cached: turn.cached ?? 0,
		cost: turn.cost ?? 0,
		seconds: (endedAt - turn.startedAt) / 1000,
		streamSeconds: (endedAt - (turn.messageAt ?? turn.startedAt)) / 1000,
	});
}

/** 单行统计：◷ 耗时 · ↯ 速度 · ⇡ 输入 (缓存) ⇣ 输出。 */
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
		const speed = this.record.output / Math.max(this.record.streamSeconds, 0.1);
		const hidden = new Set<string>();
		// 没命中缓存时，tokens 里的括号整段不显示。
		if (this.record.cached === 0) hidden.add("cached");

		// cached 嵌在 tokens 里，所以按 key 标隐藏，宽度不够时整段括号一起消失。
		const parts: [string, () => string][] = [
			["time", () => `${dim("◷")} ${muted(formatDuration(this.record.seconds * 1000))}`],
			["speed", () => `${dim("↯")} ${muted(`${speed >= 100 ? Math.round(speed) : Math.round(speed * 10) / 10}tok/s`)}`],
			[
				"tokens",
				() =>
					`${dim("⇡")} ${muted(formatTokens(this.record.input))}${
						hidden.has("cached") ? "" : dim(` (${formatTokens(this.record.cached)} cached)`)
					} ${dim("⇣")} ${muted(formatTokens(this.record.output))}`,
			],
			["gen", () => (this.expanded ? dim(`gen ${formatDuration(this.record.streamSeconds * 1000)}`) : "")],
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
