import { CustomEditor, type KeybindingsManager, type ThemeBg } from "@earendil-works/pi-coding-agent";
import {
	type Color,
	CURSOR_MARKER,
	type EditorTheme,
	foregroundAnsi,
	renderFakeCursor,
	type TUI,
	type TuiMouseEvent,
	type TuiMouseEventResult,
	visibleWidth,
} from "@earendil-works/pi-tui";
import { activeContext, activeTheme, runtime } from "./runtime.ts";
import { fillPanel, fit, pad, PANEL_BG, pulseAnsi, restyleListRows, rowBackground, thinkingColor } from "./ui.ts";

/** 输入区是一块填充底色的面板：左侧一条状态色竖条，正文紧邻其后。 */
const FIELD_BG: ThemeBg = PANEL_BG;
const BAR = "▎";
const GUTTER = 1;
/** 文本上下各留一行空白；正文至少一行，写长了自己长高。 */
const PAD = 1;
const MIN_LINES = 1;
const PLACEHOLDER = "How can I help?  / commands · ! bash · tab complete";
const MENU_MAX_VISIBLE = 8;

export class PiTuiEditor extends CustomEditor {
	private bottomBorder = "";
	private contentRows = 1;
	private paddedRows = MIN_LINES;
	private menuLineCount = 0;

	constructor(tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager) {
		super(tui, theme, keybindings, { autocompleteMaxVisible: MENU_MAX_VISIBLE });
	}

	/** 正文自带栅格，不再需要宿主的内边距。 */
	override setPaddingX(_padding: number): void {
		super.setPaddingX(0);
	}

	/** 只输出正文行；边框行退化成定位用的哨兵。 */
	override renderTopBorder(): string {
		return "";
	}

	override renderBottomBorder(): string {
		this.bottomBorder = "\u0000pi-veneer-tui-bottom";
		return this.bottomBorder;
	}

	override render(width: number): string[] {
		if (width < 12) {
			const raw = super.render(width);
			return raw.slice(1, raw.lastIndexOf(this.bottomBorder));
		}

		const inner = width - GUTTER;
		const raw = super.render(inner);
		const bottomIndex = raw.lastIndexOf(this.bottomBorder);
		const content = raw.slice(1, bottomIndex);
		const menu = raw.slice(bottomIndex + 1);
		this.contentRows = content.length;
		this.menuLineCount = menu.length;
		this.paddedRows = Math.max(content.length, MIN_LINES);

		const blank = this.blankRow(width);
		const body = Array.from({ length: this.paddedRows }, (_, index) =>
			index < content.length ? this.contentRow(content[index]!, index === 0, width, inner) : blank,
		);
		return [blank, ...body, ...this.menuRows(menu, width, inner), blank];
	}

	/** 鼠标坐标换算回内置编辑器的布局。 */
	override handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		const { y, width } = event;
		const x = event.x - GUTTER;
		const columns = width - GUTTER;
		const row = y - PAD;
		if (row < 0) return { handled: true, focus: true };
		if (row < this.contentRows) return super.handleMouse({ ...event, x, y: row + 1, width: columns });
		// 补齐出来的空行和上下留白只接焦点，菜单行换回菜单的坐标
		if (row < this.paddedRows) return { handled: true, focus: true };
		const menuRow = row - this.paddedRows;
		if (menuRow >= this.menuLineCount) return { handled: true, focus: true };
		return super.handleMouse({
			...event,
			x,
			y: this.contentRows + 2 + menuRow,
			width: columns,
		});
	}

	/** 左侧状态竖条：空闲时是思考等级色，工作时按相位脉冲。 */
	private bar(): string {
		const base = this.accentColor();
		const ansi = runtime.working ? pulseAnsi(base) : foregroundAnsi(base, activeTheme().getColorMode());
		return `${ansi}${BAR}\x1b[39m`;
	}

	/** 状态色：bash 模式用 bashMode，其余跟随思考等级。 */
	private accentColor(): Color {
		const t = activeTheme();
		return this.getText().startsWith("!") ? t.colors.bashMode : thinkingColor(activeContext().thinkingLevel);
	}

	/** 正文行：竖条 + 编辑器内容，整行铺满面板底色。 */
	private contentRow(line: string, first: boolean, width: number, inner: number): string {
		const body = first && this.getText() === "" ? this.placeholder(inner) : pad(line, inner);
		return fillPanel(`${this.bar()}${body}`, width, FIELD_BG);
	}

	private blankRow(width: number): string {
		return fillPanel(this.bar(), width, FIELD_BG);
	}

	/** 补全菜单：同一块面板内，当前行与已勾选行用底色区分。 */
	private menuRows(lines: readonly string[], width: number, inner: number): string[] {
		return restyleListRows(lines).map(({ text, tone }) =>
			fillPanel(`${this.bar()}${pad(text, inner)}`, width, rowBackground(tone)),
		);
	}

	/** 空输入时保留光标块作为焦点提示，与提示文字隔开一列。 */
	private placeholder(width: number): string {
		const cursor = `${this.focused ? CURSOR_MARKER : ""}${renderFakeCursor(" ")}`;
		const hint = fit(PLACEHOLDER, width - 2);
		return `${cursor} ${activeTheme().fg("dim", hint)}${pad("", width - 2 - visibleWidth(hint))}`;
	}
}
