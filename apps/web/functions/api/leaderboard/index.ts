/** GET 前 100 名、POST 提交一局（contracts/README.md「全球盈利排行榜」）。 */
import { submit, top } from '../../_lib/leaderboard.ts';
import type { PagesContext } from '../../_lib/types.ts';

export const onRequestGet = ({ env }: PagesContext): Promise<Response> => top(env);
export const onRequestPost = ({ request, env }: PagesContext): Promise<Response> => submit(request, env);
