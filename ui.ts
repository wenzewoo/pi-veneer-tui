import type { ExtensionContext, ThemeBg } from "@earendil-works/pi-coding-agent";
import {
	backgroundAnsi,
	type Color,
	colorToHex,
	foregroundAnsi,
	getKeybindings,
	type Keybinding,
	mixColors,
	rgbColor,
	sliceByColumn,
	stripTerminalSequences,
	truncateToWidth,
	visibleWidth,
} from "@earendil-works/pi-tui";
import { activeContext, activeTheme, runtime } from "./runtime.ts";

const RESET_BG = "\x1b[49m";

/** 面板统一用的底色。 */
export const PANEL_BG: ThemeBg = "toolPendingBg";

/** 颜色坡道的档数。 */
export const RAMP_STEPS = 32;

const ramps = new Map<string, readonly string[]>();

const KEY_ALIASES: Record<string, string> = { escape: "esc", up: "↑", down: "↓" };

const THINKING_TOKENS = {
	off: "thinkingOff",
	minimal: "thinkingMinimal",
	low: "thinkingLow",
	medium: "thinkingMedium",
	high: "thinkingHigh",
	xhigh: "thinkingXhigh",
	max: "thinkingMax",
} as const;

/** 启动横幅里的键位提示：[按键, 说明]，按键为 keybinding id 或字面量。 */
export const HEADER_HINTS: readonly (readonly [Keybinding | string, string])[] = [
	["app.interrupt", "interrupt"],
	["app.clear", "clear"],
	["/", "commands"],
	["!", "bash"],
	["tab", "complete"],
	["app.tools.expand", "expand tools"],
	["app.model.select", "select model"],
	["app.editor.external", "external editor"],
];

export type ThinkingToken = (typeof THINKING_TOKENS)[keyof typeof THINKING_TOKENS];

/** 思考等级由低到高，也决定阶梯柱亮几格。 */
const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

const BAR_STEPS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇"];

/** 不足一格的进度用 1/8 块补齐。 */
const EIGHTHS = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"];

/** 思考等级对应的主题色 token。 */
export function thinkingToken(level: string | undefined): ThinkingToken {
	return level && level in THINKING_TOKENS
		? THINKING_TOKENS[level as keyof typeof THINKING_TOKENS]
		: THINKING_TOKENS.off;
}

/**
 * 思考等级的主色。亮色主题的 thinking token 偏淡，直接画竖条/阶梯
 * 在白底上对比不足；往正文色压暗一档。深色主题保持原色。
 */
export function thinkingColor(level: string | undefined): Color {
	const t = activeTheme();
	const color = t.colors[thinkingToken(level)];
	return t.appearance === "dark" ? color : mixColors(color, t.colors.text, 0.35);
}

export function pad(text: string, width: number): string {
	return text + " ".repeat(Math.max(0, width - visibleWidth(text)));
}

export function fit(text: string, width: number): string {
	return truncateToWidth(text, Math.max(0, width), "");
}

/** 左对齐 + 右对齐；右侧放不下时整体丢弃，左侧超长时截断。 */
export function spread(left: string, right: string, width: number): string {
	const leftWidth = visibleWidth(left);
	const rightWidth = visibleWidth(right);
	if (rightWidth === 0 || leftWidth + rightWidth + 1 > width) return pad(fit(left, width), width);
	return left + " ".repeat(width - leftWidth - rightWidth) + right;
}

/** 把若干块内容按宽度流式排成多行，块间留 gap 列。 */
export function flow(items: readonly string[], width: number, gap = 2): string[] {
	const lines: string[] = [];
	let line = "";
	for (const item of items) {
		if (!line) {
			line = fit(item, width);
		} else if (visibleWidth(line) + gap + visibleWidth(item) > width) {
			lines.push(line);
			line = fit(item, width);
		} else {
			line += " ".repeat(gap) + item;
		}
	}
	if (line) lines.push(line);
	return lines;
}

/**
 * 铺一块底色到整行。
 *
 * 行内样式会各自收尾（`39m`/`49m`），直接在外层套一层底色会被这些收尾切断，
 * 所以在每个收尾之后补回底色，行尾再统一复位。
 */
export function fillPanel(line: string, width: number, bg: ThemeBg | Color): string {
	const t = activeTheme();
	const ansi = typeof bg === "string" ? t.getBgAnsi(bg) : backgroundAnsi(bg, t.getColorMode());
	const padded = pad(fit(line, width), width);
	const patched = padded.replaceAll(RESET_BG, RESET_BG + ansi).replaceAll("\x1b[0m", `\x1b[0m${ansi}`);
	return `${ansi}${patched}${RESET_BG}`;
}

/**
 * 思考等级画成阶梯柱：低等级保持暗色，medium 起用该等级的思考色，
 * 这样档位和温度都能一眼看出。
 */
export function levelBars(level: string | undefined): string {
	const t = activeTheme();
	const index = level ? THINKING_LEVELS.indexOf(level) : 0;
	if (index <= 0) return "";

	const mode = t.getColorMode();
	const faint = t.getFgAnsi("dim");
	const tone = index < 3 ? faint : foregroundAnsi(thinkingColor(level), mode);
	const bars = BAR_STEPS.map((bar, step) => `${step < index ? tone : faint}${bar}`).join("");
	return `${bars}\x1b[39m`;
}

/**
 * 占用率画成细粒进度条：整数格用满块，剩下的用 1/8 块补，
 * 非零占用至少露出一格，颜色跨 50%/80% 转折。空格用细点占位，
 * 避免 `░` 在深色终端里连成一片看不出的灰带。
 */
export function meter(percent: number, cells: number): string {
	const t = activeTheme();
	const value = Math.max(0, Math.min(100, percent));
	const exact = (value / 100) * cells;
	const full = Math.floor(exact);
	const eighth = Math.min(7, Math.round((exact - full) * 8));
	const partial = value > 0 && full === 0 ? EIGHTHS[1]! : EIGHTHS[eighth]!;
	const tone = value >= 80 ? "error" : value >= 50 ? "warning" : "success";
	const filled = full + (partial ? 1 : 0);
	const solid = t.fg(tone, "█".repeat(full) + partial);
	return `${solid}${t.fg("dim", "·".repeat(Math.max(0, cells - filled)))}`;
}

/** 工作态脉冲色：在 base 与高光之间按相位呼吸，和输入区竖条共用同一相位。 */
export function pulseAnsi(base: Color): string {
	const t = activeTheme();
	const tint = mixColors(base, t.colors.accent, 0.6);
	const light = t.appearance !== "dark";
	const edge = light ? rgbColor(0, 0, 0) : rgbColor(255, 255, 255);
	const hot = mixColors(tint, edge, light ? 0.25 : 0.4);
	const level = Math.round(((Math.sin(runtime.phase * Math.PI * 2) + 1) / 2) * (RAMP_STEPS - 1));
	return colorRamp(base, hot)[level]!;
}

/** 列表行的状态：当前行、已勾选行、普通行。 */
export type RowTone = "current" | "checked" | "none";

export interface StyledRow {
	text: string;
	tone: RowTone;
	current: boolean;
	checked: boolean;
	/** 这一行原本带光标/勾选预留列，属于列表项（树形列表要保留它自己的缩进）。 */
	list: boolean;
}

/** 去掉指定可见列区间，保留 ANSI 样式。 */
function dropColumnsAt(line: string, start: number, columns: number): string {
	const width = visibleWidth(line);
	if (columns <= 0 || start >= width) return line;
	const before = start > 0 ? sliceByColumn(line, 0, start) : "";
	const afterStart = start + columns;
	const after = afterStart < width ? sliceByColumn(line, afterStart, width - afterStart) : "";
	return before + after;
}

/** 去掉第一个可见列区间，保留 ANSI 样式。 */
function dropColumns(line: string, columns: number): string {
	return dropColumnsAt(line, 0, columns);
}

/** 列表行的光标：不同组件用不同箭头，统一在这里识别。 */
const CURSORS = ["→", "›", "❯", "▸"] as const;
const CURSOR_LINE = /^\s*[→›❯▸] /;

/**
 * 列表用光标标记当前行、`✓ ` 表示已勾选，各占两列，其余行跟着缩进。
 * 这里去掉这两列，改由调用方用底色和统一的状态栏区分。
 *
 * 标记不一定在第 0 列：内置对话框的列表行前面还有 `Text` 的留白，
 * 所以先按实际出现的位置确定缩进，再去掉对应的两列。
 */
export function restyleListRows(lines: readonly string[]): StyledRow[] {
	const visible = lines.map((line) => stripTerminalSequences(line));
	const cursorLine = visible.find((line) => CURSOR_LINE.test(line));
	const checkLine = visible.find((line) => /^\s*✓ /.test(line));
	const cursorAt = cursorLine ? cursorLine.search(/[→›❯▸]/) : -1;
	const checkAt = checkLine ? checkLine.indexOf("✓") : -1;
	const markerIndent = Math.max(0, cursorAt >= 0 ? cursorAt : checkAt);
	const hasCursor = cursorLine !== undefined;
	const marker = (raw: string) => raw.slice(markerIndent, markerIndent + 2);
	const isCursor = (raw: string) => CURSORS.some((cursor) => marker(raw) === `${cursor} `);

	// 先去掉为光标预留的列，再看有没有勾选列
	const withoutCursor = lines.map((line, index) => {
		const raw = visible[index] ?? "";
		const current = hasCursor && isCursor(raw);
		const strip = hasCursor && (current || marker(raw) === "  ");
		return {
			text: strip ? dropColumnsAt(line, markerIndent, 2) : line,
			rest: strip ? raw.slice(0, markerIndent) + raw.slice(markerIndent + 2) : raw,
			current,
			list: strip,
		};
	});
	const hasCheck = withoutCursor.some((row) => marker(row.rest) === "✓ ");

	return withoutCursor.map(({ text, rest, current, list }) => {
		const checked = hasCheck && marker(rest) === "✓ ";
		if (hasCheck && (checked || marker(rest) === "  ")) {
			text = dropColumnsAt(text, markerIndent, 2);
			rest = rest.slice(0, markerIndent) + rest.slice(markerIndent + 2);
			list = true;
		}
		// 搜索框的提示符占两列，对话框里不需要
		if (marker(rest) === "> ") text = dropColumnsAt(text, markerIndent, 2);
		return {
			text,
			tone: current ? "current" : checked ? "checked" : "none",
			current,
			checked,
			list,
		};
	});
}

/** 去掉行首空白，保留 ANSI 样式。用于把所有面板内容拉到同一条左边线。 */
export function stripLeadingSpace(line: string): string {
	const visible = stripTerminalSequences(line);
	const leading = visible.length - visible.trimStart().length;
	return leading > 0 ? dropColumnsAt(line, 0, leading) : line;
}

/** 只含空白的行，用于裁掉面板顶部和底部的留白。 */
export function isBlankLine(line: string): boolean {
	return stripTerminalSequences(line).trim() === "";
}

/**
 * 列表行最前面的两列，和斜杠菜单一致：当前行 `▎ `，已勾选行 `✓ `。
 * 勾选优先：选中行本来就有底色，勾选状态更容易丢，所以让 `✓` 留下。
 * 非列表行传 false,false，得到两列空白。
 */
export function rowMarker(current: boolean, checked: boolean): string {
	const t = activeTheme();
	if (checked) return `${t.fg("success", "✓")} `;
	if (current) return `${t.fg("accent", "▎")} `;
	return "  ";
}

/** 行状态对应的底色：当前行用选中色，已勾选行用同色淡化。 */
export function rowBackground(tone: RowTone): ThemeBg | Color {
	const t = activeTheme();
	if (tone === "current") return "selectedBg";
	if (tone === "checked") return mixColors(t.colors.selectedBg, t.colors.toolPendingBg, 0.45);
	return PANEL_BG;
}

export function formatTokens(count: number): string {
	if (count < 999.5) return `${Math.round(count)}`;
	if (count < 1_000_000) {
		// 先按显示精度舍入，999,950 才能进位成 1M，而不是 1000k。
		const thousands = Math.round(count / 100) / 10;
		return thousands < 1_000 ? `${trimNumber(thousands)}k` : "1M";
	}
	if (count < 1_000_000_000) {
		const millions = Math.round(count / 100_000) / 10;
		return millions < 1_000 ? `${trimNumber(millions)}M` : "1B";
	}
	return `${trimNumber(Math.round(count / 100_000_000) / 10)}B`;
}

/** 保留一位小数，整数不带 `.0`。 */
function trimNumber(value: number): string {
	const rounded = Math.round(value * 10) / 10;
	return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
}

export function formatCwd(cwd: string): string {
	const home = process.env.HOME;
	if (!home || !cwd.startsWith(home)) return cwd;
	return `~${cwd.slice(home.length)}`;
}

/**
 * 从尾部保留尽量多的路径段：完整放得下就原样返回，否则用 `…/` 省略前缀。
 * 连最后一段都放不下时返回空串，由调用方继续降级。
 */
export function tailPath(path: string, width: number): string {
	if (width <= 0) return "";
	if (visibleWidth(path) <= width) return path;

	const segments = path.split("/").filter(Boolean);
	let best = "";
	let tail = "";
	for (let index = segments.length - 1; index >= 0; index -= 1) {
		tail = tail ? `${segments[index]}/${tail}` : segments[index]!;
		const candidate = `…/${tail}`;
		if (visibleWidth(candidate) > width) break;
		best = candidate;
	}
	return best;
}

export function formatDuration(ms: number): string {
	if (ms < 1000) return `${Math.round(ms)}ms`;
	if (ms < 59_500) return `${trimNumber(ms / 1000)}s`;
	// 秒数先进位到分钟，119.5s 要显示 2m，不能是 1m60s。
	const totalSeconds = Math.round(ms / 1000);
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;
	return seconds === 0 ? `${minutes}m` : `${minutes}m${`${seconds}`.padStart(2, "0")}s`;
}

/** 上下文占用百分比；上下文窗口未知时返回 undefined。 */
export function contextPercent(): number | undefined {
	const ctx = activeContext();
	const usage = ctx.getContextUsage();
	const window = usage?.contextWindow ?? ctx.model?.contextWindow;
	const percent = usage?.percent;
	if (!window || percent === null || percent === undefined) return undefined;
	return percent;
}

/** 模型展示名：优先 name，回退到 id。 */
export function modelLabel(ctx: ExtensionContext): string {
	return ctx.model?.name || ctx.model?.id || "no model";
}

/** 提供商展示名：优先 name，回退到 id。 */
export function providerLabel(ctx: ExtensionContext): string {
	return ctx.model ? ctx.modelRegistry.getProviderDisplayName(ctx.model.provider) : "";
}

/** 取某个动作的首个按键，用于界面提示。 */
export function keyLabel(id: Keybinding): string {
	const key = getKeybindings().getKeys(id)[0];
	if (!key) return "";
	return KEY_ALIASES[key] ?? key;
}

/** 提示里的按键：字面量原样显示，keybinding id 取其首个按键。 */
export function hintKey(key: Keybinding | string): string {
	return key in getKeybindings().getResolvedBindings() ? keyLabel(key as Keybinding) : key;
}

/** 键帽 + 说明。 */
export function keycap(key: string, label: string): string {
	const t = activeTheme();
	return `${t.style(` ${key} `, { bg: "selectedBg", fg: "text", bold: true })}${t.fg("muted", ` ${label}`)}`;
}

/** base → hot 的前景色表，按颜色与色彩模式缓存。 */
export function colorRamp(base: Color, hot: Color): readonly string[] {
	const mode = activeTheme().getColorMode();
	const key = `${colorToHex(base)}>${colorToHex(hot)}@${mode}`;
	let ramp = ramps.get(key);
	if (!ramp) {
		ramp = Array.from({ length: RAMP_STEPS }, (_, i) =>
			foregroundAnsi(mixColors(base, hot, i / (RAMP_STEPS - 1)), mode),
		);
		ramps.set(key, ramp);
	}
	return ramp;
}
