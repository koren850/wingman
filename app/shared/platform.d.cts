declare const platform: {
  appPath(current: string | undefined, platform?: string): string;
  trayIcon(brand: string, platform?: string): { file: string; template: boolean };
  globalKey(accel: string, platform?: string): string;
  keyText(text: string, platform?: string): string;
};
export = platform;
