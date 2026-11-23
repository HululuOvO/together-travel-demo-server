/*
 * 预留扩展接口：机票预订 & 航班到达提醒（Flight Booking & Arrival Reminder Hooks）
 *
 * 后续接入真实机票平台或消息提醒服务时，只需在页面加载后调用：
 *   window.TogetherTravelHooks.registerFlightProvider({
 *     async bookFlight({ member, direction, flight, destination }) { ... }
 *   });
 *   window.TogetherTravelHooks.registerArrivalReminder({
 *     async schedule({ member, flight, destination, arriveAt }) { ... }
 *   });
 */

const state = {
  flightProvider: null,
  reminderProvider: null,
  reminders: []
};

export const TogetherTravelHooks = {
  /** 注入真实机票预订服务 */
  registerFlightProvider(provider) {
    state.flightProvider = provider;
  },

  /** 注入真实到达/行程提醒服务（微信通知、短信、推送等） */
  registerArrivalReminder(provider) {
    state.reminderProvider = provider;
  },

  /** 获取当前已设置的提醒列表 */
  listReminders() {
    return [...state.reminders];
  },

  /** 触发机票预订接口（未接入真实服务时返回预留状态） */
  async bookFlight(payload) {
    if (state.flightProvider?.bookFlight) {
      return state.flightProvider.bookFlight(payload);
    }
    return {
      ok: false,
      mode: 'placeholder',
      message: '机票预订接口已预留，接入机票服务后即可直接下单',
      payload
    };
  },

  /** 设置航班到达 / 出发提醒（未接入外部推送时使用浏览器本地记录） */
  async scheduleArrivalReminder(payload) {
    const record = {
      id: `rem-${Date.now()}`,
      createdAt: Date.now(),
      ...payload
    };
    state.reminders.push(record);

    if (state.reminderProvider?.schedule) {
      return state.reminderProvider.schedule(record);
    }

    return {
      ok: true,
      mode: 'local',
      record,
      message: `已为「${payload.label || '本次航班'}」开启到达提醒（提醒接口已预留）`
    };
  }
};

if (typeof window !== 'undefined') {
  window.TogetherTravelHooks = TogetherTravelHooks;
}
