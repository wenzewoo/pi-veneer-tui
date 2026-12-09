import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { runtime, type WorkspaceChanges } from "./runtime.ts";

/** 两次刷新之间的最小间隔：连续工具调用时不必每次都起 git 进程。 */
const DEBOUNCE_MS = 400;

let debounce: ReturnType<typeof setTimeout> | undefined;
let running = false;
let queued = false;

function sameChanges(a: WorkspaceChanges | undefined, b: WorkspaceChanges): boolean {
	if (!a) return false;
	return a.added === b.added && a.deleted === b.deleted && a.files === b.files && a.untracked === b.untracked;
}

/** `--numstat` 每行是「增 删 文件」，二进制文件的增删是 `-`。 */
function parseNumstat(stdout: string): Pick<WorkspaceChanges, "added" | "deleted" | "files"> {
	let added = 0;
	let deleted = 0;
	let files = 0;
	for (const line of stdout.split("\n")) {
		if (!line) continue;
		const [plus, minus] = line.split("\t");
		if (plus === undefined || minus === undefined) continue;
		files += 1;
		added += Number(plus) || 0;
		deleted += Number(minus) || 0;
	}
	return { added, deleted, files };
}

/** `--porcelain` 一行一个文件，`??` 是未跟踪。 */
function parseStatus(stdout: string): Pick<WorkspaceChanges, "files" | "untracked"> {
	let files = 0;
	let untracked = 0;
	for (const line of stdout.split("\n")) {
		if (!line.trim()) continue;
		if (line.startsWith("??")) untracked += 1;
		else files += 1;
	}
	return { files, untracked };
}

/** 相对 HEAD 的改动；仓库还没有提交时退回「未暂存 + 已暂存」。 */
async function diffStat(pi: ExtensionAPI, cwd: string): Promise<string | undefined> {
	const head = await pi.exec("git", ["diff", "--numstat", "HEAD"], { cwd }).catch(() => undefined);
	if (head) return head.stdout;

	const unstaged = await pi.exec("git", ["diff", "--numstat"], { cwd }).catch(() => undefined);
	const staged = await pi.exec("git", ["diff", "--cached", "--numstat"], { cwd }).catch(() => undefined);
	if (!unstaged && !staged) return undefined;
	return `${unstaged?.stdout ?? ""}\n${staged?.stdout ?? ""}`;
}

async function refresh(pi: ExtensionAPI, ctx: ExtensionContext): Promise<void> {
	const [numstat, status] = await Promise.all([
		diffStat(pi, ctx.cwd),
		pi.exec("git", ["status", "--porcelain"], { cwd: ctx.cwd }).catch(() => undefined),
	]);
	if (numstat === undefined || !status) {
		runtime.workspace = undefined;
		return;
	}

	// 文件数以 status 为准，numstat 只取行数：同一文件既暂存又未暂存时不会被算两次
	const lines = parseNumstat(numstat);
	const next: WorkspaceChanges = {
		added: lines.added,
		deleted: lines.deleted,
		...parseStatus(status.stdout),
	};
	if (sameChanges(runtime.workspace, next)) return;

	runtime.workspace = next;
	runtime.tui?.requestRender();
}

/** 排一次刷新；正在刷新时只记一个待办，避免并发起进程。 */
export function scheduleWorkspaceRefresh(pi: ExtensionAPI): void {
	if (debounce) return;
	debounce = setTimeout(() => {
		debounce = undefined;
		void refreshWorkspace(pi);
	}, DEBOUNCE_MS);
}

/** 立即刷新一次；正在刷新时只记一个待办，避免并发起进程。 */
export async function refreshWorkspace(pi: ExtensionAPI): Promise<void> {
	const ctx = runtime.ctx;
	if (!ctx) return;
	if (running) {
		queued = true;
		return;
	}

	running = true;
	try {
		await refresh(pi, ctx);
	} finally {
		running = false;
	}
	if (!queued) return;

	queued = false;
	scheduleWorkspaceRefresh(pi);
}

/** 会话结束时清掉待执行的刷新。 */
export function stopWorkspaceRefresh(): void {
	clearTimeout(debounce);
	debounce = undefined;
	queued = false;
}
