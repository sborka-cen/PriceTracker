"""Обслуживание ограниченного окна наблюдений и уведомлений."""
from psycopg.types.json import Jsonb

def maintain(db):
    rows=db.execute("""select b.user_id,ss.search_id,min(ss.label) label,
        array_agg(distinct r.id) filter(where r.to_telegram) telegram_rule_ids
        from build_slot_search ss join build b on b.id=ss.build_id
        join build_slot bs on bs.build_id=ss.build_id and bs.slot=ss.slot
        join avito_search s on s.id=ss.search_id
        join notification_rule r on r.user_id=b.user_id and r.kind='search_stale' and r.is_enabled
        where coalesce(s.last_synced_at,s.created_at)<now()-interval '6 hours'
        and (r.build_id is null or r.build_id=b.id)
        and (r.model_id is null or r.model_id=bs.model_id) and r.listing_id is null
        and not exists(select 1 from notification n where n.search_id=s.id and n.user_id=b.user_id
            and n.kind='search_stale' and n.created_at>=current_date)
        group by b.user_id,ss.search_id""").fetchall()
    for row in rows:
        db.execute("insert into notification(user_id,kind,text,search_id,payload) values(%s,'search_stale',%s,%s,%s)",
                   (row['user_id'],'Пора обновить поиск: '+row['label'],row['search_id'],Jsonb({'telegram_rule_ids':row['telegram_rule_ids'] or []})))
    db.execute("delete from notification where created_at<now()-interval '90 days'")
    db.execute("delete from user_session where expires_at<now()")
    db.execute("""delete from app_user u where u.email is null and not exists
        (select 1 from user_session s where s.user_id=u.id)""")
    db.execute("delete from telegram_link_code where expires_at<now()")
    db.execute("update listing set status='stale' where status='active' and last_seen_at<now()-interval '14 days'")
    db.execute("""delete from avito_search s where coalesce(s.last_synced_at,s.created_at)<now()-interval '21 days' and not exists(select 1 from build_slot_search ss where ss.search_id=s.id)""")
    db.execute("""delete from listing l where last_seen_at<now()-interval '21 days' and not exists(select 1 from tracked_listing t where t.listing_id=l.id) and not exists(select 1 from listing_in_search ls join build_slot_search bs on bs.search_id=ls.search_id where ls.listing_id=l.id)""")
def below_market(db,mid):
    from pricing import model
    median=model(db,mid)['used_median']
    if not median:return
    rows=db.execute("""select b.user_id,l.id,l.title,l.price,
        array_agg(distinct r.id) filter(where r.to_telegram) telegram_rule_ids
        from build b join build_slot bs on bs.build_id=b.id
        join notification_rule r on r.user_id=b.user_id and r.kind='below_median' and r.is_enabled
        join listing l on l.model_id=bs.model_id
        where bs.model_id=%s and l.status='active' and l.city_id=1 and not l.reserved
        and l.price <= %s*(1-coalesce(r.threshold_pct,15)/100)
        and (r.build_id is null or r.build_id=b.id)
        and (r.model_id is null or r.model_id=bs.model_id) and (r.listing_id is null or r.listing_id=l.id)
        and not exists(select 1 from notification n where n.user_id=b.user_id and n.listing_id=l.id
            and n.kind='below_median' and (n.payload->>'price')::int=l.price)
        group by b.user_id,l.id""",(mid,median)).fetchall()
    for row in rows:
        data=Jsonb({'price':row['price'],'telegram_rule_ids':row['telegram_rule_ids'] or []})
        db.execute("insert into notification(user_id,kind,text,model_id,listing_id,payload) values(%s,'below_median',%s,%s,%s,%s)",
                   (row['user_id'],row['title']+': ниже медианы, '+str(row['price'])+' ₽',mid,row['id'],data))
