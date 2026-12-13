import { useEffect, useState } from 'react';
import { useI18n, useRuntime, useStaffLabels } from '../../../app/runtime.tsx';
import type { Play } from '../../../app/runtime.tsx';
import { useStore } from '../../../core/index.ts';
import type { GameController, GameSnapshot } from '../../../core/index.ts';
import { Drawer } from '../../../ui/Drawer.tsx';
import { InterviewDrawer } from '../../lineup/InterviewDrawer.tsx';
import { ChatDrawer } from './ChatDrawer.tsx';
import { MarketDrawer } from './MarketDrawer.tsx';
import { StaffDrawer } from './StaffDrawer.tsx';
import { VaultDrawer } from './VaultDrawer.tsx';

export type Panel = { kind: 'market' } | { kind: 'vault' } | { kind: 'chat'; staffId: string } | { kind: 'staff'; staffId: string };

/** 当前抽屉。关闭时保留最后一个面板，收起动画期间内容不消失。 */
export function usePanels() {
  const [current, setCurrent] = useState<{ panel: Panel; open: boolean } | null>(null);
  return {
    current,
    show: (panel: Panel) => setCurrent({ panel, open: true }),
    hide: () => setCurrent((value) => value && { ...value, open: false }),
  };
}

/**
 * 人才市场、私聊、知识库、员工详情 4 个抽屉（N03 Drawer：桌面右侧滑出，窄屏从底部升起、最高 85dvh）。
 * 任一抽屉打开时调用控制器的面板暂停，关上时恢复；在抽屉之间直接切换不会重复计数。
 */
export function Drawers({ play, controller, snapshot, panels }: { play: Play; controller: GameController; snapshot: GameSnapshot; panels: ReturnType<typeof usePanels> }) {
  const { t } = useI18n();
  const runtime = useRuntime();
  const market = useStore(runtime.market);
  const labels = useStaffLabels();
  const [interview, setInterview] = useState<{ staffId: string; open: boolean } | null>(null);
  const open = panels.current?.open ?? false;
  const panel = panels.current?.panel;

  useEffect(() => {
    if (!open) return;
    controller.openPanel();
    void runtime.market.load();
    return () => controller.closePanel();
  }, [open, controller, runtime.market]);
  // 外部 Agent 会上架、下架、变在线状态（PRD 11.3）：每次打开人才市场都重拉，刷新期间保留旧列表。
  const marketShown = open && panel?.kind === 'market';
  useEffect(() => {
    if (marketShown) void runtime.market.refresh();
  }, [marketShown, runtime.market]);

  const shown = (kind: Panel['kind']) => open && panel?.kind === kind;
  const onOpenChange = (next: boolean) => {
    if (!next) panels.hide();
  };
  const staffId = panel && 'staffId' in panel ? panel.staffId : null;
  const role = staffId ? labels.role(staffId, snapshot.state.staff.find((employee) => employee.profile.id === staffId)?.profile.role) : '';

  return (
    <>
      <Drawer open={shown('market')} onOpenChange={onOpenChange} title={t('ui.market.title')} description={t('ui.market.description')} closeLabel={t('ui.close')}>
        {panel?.kind === 'market' && <MarketDrawer play={play} controller={controller} snapshot={snapshot} onInterview={(id) => setInterview({ staffId: id, open: true })} />}
      </Drawer>
      <Drawer open={shown('vault')} onOpenChange={onOpenChange} title={t('ui.vault.title')} description={t('ui.vault.description')} closeLabel={t('ui.close')}>
        {panel?.kind === 'vault' && <VaultDrawer play={play} snapshot={snapshot} />}
      </Drawer>
      <Drawer
        open={shown('chat')}
        onOpenChange={onOpenChange}
        title={staffId ? t('ui.chat.title', { name: labels.name(staffId) }) : ''}
        description={t('ui.chat.description')}
        closeLabel={t('ui.close')}
      >
        {panel?.kind === 'chat' && <ChatDrawer key={panel.staffId} play={play} snapshot={snapshot} staffId={panel.staffId} />}
      </Drawer>
      <Drawer open={shown('staff')} onOpenChange={onOpenChange} title={staffId ? labels.name(staffId) : ''} description={role} closeLabel={t('ui.close')}>
        {panel?.kind === 'staff' && (
          <StaffDrawer
            snapshot={snapshot}
            controller={controller}
            staffId={panel.staffId}
            onChat={() => panels.show({ kind: 'chat', staffId: panel.staffId })}
            onFired={panels.hide}
          />
        )}
      </Drawer>
      <InterviewDrawer
        play={play}
        staffId={interview?.staffId ?? null}
        open={interview?.open ?? false}
        onOpenChange={(next) => setInterview((value) => value && { ...value, open: next })}
        address={interview ? market.agents[interview.staffId]?.address : undefined}
      />
    </>
  );
}
