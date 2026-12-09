// Вкладки выдачи открываются по действию владельца. Проверка площадки останавливает сеанс.
function runSearchPlan(rows,limit,onFinish,onStatus){
 const nonce=crypto.randomUUID(),origin=location.origin;let tab=null,idx=0,stopped=false,payloads=[],last=0;
 function openNext(){if(stopped)return;if(idx>=rows.length){finish();return}const row=rows[idx];let target=new URL(row.url);
 target.hash=new URLSearchParams({sborka:nonce,callback:origin,pages:String(limit)});onStatus(row.label,idx+1,rows.length);
 if(tab&&!tab.closed)tab.location.href=target.href;else tab=window.open(target.href,'sborka_avito_'+nonce);
 if(!tab){finish();message('Разрешите открытие вкладки Авито или используйте ручной импорт')}}
 function finish(){if(stopped)return;stopped=true;clearInterval(watch);window.removeEventListener('message',receive);if(tab&&!tab.closed)tab.close();onFinish(payloads)}
 function receive(e){if(stopped||!/^https:\/\/(?:www\.|m\.)?avito\.ru$/.test(e.origin)||e.source!==tab||e.data?.nonce!==nonce||e.data?.type!=='sborka-result')return;
 payloads.push(e.data.packet);idx++;last=Date.now();openNext()}
 window.addEventListener('message',receive);const watch=setInterval(()=>{if(tab?.closed){finish()}},800);
 openNext();return finish
}
