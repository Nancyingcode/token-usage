export interface AccountTokenActivityDay {
  date: string;
  tokens: number;
}

export interface AccountTokenActivity {
  lifetimeTokens: number | null;
  days: AccountTokenActivityDay[];
}
