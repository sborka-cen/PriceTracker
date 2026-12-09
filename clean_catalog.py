"""Исправление ранее импортированных заголовков в одной транзакции."""
from collections import defaultdict
from psycopg import sql
from catalog_names import display_name, identity, is_section
from database import conn


def merge(db, source, target):
    for table in ("build_slot", "listing", "listing_correction", "notification_rule", "notification"):
        db.execute(sql.SQL("UPDATE {} SET model_id=%s WHERE model_id=%s").format(sql.Identifier(table)), (target, source))
    for offer in db.execute("SELECT * FROM shop_offer WHERE model_id=%s", (source,)).fetchall():
        old = offer["id"]
        other = db.execute("SELECT id FROM shop_offer WHERE model_id=%s AND shop_id=%s", (target, offer["shop_id"])).fetchone()
        if other:
            db.execute("INSERT INTO shop_price_history SELECT %s,observed_at,price,in_stock FROM shop_price_history WHERE offer_id=%s ON CONFLICT DO NOTHING", (other["id"], old))
        else:
            db.execute("UPDATE shop_offer SET model_id=%s,url=%s WHERE id=%s", (target, offer["url"].split("#")[0].removesuffix("/reviews"), old))
    db.execute("""INSERT INTO model_price_daily SELECT %s,city_id,day,new_min,used_median,used_min,used_max,used_count
        FROM model_price_daily WHERE model_id=%s ON CONFLICT(model_id,city_id,day) DO UPDATE SET
        new_min=least(model_price_daily.new_min,excluded.new_min)""", (target, source))
    db.execute("DELETE FROM model WHERE id=%s", (source,))


def clean():
    with conn() as db:
        db.execute("LOCK TABLE model IN SHARE ROW EXCLUSIVE MODE")
        rows = db.execute("SELECT id,slot,name,aliases FROM model ORDER BY id").fetchall()
        groups = defaultdict(list)
        for row in rows:
            name = display_name(row["slot"], row["name"])
            groups[row["slot"], identity(name)].append((row, name))
        for (_, norm), group in groups.items():
            group.sort(key=lambda item: (is_section("", item[0]["name"]), len(item[0]["name"]), item[0]["id"]))
            main, name = group[0]
            aliases = set(main["aliases"])
            for row, _ in group:
                aliases.update([row["name"], *row["aliases"]])
                if row["id"] != main["id"]:
                    merge(db, row["id"], main["id"])
            db.execute("UPDATE model SET name=%s,norm_name=%s,aliases=%s WHERE id=%s", (name, norm, sorted(aliases), main["id"]))
        print(len(rows), "->", len(groups))


if __name__ == "__main__":
    clean()
