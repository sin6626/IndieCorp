/** GET 单条记录和它的名次：分享页 /r/:id（N31）读同一份数据。 */
import { entry } from '../../_lib/leaderboard.ts';
import type { PagesContext } from '../../_lib/types.ts';

export const onRequestGet = ({ env, params }: PagesContext): Promise<Response> => entry(env, String(params.id));
