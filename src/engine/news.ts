// The league news feed: newest first, capped at CONFIG.league.newsMax items.
import { CONFIG } from './config/balance';
import type { League, NewsItem } from './types';

export function addNews(l: League, text: string, kind: NewsItem['kind'], icon?: string): void {
  l.news.unshift({ season: l.season, week: l.week, text, kind, icon });
  if (l.news.length > CONFIG.league.newsMax) l.news.length = CONFIG.league.newsMax;
}
