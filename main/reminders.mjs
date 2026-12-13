// 主进程提醒逻辑：每天一次日终提醒，纯判定 + 依赖注入的工厂，无 Electron 直接依赖。
import { computeTodayStatus, shouldSendDailyNudge, dateKey } from '../src/engagement.mjs';

export function createReminders({ isReady, getSettings, getTasks, getLogs, notifyDaily, persistSettings, markUsage, now }) {
  const clock = now || (() => new Date());
  return {
    check() {
      if (!isReady()) return;
      const current = clock();
      const today = dateKey(current);
      const settings = getSettings();
      const last = settings.lastReminded || (settings.lastReminded = {});
      const status = computeTodayStatus(getTasks(), (getLogs() || {})[today], today);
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
          let fresh = last;
          if (latest && typeof latest === 'object') {
            fresh = latest.lastReminded && typeof latest.lastReminded === 'object'
              ? latest.lastReminded
              : (latest.lastReminded = {});
          }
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
