import type { ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import type { Container, TUI } from "@earendil-works/pi-tui";

/** 各组件共享的运行态：当前上下文、动画相位、是否正在工作。 */
export const runtime: {
	ctx?: ExtensionContext;
	tui?: TUI;
	branch?: string;
	/** 内置的已加载资源容器：被摘出组件树后，由横幅读取并渲染成表格。 */
	resources?: Container;
	resourcesSlot?: { parent: Container; index: number };
	working: boolean;
	startedAt: number;
	phase: number;
	/** 当前这一轮的统计：起止时间、流式收到的字数、结束时的 token 用量。 */
	turn: TurnStats;
	/** 工作区 git 摘要，异步刷新；拿不到 git 时为空。 */
	workspace?: WorkspaceChanges;
} = { working: false, startedAt: 0, phase: 0, turn: { startedAt: 0 } };

export interface TurnStats {
	startedAt: number;
	/** 助手消息开始流式的时间，用来算 tok/s 时排除等待首个 token 的时间。 */
	messageAt?: number;
	endedAt?: number;
	input?: number;
	output?: number;
	cached?: number;
	cost?: number;
}

/** 工作区 git 摘要：相对 HEAD 的增删行数、变更文件与未跟踪文件数。 */
export interface WorkspaceChanges {
	added: number;
	deleted: number;
	/** 已跟踪且有改动的文件数。 */
	files: number;
	/** 未跟踪的文件数。 */
	untracked: number;
}

/** 当前扩展上下文；组件只在 session_start 之后才会被创建。 */
export function activeContext(): ExtensionContext {
	const ctx = runtime.ctx;
	if (!ctx) throw new Error("pi-veneer-tui: runtime.ctx is not initialized");
	return ctx;
}

/** 始终取当前主题（主题切换后旧组件也要跟着变色）。 */
export function activeTheme(): Theme {
	return activeContext().ui.theme;
}
