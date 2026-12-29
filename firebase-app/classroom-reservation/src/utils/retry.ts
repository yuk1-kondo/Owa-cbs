/** 失敗したら少し待って 1 回だけやり直す（回線の瞬断・認証直後の拒否への備え） */
export async function retryOnce<T>(run: () => Promise<T>, delayMs = 400): Promise<T> {
  try {
    return await run();
  } catch {
    await new Promise(resolve => setTimeout(resolve, delayMs));
    return run();
  }
}
