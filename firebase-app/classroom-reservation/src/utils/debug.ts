/** 開発時だけ出力するログ。本番では利用者のコンソールに予約内容や利用者情報を残さない。 */
export const debug: (...args: unknown[]) => void =
  process.env.NODE_ENV === 'development' ? (...args) => console.log(...args) : () => {};
