const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require(process.env.PUPPETEER_MODULE || 'puppeteer');
const root = path.join(__dirname, '..');
const origin = 'http://community.test';
const dates = {created_at:'2026-11-06T12:00:00Z', updated_at:'2026-11-06T12:00:00Z'};
const fixtures = [
  {id:'qa-privacy',title:'[Prueba técnica temporal] Privacidad d8b9960',status:'DELETED'},
  {id:'qa-community',title:' [PRUEBA TÉCNICA TEMPORAL] Comunidad  361070a ',status:'DELETED'},
  {id:'actual-near-match',title:'[Prueba técnica temporal] Comunidad 361070a ¿qué significa?',status:'DELETED'},
  {id:'exact-title-live',title:'[Prueba técnica temporal] Privacidad d8b9960',status:'PUBLISHED'},
  {id:'actual-thread',title:'Pregunta sobre la próxima clase',status:'PUBLISHED'},
  {id:'actual-deleted',title:'Conversación real eliminada',status:'DELETED'}
].map(post=>({...dates,author_id:'other',author_name:'Miembro',body:'Contenido de prueba aislada',...post}));
(async () => {
  const browser = await puppeteer.launch({headless:'new',...(process.env.CHROME_BIN ? {executablePath:process.env.CHROME_BIN} : {})});
  try {
    async function setup(role,width) {
      const page = await browser.newPage();
      await page.setViewport({width,height:844});
      await page.evaluateOnNewDocument((role,fixtures) => {
        window.KunsangGar = {client:{
          auth:{getSession:async()=>({data:{session:{user:{id:'synthetic-member'}}}})},
          from(table){
            let id;
            const read = () => ({data:table==='profiles' ? {role} : table==='community_replies' ? [] : id ? fixtures.find(row=>row.id===id) : fixtures});
            const q = {select(){return q;},eq(_key,value){id=value;return q;},order(){return q;},limit(){return q;},maybeSingle:async()=>read(),then(resolve){return Promise.resolve(read()).then(resolve);}};
            return q;
          }
        }};
      },role,fixtures);
      await page.setRequestInterception(true);
      page.on('request', req=>{
        const url = new URL(req.url());
        if(url.origin!==origin) return void req.abort();
        const file=path.join(root,url.pathname.endsWith('/')?url.pathname+'index.html':url.pathname);
        if(!fs.existsSync(file)||!fs.statSync(file).isFile()) return void req.respond({status:404});
        if(file.endsWith('/platform.js')) return void req.respond({contentType:'application/javascript',body:'/* test supplies backend */'});
        return void req.respond({contentType:{'.js':'application/javascript','.html':'text/html; charset=utf-8','.css':'text/css'}[path.extname(file)]||'application/octet-stream',body:fs.readFileSync(file)});
      });
      return page;
    }
    for(const width of [390,1280]){
      const page=await setup('PRACTITIONER',width);
      await page.goto(origin+'/community/',{waitUntil:'domcontentloaded'});
      await page.waitForSelector('[data-create-post]');
      const result=await page.evaluate(()=>{
        const rect=selector=>document.querySelector(selector).getBoundingClientRect();
        return {posts:[...document.querySelectorAll('[data-post-card]')].map(node=>node.dataset.postCard),y:rect('[data-create-post] h2').top,gap:rect('[data-create-post]').top-rect('.root-page-hero').bottom,overflow:document.documentElement.scrollWidth>innerWidth};
      });
      assert.deepEqual(result.posts,['actual-near-match','exact-title-live','actual-thread','actual-deleted']);
      assert.ok(result.y<440,JSON.stringify(result));
      assert.ok(result.gap<140,JSON.stringify(result));
      assert.equal(result.overflow,false);
      console.log(width,result);
      for (const id of ['qa-privacy','qa-community']){
        await page.goto(origin+'/community/?id='+id);
        await page.waitForFunction(()=>document.querySelector('.community-empty')?.textContent.includes('no está disponible'));
        assert.equal(await page.$('[data-post-card]'),null);
      }
      await page.goto(origin+'/community/?id=actual-thread');
      await page.waitForSelector('[data-post-card="actual-thread"]');
      await page.waitForSelector('[data-create-reply]');
      await page.close();
    }
    const moderator=await setup('CONTENT_MANAGER',390);
    await moderator.goto(origin+'/community/');
    await moderator.waitForSelector('[data-create-post]');
    assert.equal(await moderator.$$eval('[data-post-card]', nodes=>nodes.length),4);
    assert.equal(await moderator.$('[data-post-card="qa-privacy"],[data-post-card="qa-community"]'),null);
    await moderator.goto(origin+'/community/?id=qa-privacy');
    await moderator.waitForSelector('.community-empty');
    assert.equal(await moderator.$('[data-post-card]'),null);
    await moderator.goto(origin+'/community/?id=actual-thread');
    await moderator.waitForSelector('[data-moderate-post="actual-thread"]');
    console.log('PASS: real and near-match threads preserved, obsolete QA hidden from member list/links, moderator controls remain, responsive spacing.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
