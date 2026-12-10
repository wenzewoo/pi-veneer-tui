import * as pi from "@earendil-works/pi-coding-agent";
import { Container } from "@earendil-works/pi-tui";
import {
	fillPanel,
	isBlankLine,
	PANEL_BG,
	restyleListRows,
	rowBackground,
	rowMarker,
	stripLeadingSpace,
} from "./ui.ts";

/**
 * 内置对话框（选择器、输入框、登录框）都画在一条细线边框里。
 * 这里把它们换成和输入区一致的填充面板：细线不再绘制，整块内容铺同一层底色。
 *
 * 按类名逐个尝试；某个类在宿主版本里不存在时 patch() 会跳过，
 * 不影响其余对话框。
 */
const DIALOGS = [
	"ExtensionEditorComponent",
	"ExtensionInputComponent",
	"ExtensionSelectorComponent",
	"LoginDialogComponent",
	"ModelSelectorComponent",
	"OAuthSelectorComponent",
	"SessionSelectorComponent",
	"SettingsSelectorComponent",
	"ShowImagesSelectorComponent",
	"ThemeSelectorComponent",
	"ThinkingSelectorComponent",
	"TreeSelectorComponent",
	"UserMessageSelectorComponent",
];

const PATCHED = Symbol.for("pi-veneer-tui.panel");
const PATCHED_CONTAINER = Symbol.for("pi-veneer-tui.panel.container");
/** 面板内容上下各留一行，避免第一行/最后一行贴住面板边缘。 */
const VERTICAL_PADDING = 1;

/**
 * 这些对话框没有从包根导出，无法按类名直接 patch。
 * 它们继承 Container 且不重写 render，所以在 Container 上按类名兜底。
 */
const CONTAINER_DIALOGS = new Set([
	"ScopedModelsSelectorComponent",
	"ConfigSelectorComponent",
	"TrustSelectorComponent",
]);
/** 全局取当前的面板渲染流程，让 /reload 后的新实现接管已经打过的补丁。 */
const STYLE = Symbol.for("pi-veneer-tui.panel.style");

type Render = () => readonly string[];
type Style = (render: Render, width: number, tree: boolean) => string[];

interface Renderable {
	prototype: { render(width: number): readonly string[] };
}

/** 同一个原型只包一次；重载时只更新 STYLE，不会把旧包装再包一层。 */
function patch(ctor: Renderable | undefined, wrap: (render: Renderable["prototype"]["render"]) => void): void {
	const proto = ctor?.prototype;
	if (!proto || typeof proto.render !== "function") return;

	const marked = proto as unknown as Record<symbol, boolean>;
	if (marked[PATCHED]) return;
	marked[PATCHED] = true;
	wrap(proto.render);
}

export function applyPanelStyle(): void {
	const components = pi as unknown as Record<string, Renderable | undefined>;
	const store = globalThis as unknown as Record<symbol, unknown>;

	// 每次加载都把当前流程放进全局槽位；已经打过补丁的类会调用新流程。
	store[STYLE] = ((render: Render, width: number, tree: boolean) => {
		const rows = restyleListRows(render());

		// 和斜杠菜单一样从第一行内容开始，不保留边框和 Spacer 留下的顶部/底部空白。
		let start = 0;
		let end = rows.length;
		while (start < end && isBlankLine(rows[start]!.text)) start += 1;
		while (end > start && isBlankLine(rows[end - 1]!.text)) end -= 1;

		const content = rows.slice(start, end);
		// 连续空白最多保留一行，避免搜索框、Spacer 叠出多行空隙。
		const collapsed = content.filter((row, index) => {
			if (!isBlankLine(row.text)) return true;
			const previous = content[index - 1];
			return previous === undefined || !isBlankLine(previous.text);
		});

		const body = collapsed.map(({ text, tone, current, checked, list }) => {
			// 树形列表的层级缩进要保留；其余内容统一去掉行首空白，
			// 由状态栏决定唯一的左边线。
			const textBody = tree && list ? text : stripLeadingSpace(text);
			return fillPanel(rowMarker(current, checked) + textBody, width, rowBackground(tone));
		});
		const padding = Array.from({ length: VERTICAL_PADDING }, () => fillPanel("", width, PANEL_BG));
		return [...padding, ...body, ...padding];
	}) satisfies Style;

	// 细线在对话框里退化成留白行，在对话流里变成段落间距
	patch(components.DynamicBorder, (render) => {
		void render;
		components.DynamicBorder!.prototype.render = (width: number) => [" ".repeat(Math.max(1, width))];
	});

	for (const name of DIALOGS) {
		const tree = name === "SessionSelectorComponent" || name === "TreeSelectorComponent";
		patch(components[name], (render) => {
			components[name]!.prototype.render = function (this: unknown, width: number) {
				const style = store[STYLE] as Style;
				return style(() => render.call(this, width), width, tree);
			};
		});
	}

	const container = Container.prototype as unknown as {
		render(width: number): readonly string[];
		[PATCHED_CONTAINER]?: boolean;
	};
	if (!container[PATCHED_CONTAINER]) {
		container[PATCHED_CONTAINER] = true;
		const render = container.render;
		container.render = function (this: Container, width: number): string[] {
			const lines = render.call(this, width);
			const name = (this.constructor as { name?: string }).name;
			if (!name || !CONTAINER_DIALOGS.has(name)) return lines as string[];
			const style = store[STYLE] as Style;
			return style(() => lines, width, false);
		};
	}
}
