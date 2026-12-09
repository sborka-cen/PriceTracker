from pathlib import Path
import re,shutil
from bs4 import BeautifulSoup
from database import ROOT
web=ROOT/'web';web.mkdir(exist_ok=True)
for path in (ROOT/'docs/mockups').glob('*.dc.html'):
    s=BeautifulSoup(path.read_text(encoding='utf-8-sig'),'html.parser')
    for t in s.select('script'):t.decompose()
    for t in s.select('helmet'):
        for c in list(t.children):s.head.append(c.extract())
        t.decompose()
    for t in s.select('sc-for,sc-if'):
        t.name='template'
        if t.has_attr('list'):
            t['data-loop']=t['list'].strip('{}');t['data-as']=t['as']
        else:t['data-if']=t['value'].strip('{}')
    for t in s.select('[onclick]'):del t['onclick']
    for t in s.select('link[href*="google"]'):t.decompose()
    for t in s.select(
        'link[href="../../web/design-tokens.css"], link[href="../../web/part-card.css"], '
        'link[href="../../web/auth.css"], link[href="../../web/build-picker.css"]'
    ):
        t['href'] = '/assets/' + Path(t['href']).name
    s.head.append(s.new_tag('meta',attrs={'name':'viewport','content':'width=device-width, initial-scale=1'}))
    s.head.append(s.new_tag('link',attrs={'rel':'stylesheet','href':'/assets/ui.css'}))
    script=s.new_tag('script',attrs={'src':'/assets/site.js','defer':''});s.head.append(script)
    s.head.append(s.new_tag('link',attrs={'rel':'icon','href':'data:,'}))
    for name in ['pages.js','mobile.js','automation.js','settings.js']:s.head.append(s.new_tag('script',attrs={'src':'/assets/'+name,'defer':''}))
    s.body['data-page']=path.name.split('.')[0]
    (web/path.name).write_text(str(s).replace('viewbox=','viewBox='),encoding='utf8')
u=(ROOT/'docs/userscript/avito-copy.user.js').read_text(encoding='utf8').replace('0.1.0','0.2.1').replace("source: 'avito', page: location.href","source: 'sborka-cen-userscript', version: '0.2.1', searchUrl: location.href, city: location.pathname.startsWith('/moskva/') ? 'moskva' : null, pages: [Number(new URL(location.href).searchParams.get('p')) || 1]")
u=u.replace('place: text(card.querySelector',"""snippet: text(card.querySelector('[data-marker="item-description"]')),
        condition: /б.у|бывш.+употреблении/i.test(text(card)) ? 'used' : /новый товар/i.test(text(card)) ? 'new' : 'unknown',
        is_shop: /компания|магазин/i.test(text(card.querySelector('[data-marker*="seller"]'))) ? true : /частное лицо/i.test(text(card)) ? false : null,
        place: text(card.querySelector""")
(web/'automation.js').write_bytes((ROOT/'automation.js').read_bytes())
u=u.replace('  function copy() {',(ROOT/'script-extension.js').read_text(encoding='utf8')+'\n  function copy() {')
(web/'avito.user.js').write_text(u,encoding='utf8')
