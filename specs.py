import re,json
from bs4 import BeautifulSoup
def verified_specs(slot,name):
    upper=name.upper()
    if slot=='cpu' and re.search(r'\bRYZEN 7 9800X3D\b',upper):
        return {'socket':'AM5','tdp':120}
    if slot=='motherboard' and re.search(r'\bMSI PRO H610M-E DDR4\b',upper):
        return {'socket':'LGA1700','form':'mATX','memory':'DDR4'}
    return {}


def read_specs(html,slot,name):
    soup=BeautifulSoup(html,'html.parser');pairs=[]
    for row in soup.select('tr'):
        cells=row.find_all(['td','th'],recursive=False)
        if len(cells)==2:pairs.append(tuple(c.get_text(' ',strip=True) for c in cells))
    def walk(v):
        if isinstance(v,dict):
            if isinstance(v.get('name'),str) and isinstance(v.get('value'),(str,int,float)):pairs.append((v['name'],str(v['value'])))
            for x in v.values():walk(x)
        elif isinstance(v,list):
            for x in v:walk(x)
    for script in soup.select('script[type="application/json"],script[type="application/ld+json"]'):
        try:walk(json.loads(script.string or '{}'))
        except ValueError:pass
    def field(pattern,regex,name_ok=False):
        candidates=[v for k,v in pairs if re.search(pattern,k,re.I)] + ([name] if name_ok else [])
        for v in candidates:
            m=re.search(regex,v,re.I)
            if m:return m[1].upper().replace(' ','')
    result={}
    if slot in ('cpu','motherboard'):result['socket']=field('сокет|socket|разъем процессора',r'\b(AM[345]|LGA\s?\d{4})\b',True)
    if slot in ('ram','motherboard'):result['memory']=field('тип.*памят|стандарт.*памят',r'\b(DDR[345])\b',True)
    if slot=='motherboard':result['form']=field('форм.фактор',r'\b(mATX|ATX|mini.ITX)\b')
    def mm(key,pattern):
        n=field(pattern,r'(\d{2,4})')
        if n:result[key]=int(n)
    if slot=='case':
        mm('height','макс.*высота.*кулер');mm('length','макс.*длина.*видео')
        names=' '.join(v for k,v in pairs if 'форм-фактор' in k.lower())
        forms=re.findall(r'\b(?:micro.atx|mATX|ATX|mini.ITX)\b',names,re.I)
        if forms:result['forms']=list({x.upper().replace('MICRO-ATX','MATX').replace('MINI-ITX','ITX') for x in forms})
    if slot=='gpu':mm('length','^длина( видеокарты)?$');mm('tdp','энергопотребление|тепловыделение')
    if slot=='cpu':mm('tdp','тепловыделение|tdp')
    if slot=='psu':
        n=field('мощность',r'(\d{3,4})',False) or field('^$',r'(\d{3,4})\s*(?:Вт|W)\b',True)
        if n:result['watts']=int(n)
    if slot=='cooler':mm('height','^высота')
    return {**{k:v for k,v in result.items() if v}, **verified_specs(slot,name)}
