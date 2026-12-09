// The return channel is limited to the local application.
(function(){
 const key='sborka-run',hash=new URLSearchParams(location.hash.slice(1));let job;
 try{if(hash.has('sborka')){let callback=new URL(hash.get('callback'));if(!['127.0.0.1','localhost'].includes(callback.hostname)||!['http:','https:'].includes(callback.protocol)||!window.opener)return;
 job={nonce:hash.get('sborka'),origin:callback.origin,limit:Math.min(10,Math.max(1,+hash.get('pages')||1)),url:location.href.split('#')[0],pages:[],ads:{}};sessionStorage.setItem(key,JSON.stringify(job));history.replaceState(null,'',job.url)}
 else job=JSON.parse(sessionStorage.getItem(key)||'null')}catch{return}
 if(!job||!window.opener)return;
 function finish(reason){sessionStorage.removeItem(key);window.opener.postMessage({type:'sborka-result',nonce:job.nonce,packet:{source:'sborka-cen-userscript',version:'0.2.1',searchUrl:job.url,city:new URL(job.url).pathname.startsWith('/moskva/')?'moskva':null,pages:job.pages,stoppedBecause:reason,ads:Object.values(job.ads)}},job.origin)}
 function read(){if(document.querySelector('[data-marker*="captcha"],iframe[src*="captcha"]')||/доступ ограничен|подтвердите, что вы не робот/i.test(document.title)){finish('captcha');return}
 let cards=collect();if(!cards.length){finish('no_more_pages');return}for(let a of cards)job.ads[a.id]=a;
 const pg=Number(new URL(location.href).searchParams.get('p'))||1;job.pages.push(pg);
 if(job.pages.length>=job.limit){finish('pages_limit');return}
 const next=document.querySelector('[data-marker="pagination-button/nextPage"],a[rel="next"]');if(!next?.href||new URL(next.href).origin!==location.origin){finish('no_more_pages');return}
 sessionStorage.setItem(key,JSON.stringify(job));location.assign(next.href)}
 setTimeout(read,1800)
})();