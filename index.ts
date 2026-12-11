import { type ExtensionAPI, type ExtensionContext, VERSION } from "@earendil-works/pi-coding-agent";
import type { Component, Container } from "@earendil-works/pi-tui";
import { PiTuiEditor } from "./editor.ts";
import { createFooter } from "./footer.ts";
import { createHeader } from "./header.ts";
import { applyPanelStyle } from "./panels.ts";
import { emptyTurn, runtime } from "./runtime.ts";
import { appendTurnStats, registerTurnStats } from "./turn.ts";
import { scheduleWorkspaceRefresh, stopWorkspaceRefresh } from "./workspace.ts";

/** 边框流光动画的帧间隔，以及每帧推进的相位。 */
const FRAME_MS = 80;
const PHASE_STEP = 0.05;

/** 已核对 pi 1.8.x／1.9.x 的资源容器位置；其他版本保留内置布局。 */
const ADOPTS_RESOURCES = VERSION.startsWith("1.8.") || VERSION.startsWith("1.9.");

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
 * 内置的已加载资源清单紧跟在 header 容器之后。用空组件隐藏整组启动信息，
 * 宿主仍可往原容器填充内容，卸载时再恢复显示。
 */
function adoptResources(header: Component): void {
	if (!ADOPTS_RESOURCES) return;
	const holdsHeader = (child: Component) => (child as Container).children?.includes(header) === true;
	const parent = runtime.tui?.children.find((child) => (child as Container).children?.some(holdsHeader)) as
		| Container
		| undefined;
	const index = parent ? parent.children.findIndex(holdsHeader) + 1 : -1;
	if (!parent || index < 1) return;

	const slot = parent.children[index] as ResourceSlot | undefined;
	if (!slot) return;
	const resources = slot.resources ?? (slot as Container);
	if (!Array.isArray(resources.children)) return;

	runtime.resources = resources;
	runtime.resourcesSlot = { parent, index };
	const placeholder: ResourceSlot = { ...EMPTY, resources: runtime.resources };
	parent.children[index] = placeholder;
}

/** 运行时卸载前把原容器放回组件树，扩展被停用或重载后内置清单照常显示。 */
function restoreResources(): void {
	const { resources, resourcesSlot } = runtime;
	if (resources && resourcesSlot) resourcesSlot.parent.children[resourcesSlot.index] = resources;
	runtime.resources = undefined;
	runtime.resourcesSlot = undefined;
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
		// 对话框按类名和 render() 输出接管，缺失的类会自行跳过。
		applyPanelStyle();
		install(ctx);
		scheduleWorkspaceRefresh(pi);
	});

	/** 工具调用可能改文件，结束后重算一次工作区摘要。 */
	pi.on("tool_execution_end", () => scheduleWorkspaceRefresh(pi));

	/** 每个 user prompt 开始新一轮；retry / continue 走同一个 run，不会触发这里。 */
	pi.on("before_agent_start", () => {
		runtime.turn = emptyTurn();
	});

	/** 每个 assistant 消息的流式窗口从这里开始。 */
	pi.on("message_start", (event) => {
		if (event.message.role !== "assistant") return;
		runtime.turn.messageStartedAt = Date.now();
	});

	/** 累计整轮用量；prompt 取最后一次有效请求，作为本轮结束时的上下文输入。 */
	pi.on("message_end", (event) => {
		if (event.message.role !== "assistant") return;
		const turn = runtime.turn;
		const endedAt = Date.now();
		const startedAt = turn.messageStartedAt;
		turn.messageStartedAt = undefined;
		const usage = event.message.usage;
		if (usage === undefined) return;

		const input = usage.input;
		const output = usage.output;
		const cachedRead = usage.cacheRead;
		const cachedWrite = usage.cacheWrite;
		const prompt = input + cachedRead + cachedWrite;
		if (prompt + output <= 0) return;

		turn.input += input;
		turn.output += output;
		turn.cached += cachedRead + cachedWrite;
		turn.cost += usage.cost.total;
		if (prompt > 0) turn.lastPrompt = { prompt, cachedRead, cachedWrite };
		// 和 pi-acp 一致：速度 = 整轮输出 / 所有 assistant 消息的流式时间之和。
		if (startedAt !== undefined) {
			turn.streamMs += Math.max(0, endedAt - startedAt);
		}
	});

	/** 这轮结束后把整轮统计作为独立条目追加到回复后面。 */
	pi.on("turn_end", () => {
		scheduleWorkspaceRefresh(pi);
	});

	pi.on("agent_start", () => {
		// 第一次 agent_start 才是本轮真正开始；retry / continue 复用同一个 startedAt。
		if (runtime.turn.startedAt === 0) runtime.turn.startedAt = Date.now();
		setWorking(true);
	});
	pi.on("agent_settled", () => {
		setWorking(false);
		const turn = runtime.turn;
		if (turn.startedAt === 0 || turn.lastPrompt === undefined) return;
		turn.endedAt = Date.now();
		const context = runtime.ctx?.getContextUsage();
		if (context !== undefined) {
			turn.contextUsed = context.tokens;
			turn.contextWindow = context.contextWindow;
		}
		if (runtime.ctx?.mode === "tui") appendTurnStats(pi);
	});
	pi.on("session_shutdown", () => {
		setWorking(false);
		stopWorkspaceRefresh();
		restoreResources();
	});
}
