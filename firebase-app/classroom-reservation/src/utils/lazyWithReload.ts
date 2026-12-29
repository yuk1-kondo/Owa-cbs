import { ComponentType, lazy } from 'react';

const RELOADED_AT_KEY = 'chunkReloadedAt';
const RELOAD_INTERVAL_MS = 60 * 1000;

function isChunkLoadError(error: unknown): boolean {
  const e = error as { name?: string; code?: string } | undefined;
  return e?.name === 'ChunkLoadError' || e?.code === 'CSS_CHUNK_LOAD_FAILED';
}

/** 直近に試していなければ再読み込みする。再読み込みを始めたら true */
function reloadOnce(): boolean {
  if (!navigator.onLine) return false;
  try {
    const last = Number(sessionStorage.getItem(RELOADED_AT_KEY) || 0);
    if (Date.now() - last < RELOAD_INTERVAL_MS) return false;
    sessionStorage.setItem(RELOADED_AT_KEY, String(Date.now()));
  } catch {
    // 記録できないと再読み込みを繰り返すおそれがあるため何もしない
    return false;
  }
  window.location.reload();
  return true;
}

/**
 * React.lazy に、更新直後の備えを足したもの。
 * 古い画面を開いたまま新しい版が公開されると旧ファイルが無くなって読み込めないため、1 回だけ自動で再読み込みする。
 */
export function lazyWithReload<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() =>
    load().catch(error => {
      if (isChunkLoadError(error) && reloadOnce()) return new Promise<never>(() => {});
      throw error;
    })
  );
}
