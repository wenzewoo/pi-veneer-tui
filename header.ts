import { VERSION } from "@earendil-works/pi-coding-agent";
import {
	backgroundAnsi,
	type Color,
	type Component,
	foregroundAnsi,
	isAppleTerminalSession,
	rgbColor,
	visibleWidth,
} from "@earendil-works/pi-tui";
import { activeContext, activeTheme, runtime } from "./runtime.ts";
import { fit, formatCwd, pad, tailPath } from "./ui.ts";

const RESET = "\x1b[0m";
/** 和输入框面板的左边缘齐平（状态竖条所在列）。 */
const MARGIN = 0;
const LOGO_WIDTH = 4;
/** 分支再长也要给路径留出 `…/目录` 的位置。 */
const MIN_PATH = 6;

/**
 * pi 原版 logo：4 格宽 2 行高，每格用半块字符画出两个像素，品牌色固定。
 * Apple Terminal 的半块会错位，和内置界面一样退回文字版。
 */
function logoLines(): string[] {
	const mode = activeTheme().getColorMode();
	const fg = (color: Color) => foregroundAnsi(color, mode);
	const coral = rgbColor(228, 138, 122);
	const blue = rgbColor(79, 142, 179);
	const yellow = rgbColor(234, 182, 93);
	if (isAppleTerminalSession()) {
		return [pad(`${fg(coral)}P${RESET}${fg(yellow)}i${RESET}`, LOGO_WIDTH), ""];
	}
	return [
		`${fg(coral)}${backgroundAnsi(blue, mode)}▀${RESET}${fg(coral)}▀█${RESET} `,
		`${fg(blue)}█▀${RESET} ${fg(yellow)}█${RESET}`,
	];
}

/** logo 右侧的两行：名称与当前工作区。路径太长时保留尾部，不硬截掉目录名。 */
function titleRows(width: number): string[] {
	const t = activeTheme();
	const ctx = activeContext();
	const branch = runtime.branch;

	// 先给路径留出最小位置，剩下的宽度才归分支；分支长到挤下路径时就不显示它
	const suffixText = branch && visibleWidth(branch) <= width - MIN_PATH ? branch : "";
	const suffix = suffixText ? ` ${t.fg("accent", suffixText)}` : "";

	const path = tailPath(formatCwd(ctx.cwd), width - visibleWidth(suffix));
	const location = path ? `${t.fg("text", path)}${suffix}` : t.fg("dim", branch ?? "");
	return [`${t.style("Pi", { fg: "accent", bold: true })} ${t.fg("dim", `v${VERSION}`)}`, location];
}

export function createHeader(): Component {
	return {
		render(width: number): string[] {
			const inner = width - MARGIN;
			if (inner < 16) return [];

			const rows = titleRows(inner - LOGO_WIDTH - 3);
			const lines = logoLines().map((art, index) => fit(`${art}   ${rows[index]}`, inner));
			const margin = " ".repeat(MARGIN);
			return lines.map((line) => margin + pad(line, inner));
		},
		invalidate() {},
	};
}
