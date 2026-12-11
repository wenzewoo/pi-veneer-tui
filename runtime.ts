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
	/** 当前这一轮的统计：整轮起止、所有请求的用量、最后一次请求的 prompt 与上下文占用。 */
	turn: TurnStats;
	/** 工作区 git 摘要，异步刷新；拿不到 git 时为空。 */
	workspace?: WorkspaceChanges;
} = { working: false, startedAt: 0, phase: 0, turn: emptyTurn() };

export interface TurnStats {
	/** 本轮第一次 agent_start，到 agent_settled 的整轮墙钟。 */
	startedAt: number;
	/** 当前 assistant 消息开始流式的时刻；结束时清空。 */
	messageStartedAt?: number;
	endedAt?: number;
	/** 本轮所有请求之和：未缓存输入、输出、缓存、费用。 */
	input: number;
	output: number;
	cached: number;
	cost: number;
	/** 所有 assistant 消息的流式时间之和（message_start → message_end），不含工具执行。 */
	streamMs: number;
	/** 本轮最后一个有效请求的 prompt 与缓存拆分，即本轮结束时的上下文输入。 */
	lastPrompt?: { prompt: number; cachedRead: number; cachedWrite: number };
	/** 本轮结束时的上下文占用；压缩后到下一次回复前可能为 null。 */
	contextUsed?: number | null;
	contextWindow?: number;
}

export function emptyTurn(startedAt = 0): TurnStats {
	return { startedAt, input: 0, output: 0, cached: 0, cost: 0, streamMs: 0 };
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
