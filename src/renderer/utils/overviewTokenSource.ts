export const shouldUseAccountTokens = (
  localTokens: number | undefined,
  accountTokens: number | undefined
): accountTokens is number => (localTokens ?? 0) === 0 && accountTokens !== undefined;
