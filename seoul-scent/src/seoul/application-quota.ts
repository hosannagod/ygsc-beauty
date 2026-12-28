import type { DB } from './workflow.js';
export function applicationQuota(db: DB, userId: number, tier: number) {
  const limit = [5, 10, 20, null][tier] ?? (tier === 3 ? null : 5);
  const { used } = db.prepare(`SELECT COUNT(*) AS used FROM applications a JOIN campaigns c ON c.id=a.campaign_id
    WHERE a.influencer_id=? AND c.deleted_at=0 AND c.is_draft=0 AND c.status!='completed' AND c.application_quota_exempt=0
      AND a.status NOT IN ('rejected','completed','no_show','final_submitted') AND trim(a.final_url)=''
      AND NOT (a.status='applied' AND c.selection_finalized_at>0)`).get(userId) as {used:number};
  return {limit, used, remaining:limit === null ? null : Math.max(0, limit-used)};
}
