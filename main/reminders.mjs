// 主进程提醒逻辑：每天一次日终提醒 + 晨间无任务提醒，纯判定 + 依赖注入的工厂，无 Electron 直接依赖。
import {
  computeTodayStatus, shouldSendDailyNudge, dateKey, hasTodayWork, shouldSendMorningReminder
} from '../src/engagement.mjs';
import { createHolidayCalendar } from '../src/holidays.mjs';

function lastRemindedOf(settings) {
  if (!settings || typeof settings !== 'object') return {};
  if (!settings.lastReminded || typeof settings.lastReminded !== 'object' || Array.isArray(settings.lastReminded)) {
    settings.lastReminded = {};
  }
  return settings.lastReminded;
}

export function createReminders({ isReady, getSettings, getTasks, getLogs, notifyDaily, notifyMorning, persistSettings, markUsage, now }) {
  const clock = now || (() => new Date());
  return {
    check() {
      if (!isReady()) return;
      const current = clock();
      const today = dateKey(current);
      const settings = getSettings();
      // 节假日/调休：休息日晨间、日终与 snooze 一律跳过，且不写 lastReminded
      if (createHolidayCalendar(settings.holidays).isHoliday(today)) return;
      const last = lastRemindedOf(settings);
      const tasks = getTasks();
      const logs = getLogs() || {};

      const morning = shouldSendMorningReminder({
        now: current,
        lastReminded: last,
        hasTodayWork: hasTodayWork(tasks, today),
        enabled: settings.morningReminder !== false
      });
      if (morning.handled) {
        if (!morning.send) {
          last.morningDate = today;
          persistSettings();
        } else if (notifyMorning && notifyMorning()) {
          last.morningDate = today;
          persistSettings();
        }
      }

      const status = computeTodayStatus(tasks, logs[today], today);
      const decision = shouldSendDailyNudge({ now: current, lastReminded: last, status });
      if (!decision.send) return;
      const sent = notifyDaily({
        kind: decision.kind,
        status: status,
        onSnooze: function (minutes) {
          let m = Number(minutes);
          if (!Number.isFinite(m)) m = 30;
          m = Math.min(120, Math.max(1, Math.round(m)));
          // 点击可能发生在 settings 被整份替换（恢复/IPC）之后：重读当前对象，避免写到旧引用上
          const latest = getSettings();
          const fresh = latest && typeof latest === 'object' ? lastRemindedOf(latest) : last;
          fresh.snoozeUntil = new Date(current.getTime() + m * 60000).toISOString();
          if (markUsage) markUsage('nudge-snooze');
          persistSettings();
        }
      });
      if (!sent) return;
      last.nudgeDate = today;
      last.snoozeUntil = '';
      last.nudgeCount = decision.kind === 'primary' ? 1 : (Number(last.nudgeCount) || 0) + 1;
      if (markUsage) markUsage('nudge-sent');
      persistSettings();
    }
  };
}
