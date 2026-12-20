// ipc-weather.mjs —— 天气 IPC 注册。
export function registerWeatherIpc({ ipcMain, weather }) {
  ipcMain.handle('weather:get', () => weather.getState());
  ipcMain.handle('weather:refresh', () => weather.refresh());
  ipcMain.handle('weather:geocode', (_e, payload) => weather.geocode(payload && payload.city));
}
