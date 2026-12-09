"""Названия для каталога. Артикулы и исходные заголовки остаются в aliases."""
import re
from urllib.parse import urlsplit

SECTION = re.compile(r"^(?:отзывы|вопросы(?: и ответы)?|обзоры|характеристики)\b", re.I)
PREFIX = re.compile(r"^(?:процессор(?:е|а)?|(?:профессиональная )?видеокарт[аеы]|материнск(?:ая плата|ой плате)|оперативн(?:ая память|ой памяти)|модуль памяти|блок(?:е)? питания|корпус(?:е)?|кулер(?:е)?|водяное охлаждение|накопител[ье](?: SSD)?|SSD(?: накопитель| диск)?)\s+", re.I)


def is_section(url, title):
    path = urlsplit(url).path.rstrip("/").lower()
    return bool(SECTION.match(title.strip()) or path.rsplit("/", 1)[-1] in {"reviews", "questions", "characteristics"})


def display_name(slot, raw):
    name = " ".join(raw.split())
    name = re.sub(r"^Отзывы о(?:б)?\s+", "", name, flags=re.I)
    name = PREFIX.sub("", name).strip()
    if slot == "cpu":
        name = re.sub(r"^(AM[345]\+?|LGA\d+)\s+(?=AMD|Intel)", "", name, flags=re.I)
        name = re.sub(r",\s*LGA\d+.*$|\s+\((?:\d{5,}|PK\d+)\)$", "", name, flags=re.I)
        name = re.sub(r"\b(Core i[3579])\s+(\d)", r"\1-\2", name, flags=re.I)
    if slot == "motherboard":
        name = re.split(r",\s*(?:LGA\d|AM[345]\b)", name, flags=re.I)[0]
    if slot == "psu":
        name = re.sub(r"\b(\d+)W\s+(DeepCool|ExeGate)\s+(\S+)", r"\2 \3 \1W", name, flags=re.I)
        name = re.sub(r"\b(DeepCool|ExeGate)\s+(\d+)W\s+(\S+)", r"\1 \3 \2W", name, flags=re.I)
    name = re.sub(r"\b(\d+)\s*GB\b", r"\1 ГБ", name, flags=re.I)
    name = re.sub(r"\b(\d+)\s*TB\b", r"\1 ТБ", name, flags=re.I)
    name = re.sub(r"[<>]", "", name)
    name = re.sub(r"\s*\[(\d{13})\]$", "", name)
    name = re.sub(r"\b(MAGFloe)\s+\1\b", r"\1", name, flags=re.I)
    name = re.sub(r"\b([\w-]+)\s+\(\1\)$", r"\1", name, flags=re.I)
    for brand in ("DeepCool", "ExeGate", "NVIDIA"):
        name = re.sub(r"\b" + brand + r"\b", brand, name, flags=re.I)
    if slot in {"ram", "storage"}:
        name = re.sub(r"^(\d+ (?:ГБ|ТБ)) (Samsung|Kingston|ExeGate) (.+)$", r"\2 \3 · \1", name)
        name = re.sub(r"^\S+ (PHISON) SSD (X100P \d+ ГБ NVMe U\.3) .*", r"\1 \2", name)
        name = re.sub(r"^(DDR4 8 ГБ) \(1×8 ГБ\) (Crucial [^,]+), 3200 МГц, .*", r"\2 · \1, 3200 МГц", name)
        name = re.sub(r"^(\d+ ГБ DDR\S+ \d+)MHz (Kingston [^(]+)\s*(\(.+?\))(?: \(.+\))?$", r"\2\3 · \1 МГц", name)
    if slot == "case":
        name = re.sub(r"^(Bigtower|mATX) (.+)$", r"\2", name)
        name = name.removesuffix(" без БП с окном")
    if slot == "gpu":
        name = re.sub(r",?\s*(?:\[(?:NE|90Y)[^\]]+\]|\(NE[\w-]+\)|NE[\w-]{12,})$", "", name)
    return name


def identity(name):
    return " ".join(re.findall(r"[а-яёa-z0-9]+", name.casefold()))
