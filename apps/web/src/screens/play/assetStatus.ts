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
