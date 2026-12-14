/** 分享页 /r/:id（PRD 14.3）：SPA 加本地化社交卡片，见 _lib/leaderboard.ts 的 sharePage。 */
import { sharePage } from '../_lib/leaderboard.ts';
import type { PagesContext } from '../_lib/types.ts';

export const onRequestGet = ({ request, env, params }: PagesContext): Promise<Response> => sharePage(request, env, String(params.id));
