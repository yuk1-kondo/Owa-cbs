import { chooseTheme, resolveTheme } from './theme';

let deviceIsDark = false;
beforeEach(() => {
  localStorage.clear();
  window.matchMedia = (() => ({ matches: deviceIsDark })) as unknown as typeof window.matchMedia;
});

test('選んでいなければ端末の設定に従う', () => {
  deviceIsDark = false;
  expect(resolveTheme()).toBe('light');
  deviceIsDark = true;
  expect(resolveTheme()).toBe('dark');
});

test('手動の選択は端末の設定より優先し、端末と同じに戻すと追従に戻る', () => {
  deviceIsDark = false;
  chooseTheme('dark');
  expect(resolveTheme()).toBe('dark');
  expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

  chooseTheme('light');
  deviceIsDark = true;
  expect(resolveTheme()).toBe('dark');
});
