import { useState } from 'react';
import { productName, useI18n, useStaffLabels } from '../../../app/runtime.tsx';
import type { Play, Translate } from '../../../app/runtime.tsx';
import { formatMoney, productSlug } from '../../../core/index.ts';
import type { GameSnapshot } from '../../../core/index.ts';
import { dayX, valueY } from '../../../ui/chart/path.ts';
import type { Point } from '../../../ui/chart/path.ts';
import type { DayValue } from '../../../ui/chart/LineChart.tsx';
import { shortAddress } from '../../../ui/Receipt.tsx';
import { toast } from '../../../ui/Toast.tsx';
import { LABEL_KEY, metricChart } from '../../play/ledger/LedgerPanel.tsx';
import { CARD_HEIGHT, CARD_WIDTH, drawCard, loadFonts, readPalette } from './render.ts';
import type { CardModel } from './render.ts';

/** 结局页的数据 → 战报卡要画的全部内容（PRD 14.3）。曲线直接取页面图表的 `metricChart`，单位坐标与页面折线一致。 */
function cardModel(snapshot: GameSnapshot, play: Play, t: Translate, lang: string, nameOf: (id: string) => string): CardModel {
  const { state, derived, ending } = snapshot;
  if (!ending) throw new Error('对局还没结束，没有战报卡');
  const mrr = metricChart('mrr', snapshot, t);
  const cash = metricChart('cash', snapshot, t);
  const unit = (points: readonly DayValue[], domain: readonly [number, number]): Point[] => points.map((point) => [dayX(point.day), valueY(point.value, domain)]);
  return {
    lang,
    product: productName(play.idea, t),
    oneLiner: play.idea.oneLiner,
    grade: ending.code,
    gradeLabel: ending.code === 'survived' ? `D${ending.day}` : ending.code,
    ending: t(`content.endings.${ending.code}.name`),
    endedOn: t('ui.ending.endedOn', { day: ending.day }),
    metrics: [
      { label: t(LABEL_KEY.cash), value: formatMoney(Math.round(state.cash)), loss: state.cash < 0 },
      {
        label: t(LABEL_KEY.mrr),
        value: formatMoney(Math.round(state.mrr)),
        loss: false,
        note: derived.profitable ? { text: `${t('content.ledger.profitable')} ▲`, profit: true } : { text: t('content.ledger.notProfitable'), profit: false },
      },
      { label: t(LABEL_KEY.reputation), value: String(Math.round(state.nps)), loss: false },
      { label: t(LABEL_KEY.morale), value: String(Math.round(derived.morale)), loss: false },
    ],
    mrr: {
      label: t(LABEL_KEY.mrr),
      points: unit(mrr.points, mrr.domain),
      guide: mrr.guide ? { at: valueY(mrr.guide.value, mrr.domain), label: mrr.guide.label } : null,
      zero: null,
      mark: mrr.mark ? [dayX(mrr.mark.day), valueY(mrr.mark.value, mrr.domain)] : null,
    },
    cash: { label: t(LABEL_KEY.cash), points: unit(cash.points, cash.domain), guide: null, zero: cash.domain[0] < 0 && cash.domain[1] > 0 ? valueY(0, cash.domain) : null, mark: null },
    // 人才市场没拉到时外部员工的名字就是 65 位地址，卡上改写成「前 10 后 4」。
    team: state.staff.map((employee) => {
      const name = nameOf(employee.profile.id);
      return { name: name.startsWith('agent1q') ? shortAddress(name) : name, external: Boolean(employee.profile.external) };
    }),
    credit: `${t('ui.brand')} · ${t('ui.card.builtWith')}`,
  };
}

/** 画好的战报卡：等字体就绪后画在 1200×630 的离屏画布上。 */
async function renderCard(model: CardModel): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  canvas.lang = model.lang;
  const palette = readPalette();
  await loadFonts(palette);
  drawCard(canvas.getContext('2d')!, model, palette);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('toBlob 没有返回图片'))), 'image/png'));
}

/** 触屏设备且能分享文件时走系统分享（iOS 存相册最顺手）；桌面和其他情况直接下载。 */
async function deliver(blob: Blob, filename: string, title: string): Promise<'shared' | 'cancelled' | 'downloaded'> {
  const file = new File([blob], filename, { type: 'image/png' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}

/** 「下载战报卡」：生成期间 `busy`（按钮防连点），下载后轻提示文件名，失败提示可重试；用户取消分享不提示。 */
export function useCardExport(play: Play, snapshot: GameSnapshot): { busy: boolean; run: () => void } {
  const { t, lang } = useI18n();
  const labels = useStaffLabels();
  const [busy, setBusy] = useState(false);
  const run = () => {
    if (busy || !snapshot.ending) return;
    setBusy(true);
    const model = cardModel(snapshot, play, t, lang, labels.name);
    const filename = `indiecorp-${productSlug(model.product)}-${model.grade}.png`;
    renderCard(model)
      .then((blob) => deliver(blob, filename, model.product))
      .then(
        (result) => result === 'downloaded' && toast({ title: t('ui.ending.cardSaved', { filename }) }),
        () => toast({ title: t('ui.ending.cardFailed'), tone: 'loss' }),
      )
      .finally(() => setBusy(false));
  };
  return { busy, run };
}
