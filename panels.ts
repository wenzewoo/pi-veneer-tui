import * as pi from "@earendil-works/pi-coding-agent";
import { fillPanel, restyleListRows, rowBackground } from "./ui.ts";

/**
 * 内置对话框（选择器、输入框、登录框）都画在一条细线边框里。
 * 这里把它们换成和输入区一致的填充面板：细线不再绘制，整块内容铺同一层底色。
 *
 * 这些类只在 pi 1.8.x 的布局下存在，调用方负责版本判断；找不到类就跳过。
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

/** 文字离面板左沿的留白，和输入区一致。 */
const INSET = 2;
const PATCHED = Symbol.for("pi-veneer-tui.panel");

interface Renderable {
	prototype: { render(width: number): readonly string[] };
}

/** 同一个原型只改一次：扩展重载时模块会重新执行，pi 的类还是同一份。 */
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

	// 细线在对话框里退化成留白行，在对话流里变成段落间距
	patch(components.DynamicBorder, (render) => {
		void render;
		components.DynamicBorder!.prototype.render = (width: number) => [" ".repeat(Math.max(1, width))];
	});

	for (const name of DIALOGS) {
		patch(components[name], (render) => {
			components[name]!.prototype.render = function (this: unknown, width: number) {
				return restyleListRows(render.call(this, width)).map(({ text, tone }) =>
					fillPanel(" ".repeat(INSET) + text, width, rowBackground(tone)),
				);
			};
		});
	}
}
