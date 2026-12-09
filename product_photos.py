import hashlib
import io
import json
import logging
import re
from pathlib import Path
from urllib.parse import quote

import httpx
import pymupdf
from PIL import Image, ImageChops
from bs4 import BeautifulSoup
from database import ROOT, conn

FOLDER = ROOT / 'web' / 'photos'
INDEX = FOLDER / 'index.json'
DIRECT = {
    'NVIDIA RTX PRO 6000 Blackwell Workstation Edition': 'https://d2vfia6k6wrouk.cloudfront.net/productimages/ae184391-1330-4ab8-bc60-b2a401150855/images/nvidia-rtx-pro-6000-blackwell-workstation-edition-3qtr-top-left.png',
    'Thermalright Phantom Spirit 120 SE': 'https://www.thermalright.com/wp-content/uploads/2026/08/phantom-spirit-120-se.png',
}


def source(slot, name):
    if name in DIRECT:
        return DIRECT[name], 'image'
    if slot == 'motherboard':
        if name.startswith('MSI '):
            slug = quote(name[4:].upper().replace(' ', '-'), safe='-')
            return f'https://storage-asset.msi.com/datasheet/mb/global/{slug}.pdf', 'sheet'
        if name.startswith('ASRock '):
            slug = quote(name[7:].replace('/', ''), safe='-.')
            return f'https://www.asrock.com/mb/photo/{slug}(L1).png', 'image'
        if name.startswith('ASUS PRO WS '):
            slug = quote(name[5:].lower().replace(' ', '-'), safe='-')
            return f'https://www.asus.com/motherboards-components/motherboards/workstation/{slug}/', 'asus'
    return None


def official_image(client, url, kind, name):
    response = client.get(url)
    response.raise_for_status()
    if kind == 'sheet':
        with pymupdf.open(stream=response.content, filetype='pdf') as doc:
            page = doc[0]
            if name[4:].upper() not in page.get_text().upper():
                raise ValueError('Модель в техлисте отличается')
            # В шаблоне MSI предметное фото помещено слева под заголовком.
            photos = [x for x in page.get_image_info(xrefs=True)
                      if x['width'] >= 450 and x['bbox'][0] < 65 and 45 < x['bbox'][1] < 135
                      and 180 < x['bbox'][2] - x['bbox'][0] < 300]
            if len(photos) != 1:
                raise ValueError('Неоднозначный снимок в техлисте')
            pix=page.get_pixmap(matrix=pymupdf.Matrix(3,3), clip=pymupdf.Rect(photos[0]['bbox']))
            return Image.frombytes('RGB',(pix.width,pix.height),pix.samples), url
    if kind == 'asus':
        soup = BeautifulSoup(response.content, 'html.parser')
        if not soup.title or name[5:].lower() not in soup.title.get_text().lower():
            raise ValueError('Другая модель ASUS')
        tag = soup.select_one('meta[property="og:image"]')
        if not tag or not re.fullmatch(r'https://dlcdnwebimgs\.asus\.com/gain/[a-f0-9-]+/?', tag.get('content','')):
            raise ValueError('Нет предметного фото ASUS')
        url = tag['content']
        response = client.get(url)
        response.raise_for_status()
    if not response.headers.get('content-type','').startswith('image/'):
        raise ValueError('Ответ не является изображением')
    return Image.open(io.BytesIO(response.content)), url


def sync():
    FOLDER.mkdir(exist_ok=True)
    index = json.loads(INDEX.read_text('utf8')) if INDEX.exists() else {}
    with conn() as db:
        models = db.execute('select slot,name from model order by id').fetchall()
    with httpx.Client(timeout=12) as client:
        for model in models:
            name = model['name']
            entry = index.get(name)
            if entry and (FOLDER / entry['file']).is_file():
                continue
            origin = source(model['slot'], name)
            if not origin:
                continue
            try:
                photo, url = official_image(client, *origin, name)
                if origin[1] == 'sheet' or 'asrock.com' in url:
                    # Certification badges sit above the pack shot, across an empty horizontal band.
                    rgba=photo.convert('RGBA')
                    white=Image.new('RGB',rgba.size,'white')
                    white.paste(rgba,mask=rgba.getchannel('A'))
                    mask=ImageChops.difference(white,Image.new('RGB',white.size,'white')).convert('L').point(lambda v: 255 if v>35 else 0)
                    bands=[]
                    for y in range(mask.height):
                        if mask.crop((0,y,mask.width,y+1)).getbbox():
                            if bands and bands[-1][1]==y: bands[-1][1]=y+1
                            else: bands.append([y,y+1])
                    if bands:
                        first,last=max(bands,key=lambda band:band[1]-band[0])
                        bounds=mask.crop((0,first,mask.width,last)).getbbox()
                        photo=white.crop((bounds[0],first,bounds[2],last))
                photo.thumbnail((540,420))
                file = hashlib.sha256(name.encode()).hexdigest()[:20] + '.webp'
                photo.save(FOLDER / file, 'WEBP', quality=88)
                index[name] = dict(file=file, source=url)
            except (httpx.HTTPError, ValueError, OSError, RuntimeError) as err:
                logging.info('Фото %s: %s',name,err)
    tmp = INDEX.with_suffix('.tmp')
    tmp.write_text(json.dumps(index, ensure_ascii=False, indent=2), 'utf8')
    tmp.replace(INDEX)
    return len(index)


def photo_worker(stop):
    while not stop.is_set():
        try:
            sync()
        except Exception:
            logging.exception('Обновление фотографий')
        stop.wait(86400)


if __name__ == '__main__':
    print(sync())
