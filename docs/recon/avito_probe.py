"""Проба Авито: проходит ли браузероподобный клиент антибот «проверка безопасности».

Запуск (без VPN, с российского IP):
    py -3 -m pip install --user curl_cffi
    py -3 avito_probe.py

Что делает: одна сессия curl_cffi с TLS-отпечатком Chrome и общими cookie.
Сначала открывает главную (как человек), потом по очереди поисковые выдачи
раз в 6–9 секунд. Каждый ответ сохраняет в отдельный файл и печатает строку
итога. Ничего не отправляет, кроме обычных GET-запросов к avito.ru и ipinfo.io.
"""

import json
import random
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

try:
    from curl_cffi import requests
except ImportError:
    sys.exit("Нет curl_cffi. Установите: py -3 -m pip install --user curl_cffi")

URLS = [
    "https://www.avito.ru/",
    "https://www.avito.ru/moskva/tovary_dlya_kompyutera/komplektuyuschie/videokarty?q=rtx+4070",
    "https://www.avito.ru/moskva/tovary_dlya_kompyutera/komplektuyuschie/protsessory?q=ryzen+7+7800x3d",
    "https://www.avito.ru/moskva/tovary_dlya_kompyutera/komplektuyuschie/videokarty?q=rtx+3060",
    "https://www.avito.ru/moskva/tovary_dlya_kompyutera/komplektuyuschie/operativnaya_pamyat?q=ddr5+32gb",
    "https://www.avito.ru/moskva/tovary_dlya_kompyutera/komplektuyuschie/videokarty?q=rtx+4070",
]

BLOCK_MARKERS = {
    "ip": "проблема с IP",
    "check": "проверка безопасности",
}


def utc_now():
    return datetime.now(timezone.utc).strftime("%H:%M:%S")


def summarize(html):
    title = re.search(r"<title[^>]*>([^<]*)", html)
    title = title.group(1).strip() if title else ""
    block = next((k for k, m in BLOCK_MARKERS.items() if m in title), "")
    items = len(re.findall(r'data-marker="item"', html))
    prices = len(re.findall(r'itemprop="price"', html))
    # Авито кладёт данные выдачи в JSON внутри страницы; ищем признаки
    has_state = "__initialData__" in html or "window.__preloadedState__" in html
    return title, block, items, prices, has_state


def main():
    out = Path.home() / "AppData" / "Local" / "Temp" / "avito_probe" / datetime.now().strftime("%Y%m%d-%H%M%S")
    out.mkdir(parents=True, exist_ok=True)

    s = requests.Session(impersonate="chrome")
    s.headers.update({"Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8"})

    ip = s.get("https://ipinfo.io/json", timeout=10).json()
    print(f"IP: {ip.get('ip')} {ip.get('country')} {ip.get('org')}")
    if ip.get("country") != "RU":
        print("ВНИМАНИЕ: IP не российский, похоже, включён VPN. Результат будет не про домашний IP.")

    rows = []
    for i, url in enumerate(URLS, 1):
        try:
            r = s.get(url, timeout=25)
            html = r.text
            code, size = r.status_code, len(r.content)
        except Exception as e:  # сеть, таймаут
            html, code, size = "", f"ERR {type(e).__name__}", 0
        (out / f"{i:02d}.html").write_text(html, encoding="utf-8")
        title, block, items, prices, has_state = summarize(html)
        row = dict(t=utc_now(), n=i, code=code, size=size, block=block,
                   items=items, prices=prices, state=has_state,
                   cookies=len(s.cookies), title=title[:60], url=url)
        rows.append(row)
        print(f"{row['t']} #{i} {code} {size // 1024}KB block={block or '-'} "
              f"items={items} prices={prices} state={has_state} cookies={row['cookies']} | {title[:60]}")
        if i < len(URLS):
            time.sleep(random.uniform(6, 9))

    (out / "summary.json").write_text(json.dumps(dict(ip=ip, rows=rows), ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nФайлы: {out}")


if __name__ == "__main__":
    main()
