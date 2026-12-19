import type { AiEntry, MessageKey } from '../../core/index.ts';

/** 一份资产的状态。账本「最新资产」和知识库抽屉读同一份判断：外部员工回了纯文本时两处都写「结构不完整」。 */
export type AssetStatus = 'pending' | 'failed' | 'incomplete' | 'saved';

export function assetStatus(entry: AiEntry): AssetStatus {
  if (entry.status === 'pending') return 'pending';
  if (entry.status === 'failed') return 'failed';
  return entry.structureIncomplete ? 'incomplete' : 'saved';
}

export const ASSET_STATUS_LABEL = {
  pending: 'ui.play.assetPending',
  failed: 'content.status.agent.interrupted',
  incomplete: 'content.status.agent.structureIncomplete',
  saved: 'ui.play.assetSaved',
} as const satisfies Record<AssetStatus, MessageKey>;

/**
 * 拍板回执里资产的进度，每一步都是真实事件，不做假百分比：发往编排服务（还没拿到 requestId）、
 * 编排服务已受理、等执行人的 uAgent 回执（request.acked 之前）、uAgent 已收到正在写，最后是到达或失败。
 */
export type AssetStage = 'sending' | 'queued' | 'writing' | Exclude<AssetStatus, 'pending'>;

export function assetStage(entry: AiEntry | undefined): AssetStage {
  if (entry === undefined) return 'sending';
  const status = assetStatus(entry);
  if (status !== 'pending') return status;
  return entry.ackAt ? 'writing' : entry.requestId ? 'queued' : 'sending';
}

export const ASSET_STAGE_LABEL = {
  sending: 'ui.outcome.stage.sending',
  queued: 'ui.outcome.stage.queued',
  writing: 'ui.outcome.stage.writing',
  failed: ASSET_STATUS_LABEL.failed,
  incomplete: ASSET_STATUS_LABEL.incomplete,
  saved: ASSET_STATUS_LABEL.saved,
} as const satisfies Record<AssetStage, MessageKey>;
