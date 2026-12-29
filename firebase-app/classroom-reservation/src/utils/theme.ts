// 配色（ライト / ダーク）。最初の値は public/index.html のスクリプトが <html data-theme> に入れる。
export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'theme';
const THEME_COLOR: Record<Theme, string> = { light: '#2563a6', dark: '#1a222c' };

const deviceQuery = () => window.matchMedia('(prefers-color-scheme: dark)');
const deviceTheme = (): Theme => (deviceQuery().matches ? 'dark' : 'light');

function savedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function apply(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
}

export function resolveTheme(): Theme {
  return savedTheme() ?? deviceTheme();
}

/** 手動で切り替える。端末の設定と同じになったら保存を消し、以後は端末の設定に従う */
export function chooseTheme(theme: Theme): void {
  try {
    if (theme === deviceTheme()) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // 保存できない環境では、この画面を開いている間だけ切り替わる
  }
  apply(theme);
}

/** 端末の設定変更と、別タブでの切り替えに追従する */
export function watchTheme(onChange: (theme: Theme) => void): () => void {
  const update = () => {
    const theme = resolveTheme();
    apply(theme);
    onChange(theme);
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) update();
  };
  const query = deviceQuery();
  update();
  query.addEventListener('change', update);
  window.addEventListener('storage', onStorage);
  return () => {
    query.removeEventListener('change', update);
    window.removeEventListener('storage', onStorage);
  };
}
