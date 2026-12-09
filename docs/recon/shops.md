# Разведка магазинов для парсеров

Версия от 29.10.2026. Для Аниканова (парсеры, спринты 1–3). Решение Гордеева 29.10: **пять магазинов включены с самого начала**, Авито шестой источник (через userscript, к `shop` не относится).

Как проверяли: немецкий дата-центр (VPN ноута Гордеева, FirstByte, Франкфурт), curl с браузерным User-Agent и `Accept-Language: ru`, пауза 5–7 с, без JS. Защиту от ботов не обходим: если магазин отдаёт заглушку, его не берём (так отпали Ситилинк, DNS, ОНЛАЙН ТРЕЙД, Ozon, WB, Яндекс Маркет). ✅ = видели в ответе, ❔ = не проверяли или не нашли.

Сохранённые страницы для тестов парсеров лежат в `shops-fixtures/<магазин>/` (категория и карточка). Парсер тестируется на них без сети.

## Сводка

| | Регард | CompDay | KNS | XCOM-shop | НИКС |
|---|---|---|---|---|---|
| Порядок парсера | №1, спринт 1 | №2, спринт 1 | №3, спринт 2 | №4, спринт 2 | №5, спринт 3 |
| Где данные | JSON `__NEXT_DATA__` + schema.org Offer | HTML, `id="catPrice…"`; schema.org Product без цены | HTML + microdata `itemprop` | HTML + JSON-LD Offer + `itemprop` | HTML + microdata `itemprop` |
| Цена на карточке | ✅ `offers.price` | ✅ «Цена со скидкой: 19 790 руб» | ✅ `itemprop="price" content="4698"` | ✅ `"price":4186` | ✅ `itemprop="price" content="5072"` |
| Цена в категории | ✅ 24 Offer на страницу | ✅ 107 цен `catPrice<id>` | ✅ | ✅ | ✅ (`&nbsp;` внутри чисел) |
| Наличие | ✅ `schema.org/InStock` | ✅ на карточке «Товар доступен: <strong>Сегодня</strong>» (или «Завтра»), в сыром HTML через переносы строк; в категории только товары в продаже (фильтр «Наличие»: Сегодня/Завтра, у всех 107 и 249 товаров кнопка «Купить»). Без наличия, по словам Гордеева, пишется «нет в наличии» без счётчика ❔ (мне такой товар не попался) | ✅ `itemprop="availability"` + «В наличии на складе» | ✅ `InStock` + «Количество на складах: 21–100» | ✅ `itemprop="availability"`; в списке категории дата поступления («03.11») |
| Характеристики | ✅ массив `characteristics` (name/value) | ✅ таблица на карточке + строка в `description` JSON-LD | ✅ строка в категории и таблица на карточке | ✅ таблица на карточке + строка в категории | ✅ таблица на карточке, строка в категории |
| Кодировка | UTF-8 | UTF-8 | UTF-8 | UTF-8 | **cp1251** |
| robots.txt | ничего не запрещает | **`Disallow: /search`** | каталог не запрещён | каталог не запрещён | запрещены только корзина, сравнение, `*.txt` |
| Особенности | Next.js, страница 180–200 КБ | весь раздел в одном HTML, страницы переключает JS | две цены: обычная и «клубная», брать `itemprop` | на странице подключена Яндекс SmartCaptcha ❔ (не мешала) | цены зависят от выбранного города ❔ (по умолчанию Москва) |

## Адреса категорий по 8 слотам

Слоты как в `slot_kind` из `schema.sql`. Все адреса взяты из меню главных страниц ✅. Открывали только отмеченные «открыто».

| Слот | Регард | CompDay | KNS | XCOM-shop | НИКС |
|---|---|---|---|---|---|
| cpu | `/catalog/1001/processory` (открыто) | `/komplektuyuszie/protsessory/` (открыто) | `/catalog/komplektuyuschie/protsessory/` (открыто) | `/catalog/komplektyyuschie_dlya_pk_i_noytbykov/protsessory/` | `/price/price_list.html?section=cpu_all` |
| gpu | `/catalog/1013/videokarty` | `/komplektuyuszie/videokarty/` | `/catalog/komplektuyuschie/videokarty/` | `…/videokarty/` (открыто) | `?section=video_cards_all` (открыто, подраздел `&sch_id=…`) |
| motherboard | `/catalog/1000/materinskie-platy` | `/komplektuyuszie/materinskie-platy/` | `/catalog/komplektuyuschie/materinskie-platy/` | `…/materinskie_platy/` | `?section=motherboards_all` |
| ram | `/catalog/1010/operativnaya-pamyat` | `/komplektuyuszie/moduli-pamyati/` | `/catalog/komplektuyuschie/pamyat/` | `…/operativnaya_pamyat/` | `?section=memory_modules_all` |
| storage | `/catalog/1015/nakopiteli-ssd` | `/komplektuyuszie/ssd-nakopiteli/` | `/catalog/komplektuyuschie/ssd/` | `…/ssd_nakopiteli/` | `?section=ssd_all` |
| psu | `/catalog/1225/bloki-pitaniya` | `/komplektuyuszie/bloki-pitaniya/` | `/catalog/komplektuyuschie/bloki-pitaniya/` | `…/bloki_pitaniya_dlya_pk/` | `?section=power_supplies_all` |
| case | `/catalog/1032/korpusa` | `/komplektuyuszie/korpusa/` | `/catalog/komplektuyuschie/korpusa/` | `…/korpysa/` | `?section=cases_all` |
| cooler | `/catalog/5162/kulery-dlya-processorov` | `/komplektuyuszie/sistemy-ohlazhdeniya/Kulery_dlya_processorov/` ✅ | `/catalog/kuler-dlya-processora/` ✅ (в строке товара «поддерживаемый сокет: 1700, AM4, AM5…») | `…/ohlazhdenie_kompyutera/vozdyshnye_kylery_dlya_protsessorov/` ✅ (СЖО отдельно: `…/sistemy_zhidkostnogo_ohlazhdeniya/`) | отдельного раздела нет: `?section=coolers_fans_all` вместе с вентиляторами; есть метки по сокету `&tag=kulery-pod-socket-am5`, `-1700`, `-1200` ✅ |

`…` у XCOM = `/catalog/komplektyyuschie_dlya_pk_i_noytbykov`. У НИКС все адреса начинаются с `/price/price_list.html`.

## Постраничность и карточки

| | Следующая страница | Адрес карточки | external_id |
|---|---|---|---|
| Регард | `?page=2` ✅ | `/product/<id>/<slug>` | число из пути (`500482`) |
| CompDay | не нужна ✅: весь раздел в одном HTML (процессоры 107 из 107, видеокарты 249 из 249), кнопки «1 2 3…» и «Показывать 15/30/60/Все» переключают уже загруженное через JS (`#page-2`) | `/komplektuyuszie/<категория>/<id>.htm` | число из пути (`542962`), на карточке «КОД ТОВАРА» |
| KNS | `/<категория>/page2/` ✅ (есть в сыром HTML), 30 товаров на странице | `/product/<slug>/` | slug; на карточке «Код товара: 638150» |
| XCOM-shop | `?catalog=page-2` ✅ | `/<slug>_<id>.html` | число в конце (`1111306`), на карточке «Код товара» |
| НИКС | ✅ сырая страница раздела отдаёт только часть (процессоры: ~50 товаров в HTML, в браузере 405). Полный список сайт подгружает одним POST `/scripts/action.php/FastSearch/goods`: JSON с HTML-таблицей (название, сокет, частота, ядра, TDP, наличие, цена от/до). Варианты: подразделы `&sch_id=…` (меньше товаров, сырой HTML) или этот запрос ❔ (параметры не разбирали, внутренний API сайта) | `/autocatalog/<бренд>/<slug>_<id>.html` | число в конце (`665340`) |

## Поля для совместимости (`libs/compat`)

| Поле в `model.specs` | Где видели | ❔ |
|---|---|---|
| `socket` | KNS в строке категории «Socket AM4»; CompDay «сокет LGA 1851»; Регард в `characteristics` ❔ (видели на видеокарте, процессор не открывали) | названия разнятся: `AM4` / `Socket AM4` / `LGA 1851`, нормализовать в `libs/catalog` |
| `memory_type` | Регард «Тип памяти: GDDR7» (видеокарта); CompDay «4xDDR5»; XCOM «Тип памяти DDR3» | у платы и памяти брать DDR4/DDR5 |
| `form_factor` | CompDay «Форм-фактор ATX» (плата); корпус Регард «Форм-фактор: ATX, mATX, Mini-ITX» ✅; корпус KNS «Форм-фактор материнской платы: mATX, Mini-ITX» ✅ | у корпуса это список поддерживаемых |
| `tdp_w` | KNS «Тепловыделение 65 Вт»; НИКС колонка TDP в списке | ❔ у остальных |
| `psu_w` | БП Регард «Мощность: 750», «Сертификат 80 PLUS», «Количество разъёмов 6+2-pin PCI-E: 4», «4+4-pin CPU: 2» ✅ | |
| `gpu_max_length_mm`, `cooler_max_height_mm` (корпус) | корпус Регард «Максимальная длина видеокарты: 280 мм», «Максимальная высота кулера: 165 мм» ✅ | **у корпуса KNS этих полей нет** (только форм-фактор, БП, габариты) |
| `cooler_sockets` | KNS в строке кулера «поддерживаемый сокет: 1150, 1151, 1700, AM4, AM5» ✅ | |

**Решение Гордеева 29.10: характеристики берём из Регарда.** У него они полнее всего (JSON со всеми полями, включая габариты корпуса). `model.specs` заполняется из Регарда, остальные четыре магазина сопоставляются с моделью по названию и коду производителя и дают только цену и наличие. Если модели нет в Регарде, берём, что есть у других, а недостающие поля совместимости помечаем «не проверено» вместо ошибки.

## Общий интерфейс парсера (предложение, решает Аниканов)

Это контракт Python-модулей, не экран. Один модуль на магазин в `apps/worker/shops/<code>.py`, код совпадает с `shop.code` (`regard`, `compday`, `kns`, `xcom`, `nix`).

```python
class ShopParser(Protocol):
    code: str                                   # 'regard'
    def category_url(self, slot: SlotKind, page: int) -> str | None: ...
    def parse_category(self, html: str) -> list[OfferStub]: ...   # url, external_id, title, price, in_stock
    def parse_offer(self, html: str) -> Offer: ...                # + specs: dict[str, str], сырые пары «название: значение»
```

- Парсер получает готовый HTML и не ходит в сеть сам. Скачивает общий HTTP-клиент worker: один User-Agent, пауза `setting.shop_request_pause_s` между запросами к одному магазину, не больше одного запроса одновременно на магазин, повтор при 5xx, остановка при 403/429 или заглушке. Так парсер тестируется на `shops-fixtures/` без сети.
- `specs` возвращаются сырыми, в `model.specs` их приводит `libs/catalog` (одно место для всех магазинов).
- Запись в БД вне парсера: `shop_offer` обновляется, `shop_price_history` пишется только при изменении цены или наличия; `fail_count` растёт при неудаче (метрика «успешных обновлений»).
- Тест на каждый парсер: на фикстуре категории не меньше N товаров с ценой > 0, на фикстуре карточки цена, название и хотя бы одна характеристика.

## Не проверено ❔

- Ситилинк с российского IP (команда в хендоффе). Ничего не меняет: пяти магазинов хватает.
- Как часто можно опрашивать без блокировки. Начинаем с паузы 7 с и опроса одной модели раз в 6 ч (`setting.shop_poll_hours`).
- Как выглядит «нет в наличии» у CompDay в HTML (товара без наличия не нашёл).
- Параметры запроса НИКС `FastSearch/goods` и можно ли им пользоваться; иначе подразделы `sch_id`.
- Есть ли длина видеокарты и высота кулера у корпусов CompDay, XCOM и НИКС (у KNS на одном корпусе нет).
- Условия использования сайтов (пользовательские соглашения) не читали.
