import { type ExtensionAPI, type ExtensionContext, VERSION } from "@earendil-works/pi-coding-agent";
import type { Component, Container } from "@earendil-works/pi-tui";
import { PiTuiEditor } from "./editor.ts";
import { createFooter } from "./footer.ts";
import { createHeader } from "./header.ts";
import { applyPanelStyle } from "./panels.ts";
import { runtime } from "./runtime.ts";
import { appendTurnStats, registerTurnStats } from "./turn.ts";
import { scheduleWorkspaceRefresh, stopWorkspaceRefresh } from "./workspace.ts";

/** 边框流光动画的帧间隔，以及每帧推进的相位。 */
const FRAME_MS = 80;
const PHASE_STEP = 0.05;

/** 组件树布局是 pi 1.8.x 的内部结构；其他版本不做接管，避免摘错容器。 */
const ADOPTS_RESOURCES = VERSION.startsWith("1.8.");

/** 占位组件：记住被摘下的原容器，扩展重载后还能从组件树里找回来。 */
interface ResourceSlot extends Component {
	resources?: Container;
}

const EMPTY: Component = { render: () => [], invalidate() {} };

let timer: ReturnType<typeof setInterval> | undefined;

function setWorking(working: boolean): void {
	if (runtime.ctx?.mode !== "tui") return;
	runtime.working = working;
	if (working) runtime.startedAt = Date.now();
	if (working && !timer) {
		timer = setInterval(() => {
			runtime.phase = (runtime.phase + PHASE_STEP) % 1;
			runtime.tui?.requestRender();
		}, FRAME_MS);
	} else if (!working && timer) {
		clearInterval(timer);
		timer = undefined;
	}
	runtime.tui?.requestRender();
}

/**
 * 内置的已加载资源清单紧跟在 header 容器之后。把它在组件树里换成空组件，
 * 横幅改为读取它的内容并渲染成表格。宿主之后仍会往原容器里填充，不受影响。
 */
function adoptResources(header: Component): void {
	if (!ADOPTS_RESOURCES) return;
	const holdsHeader = (child: Component) => (child as Container).children?.includes(header) === true;
	const parent = runtime.tui?.children.find((child) => (child as Container).children?.some(holdsHeader)) as
		| Container
		| undefined;
	const index = parent ? parent.children.findIndex(holdsHeader) + 1 : -1;
	if (!parent || index < 1) return;

	const slot = parent.children[index] as ResourceSlot;
	runtime.resources = slot.resources ?? (slot as Container);
	runtime.resourcesSlot = { parent, index };
	const placeholder: ResourceSlot = { ...EMPTY, resources: runtime.resources };
	parent.children[index] = placeholder;
}

/** 运行时卸载前把原容器放回组件树，扩展被停用或重载后内置清单照常显示。 */
function restoreResources(): void {
	const { resources, resourcesSlot } = runtime;
	if (resources && resourcesSlot) resourcesSlot.parent.children[resourcesSlot.index] = resources;
}

function install(ctx: ExtensionContext): void {
	const header = createHeader();
	ctx.ui.setHeader((tui) => {
		runtime.tui = tui;
		return header;
	});
	adoptResources(header);
	ctx.ui.setFooter((tui, _theme, footerData) => {
		runtime.tui = tui;
		return createFooter(tui, footerData);
	});
	ctx.ui.setEditorComponent((tui, theme, keybindings) => {
		runtime.tui = tui;
		return new PiTuiEditor(tui, theme, keybindings);
	});
}

export default function piTui(pi: ExtensionAPI) {
	registerTurnStats(pi);

	pi.on("session_start", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		runtime.ctx = ctx;
		// 对话框样式只依赖各类的 render() 输出，类不存在时 patch() 会自行跳过；
		// 1.9.x 的对话框布局与 1.8.x 一致，不再跟着资源清单的版本门一起关闭。
		applyPanelStyle();
		install(ctx);
		scheduleWorkspaceRefresh(pi);
	});

	/** 工具调用可能改文件，结束后重算一次工作区摘要。 */
	pi.on("tool_execution_end", () => scheduleWorkspaceRefresh(pi));

	pi.on("turn_start", () => {
		runtime.turn = { startedAt: Date.now() };
	});

	/** 首个 token 到达的时间，用来排除等待时间算 tok/s。 */
	pi.on("message_start", (event) => {
		if (event.message.role !== "assistant") return;
		runtime.turn.messageAt ??= Date.now();
	});

	/** 这轮结束后把统计作为独立条目追加到回复后面，每轮一条。 */
	pi.on("turn_end", (event) => {
		if (event.message.role !== "assistant") return;
		const { usage } = event.message;
		runtime.turn.input = usage.input;
		runtime.turn.output = usage.output;
		runtime.turn.cached = usage.cacheRead + usage.cacheWrite;
		runtime.turn.cost = usage.cost.total;
		runtime.turn.endedAt = Date.now();
		scheduleWorkspaceRefresh(pi);
		if (runtime.ctx?.mode === "tui") appendTurnStats(pi);
	});

	pi.on("agent_start", () => setWorking(true));
	pi.on("agent_settled", () => setWorking(false));
	pi.on("session_shutdown", () => {
		setWorking(false);
		stopWorkspaceRefresh();
		restoreResources();
	});
}
