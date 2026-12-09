import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ReadonlyFooterDataProvider } from "@earendil-works/pi-coding-agent";
import { type Component, type TUI, visibleWidth } from "@earendil-works/pi-tui";
import { activeContext, activeTheme, runtime } from "./runtime.ts";
import { contextPercent, fit, formatCwd, levelBars, meter, modelLabel, pulseAnsi, spread, tailPath } from "./ui.ts";

/** 和编辑器面板的边框竖条齐平。 */
const MARGIN = 0;
/** 同一组内各项之间的空白。 */
const CELL_GAP = 1;
/** 左栏里模型组与工作区之间的空白，比组内宽，好看出分组。 */
const GROUP_GAP = 3;
/** 左右两栏之间的最小空白。 */
const COLUMN_GAP = 2;
/** 上下文条的格数。 */
const METER_CELLS = 8;

interface Totals {
	input: number;
	output: number;
	cost: number;
}

interface ContextItems {
	/** 宽屏：条 + 百分比。 */
	full: string;
	/** 窄屏：只剩标签和百分比。 */
	plain: string;
}

interface WorkspaceItems {
	/** 未着色的工作区路径，保留几段由可用宽度决定。 */
	path: string;
	branch: string | null;
	/** 已着色的「+增 -删 ?未跟踪」，工作区干净时为空。 */
	changes: string;
}

function join(parts: readonly string[], separator: string): string {
	return parts.filter(Boolean).join(separator);
}

/** 工作态指示：工作时是随相位呼吸的实心菱形，空闲是暗色空心菱形，宽度恒为 1 列。 */
function statusDot(): string {
	const t = activeTheme();
	if (!runtime.working) return t.fg("dim", "◇");
	return `${pulseAnsi(t.colors.accent)}◆\x1b[39m`;
}

/** 上下文占用：平时只给百分比上暗色，越接近上限越换警示色。 */
function contextItems(): ContextItems {
	const t = activeTheme();
	const percent = contextPercent();
	if (percent === undefined) return { full: t.fg("dim", "—"), plain: t.fg("dim", "—") };

	const number = percent < 1 ? percent.toFixed(1) : `${Math.round(percent)}`;
	const tone = percent >= 80 ? "error" : percent >= 50 ? "warning" : "muted";
	const value = t.fg(tone, `${number}%`);
	return {
		full: `${meter(percent, METER_CELLS)} ${value}`,
		plain: value,
	};
}

/** 工作区原始数据：路径留白由排版决定，摘要在这里着色。 */
function workspaceItems(footerData: ReadonlyFooterDataProvider): WorkspaceItems {
	const t = activeTheme();
	const summary = runtime.workspace;
	const parts: string[] = [];
	if (summary) {
		if (summary.added > 0) parts.push(t.fg("success", `+${summary.added}`));
		if (summary.deleted > 0) parts.push(t.fg("error", `-${summary.deleted}`));
		if (summary.untracked > 0) parts.push(t.fg("muted", `?${summary.untracked}`));
		// 只有二进制文件或重命名时没有行数，用文件数兵底
		if (parts.length === 0 && summary.files > 0) parts.push(t.fg("muted", `±${summary.files}`));
	}
	return {
		path: formatCwd(activeContext().cwd),
		branch: footerData.getGitBranch(),
		changes: parts.join(" "),
	};
}

export function createFooter(tui: TUI, footerData: ReadonlyFooterDataProvider): Component & { dispose(): void } {
	/** 横幅也读这个字段，创建 footer 时先同步一次，之后跟随分支变化。 */
	function syncBranch(): void {
		runtime.branch = footerData.getGitBranch() ?? undefined;
	}
	syncBranch();
	const unsubscribe = footerData.onBranchChange(() => {
		syncBranch();
		tui.requestRender();
	});
	let cachedKey = "";
	let totals: Totals = { input: 0, output: 0, cost: 0 };

	/** 会话累计用量；条目只增不减，按会话 + 叶子 + 条目数缓存。 */
	function sessionTotals(): Totals {
		const { sessionManager } = activeContext();
		const entries = sessionManager.getEntries();
		const key = `${sessionManager.getSessionId()}:${sessionManager.getLeafId()}:${entries.length}`;
		if (key === cachedKey) return totals;

		cachedKey = key;
		totals = { input: 0, output: 0, cost: 0 };
		for (const entry of entries) {
			if (entry.type !== "message" || entry.message.role !== "assistant") continue;
			const { usage } = entry.message as AssistantMessage;
			totals.input += usage.input;
			totals.output += usage.output;
			totals.cost += usage.cost.total;
		}
		return totals;
	}

	return {
		dispose: unsubscribe,
		invalidate() {},
		render(width: number): string[] {
			const t = activeTheme();
			const ctx = activeContext();
			const thinking = ctx.thinkingLevel ?? "off";
			const usage = sessionTotals();

			// 左栏：状态点、模型、思考等级；其次是工作区。右栏：费用、上下文占用
			const model = `${statusDot()} ${t.fg("accent", modelLabel(ctx))}`;
			const bars = levelBars(thinking);
			const level = thinking === "off" ? "" : t.fg("dim", thinking);
			const group = join([model, bars, level], " ");

			const workspace = workspaceItems(footerData);
			const cost = usage.cost === 0 ? "" : `${t.fg("dim", "$")}${t.fg("muted", usage.cost.toFixed(4))}`;
			const { full, plain } = contextItems();

			/** 在给定宽度内拼工作区：路径尾部优先，其次分支，最后才是增删摘要。 */
			const place = (budget: number): string | null => {
				const dot = t.fg("dim", "·");
				const branch = workspace.branch ? t.fg("accent", workspace.branch) : "";
				const suffixes = [join([branch, workspace.changes ? `${dot} ${workspace.changes}` : ""], " "), branch, ""];
				for (const suffix of suffixes) {
					const room = budget - (suffix ? visibleWidth(suffix) + 1 : 0);
					const path = tailPath(workspace.path, room);
					if (!path) continue;
					const painted = t.fg("muted", path);
					return suffix ? `${painted} ${suffix}` : painted;
				}
				return null;
			};

			// 右栏从完整到精简依次尝试，每档都先按剩余宽度塞进工作区
			const available = width - MARGIN;
			const groupWidth = visibleWidth(group);
			const rights = [join([cost, full], " ".repeat(CELL_GAP)), join([cost, plain], " ".repeat(CELL_GAP)), plain];
			const fits = (right: string) => groupWidth + COLUMN_GAP + visibleWidth(right) <= available;

			let left = group;
			let right = "";
			let placed = false;
			for (const candidate of rights) {
				const budget = available - groupWidth - GROUP_GAP - COLUMN_GAP - visibleWidth(candidate);
				const workspaceText = place(budget);
				if (!workspaceText) continue;

				left = `${group}${" ".repeat(GROUP_GAP)}${workspaceText}`;
				right = candidate;
				placed = true;
				break;
			}
			// 工作区整块放不下时退回「模型组 + 右栏」，再不行只留模型
			if (!placed) right = rights.find(fits) ?? "";
			if (visibleWidth(left) + (right ? COLUMN_GAP + visibleWidth(right) : 0) > available) left = model;

			const margin = " ".repeat(MARGIN);
			const line = fit(`${margin}${spread(left, right, available)}`, width);

			const lines: string[] = [];
			const statuses = [...footerData.getExtensionStatuses().values()].filter(Boolean);
			if (statuses.length > 0) lines.push(fit(`${margin}${statuses.join(t.fg("dim", " · "))}`, width));
			lines.push(line);
			return lines;
		},
	};
}
