/**
 * 2D 工作室的只读视图（PRD 12，UI 3.9）：8 个固定工位、每个工位的状态、争论连线、全场景的警报和庆祝。
 *
 * 工位绑定只从操作日志重算：入职坐最前面的空位，解雇、协商裁员和放手留下空位，不重排其他人。
 * 存档里有完整日志，刷新、继续上局和 /dev/replay 得到的座位都一样，不另存一份。
 *
 * 「刚发生」按日志算：最后一条 endDay 之后的入职、离开都算。放手发生在日终之后、次日开始之前，按日期判断会漏掉。
 * 庆祝看最近一次日终的快照：工位解锁和 MRR 首次达到 $10,000 都在日终结算。
 *
 * 每个工位只有 1 个主状态，优先级（高到低，单测锁死）：
 * `leaving` > `offline` > `joining` > `thinking` > `arguing` > `alarm` > `celebrating` > `low` > `working`。
 * - 离职、失联、入职是这个人自己的状态，压过其他一切。
 * - 思考中带等待秒数，比争论具体：立场还在路上时显示思考中，到了才显示争论。
 * - 警报、庆祝是全场景状态（地板描边 + 横带，见 `alarm`、`celebration`），工位上没有更具体的事时才落到它们。
 * - 低落另有 `low` 标记，主状态被压住时界面仍能画角标和心情条。
 */

import { MOOD, STAFFING, chemistryPairs } from '@indiecorp/engine';
import type { ChemistryPair, CrisisId, DailySnapshot, DecisionView, Derived, GameState, LogEntry, OptionId, StaffId } from '@indiecorp/engine';
import { rivalsOf } from './decisions.ts';
import type { AiEntry } from './save.ts';

export const SEAT_COUNT = 8;
/** 跑道不超过 5 天时全场景警报（PRD 12.2，与「现金告急」危机的触发线相同）。 */
export const ALARM_RUNWAY_DAYS = 5;
/** MRR 首次达到 $10,000 时庆祝（PRD 12.2）。 */
export const CELEBRATE_MRR = 10000;

export type StudioState = 'working' | 'thinking' | 'arguing' | 'alarm' | 'leaving' | 'low' | 'celebrating' | 'joining' | 'offline';

export interface Argument {
  /** 自己支持的选项 */
  option: OptionId;
  /** 同一张决策卡上的其他倡议者（`rivalsOf`，与立场请求的 `against` 同源）；`conflict` 为冲突组合（PRD 7.3），演出更强烈 */
  against: { staffId: StaffId; option: OptionId; conflict: boolean }[];
}

export interface Seat {
  /** 0~7：第 1 行 0~3，第 2 行 4~7 */
  index: number;
  locked: boolean;
  /** 未解锁时，解锁需要的日终 MRR */
  unlockMrr: number | null;
  /** 坐在这里的员工；刚离开的人在离开那一天仍在这里演「离职」 */
  staffId: StaffId | null;
  /** 空位为 null */
  state: StudioState | null;
  mood: number | null;
  /** 心情低于 35（PRD 6.8 离职警告），与主状态无关 */
  low: boolean;
  /** 思考中：等待中最早那个请求的发出时间（ISO），界面按时钟算已等待秒数 */
  waitingSince: string | null;
  argument: Argument | null;
  /** 最近一个离开这个工位的人：「Blaze 已离开 · D19」 */
  lastLeft: { staffId: StaffId; day: number } | null;
}

export type Alarm = { reason: 'crisis'; crisis: CrisisId; runwayDays: number | null } | { reason: 'runway'; runwayDays: number };
export type Celebration = { reason: 'seatUnlock'; seatCap: number } | { reason: 'mrr'; mrr: number };

export interface StudioView {
  seats: Seat[];
  /** 全场景警报：突发危机日优先，其次是跑道不超过 5 天；同屏只有这 1 个 */
  alarm: Alarm | null;
  celebration: Celebration | null;
  /** 当前决策卡上倡议者两两之间的争论连线 */
  debates: { a: StaffId; b: StaffId; conflict: boolean }[];
  /** 在职员工之间生效的协同、冲突组合（v3 起） */
  chemistry: ChemistryPair[];
}

export interface StudioInput {
  state: GameState;
  derived: Derived;
  decision: DecisionView | null;
  texts: readonly AiEntry[];
}

interface Departure {
  staffId: StaffId;
  day: number;
  seq: number;
}

/** 按日志重放座位：返回每个工位上的人、每个人入职那条日志的序号、每个工位最近一次离开的人。 */
export function seatsFromLog(log: readonly LogEntry[]): { seats: (StaffId | null)[]; joinedAt: Map<StaffId, number>; departures: (Departure | null)[] } {
  const seats: (StaffId | null)[] = Array(SEAT_COUNT).fill(null);
  const departures: (Departure | null)[] = Array(SEAT_COUNT).fill(null);
  const joinedAt = new Map<StaffId, number>();
  const take = (staffId: StaffId, seq: number) => {
    seats[seats.indexOf(null)] = staffId;
    joinedAt.set(staffId, seq);
  };
  const leave = (staffId: StaffId, entry: LogEntry) => {
    const index = seats.indexOf(staffId);
    seats[index] = null;
    departures[index] = { staffId, day: entry.day, seq: entry.seq };
  };
  for (const entry of log) {
    if (entry.type === 'hire') take(entry.staffId, entry.seq);
    else if (entry.type === 'fire') {
      leave(entry.staffId, entry);
      if (entry.replacement) take(entry.replacement.staffId, entry.seq);
    } else if (entry.type === 'layoff' || (entry.type === 'ultimatum' && entry.choice === 'release')) leave(entry.staffId, entry);
  }
  return { seats, joinedAt, departures };
}

/** 引擎的工位解锁规则按日终 MRR 重放，得到每天日终后的工位上限。 */
function seatCapAfter(history: readonly DailySnapshot[]): number {
  let cap: number = STAFFING.startingSeats;
  for (const day of history) cap = STAFFING.seatTiers.find((tier) => day.mrr >= tier.mrr && cap < tier.seats)?.seats ?? cap;
  return cap;
}

function unlockMrr(index: number): number {
  return Math.min(...STAFFING.seatTiers.filter((tier) => tier.seats > index).map((tier) => tier.mrr));
}

function alarmOf({ state, derived }: StudioInput): Alarm | null {
  const crisis = state.crisis.lastDay === state.day ? state.crisis.seen.at(-1) : undefined;
  if (crisis) return { reason: 'crisis', crisis, runwayDays: derived.runwayDays };
  if (derived.runwayDays !== null && derived.runwayDays <= ALARM_RUNWAY_DAYS) return { reason: 'runway', runwayDays: derived.runwayDays };
  return null;
}

function celebrationOf(history: readonly DailySnapshot[]): Celebration | null {
  const last = history.at(-1);
  if (!last) return null;
  const before = history.slice(0, -1);
  const seatCap = seatCapAfter(history);
  if (seatCap > seatCapAfter(before)) return { reason: 'seatUnlock', seatCap };
  if (last.mrr >= CELEBRATE_MRR && before.every((day) => day.mrr < CELEBRATE_MRR)) return { reason: 'mrr', mrr: last.mrr };
  return null;
}

export function studioView(input: StudioInput): StudioView {
  const { state, decision, texts } = input;
  const { seats, joinedAt, departures } = seatsFromLog(state.log);
  const lastDayEnd = state.log.findLast((entry) => entry.type === 'endDay')?.seq ?? -1;
  const recent = (seq: number) => seq > lastDayEnd;
  const alarm = alarmOf(input);
  const celebration = celebrationOf(state.history);
  const chemistry = chemistryPairs(state);
  const conflict = (a: StaffId, b: StaffId) => chemistry.some((pair) => pair.kind === 'conflict' && ((pair.a === a && pair.b === b) || (pair.a === b && pair.b === a)));

  const options = decision?.options ?? [];
  const speakers = options.flatMap((option) => (option.speaker === null ? [] : [{ staffId: option.speaker, option: option.id }]));
  const debates = speakers.flatMap((a, index) => speakers.slice(index + 1).map((b) => ({ a: a.staffId, b: b.staffId, conflict: conflict(a.staffId, b.staffId) })));

  const seatOf = (index: number): Seat => {
    const locked = index >= state.seatCap;
    const base: Seat = { index, locked, unlockMrr: locked ? unlockMrr(index) : null, staffId: null, state: null, mood: null, low: false, waitingSince: null, argument: null, lastLeft: null };
    const departure = departures[index] ?? null;
    const lastLeft = departure && { staffId: departure.staffId, day: departure.day };
    const staffId = seats[index] ?? null;
    const employee = staffId === null ? undefined : state.staff.find((item) => item.profile.id === staffId);
    if (!employee) return departure && recent(departure.seq) ? { ...base, staffId: departure.staffId, state: 'leaving', lastLeft } : { ...base, lastLeft };

    const id = employee.profile.id;
    const pending = texts.filter((entry) => entry.agentId === id && entry.status === 'pending' && entry.requestedAt).map((entry) => entry.requestedAt!);
    const waitingSince = pending.length ? pending.reduce((a, b) => (a < b ? a : b)) : null;
    const own = speakers.find((speaker) => speaker.staffId === id);
    const argument = own ? { option: own.option, against: rivalsOf(options, id).map((other) => ({ ...other, conflict: conflict(id, other.staffId) })) } : null;
    const joined = joinedAt.get(id) ?? -1;
    const low = employee.mood < MOOD.warningBelow;
    // 按优先级取第一个成立的状态（见文件头）；开局 2 人不算入职。
    const candidates: [StudioState, boolean][] = [
      ['offline', employee.offline],
      ['joining', recent(joined) && joined >= STAFFING.startingSeats],
      ['thinking', waitingSince !== null],
      ['arguing', argument !== null],
      ['alarm', alarm !== null],
      ['celebrating', celebration !== null],
      ['low', low],
    ];
    const seatState = candidates.find(([, on]) => on)?.[0] ?? 'working';
    return { ...base, staffId: id, state: seatState, mood: employee.mood, low, waitingSince, argument, lastLeft };
  };

  return { seats: Array.from({ length: SEAT_COUNT }, (_, index) => seatOf(index)), alarm, celebration, debates, chemistry };
}
