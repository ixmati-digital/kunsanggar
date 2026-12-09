const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require(process.env.PUPPETEER_MODULE || 'puppeteer');
const root=path.join(__dirname,'..'), origin='http://kg.test';
const fixtures=[
  {id:'paid', status:'PENDING',payment_status:'CONFIRMED'},
  {id:'unpaid', status:'PENDING',payment_status:'REPORTED'},
  {id:'legacy', status:'PENDING',payment_status:'CONFIRMED'},
  {id:'already', status:'APPROVED',payment_status:'WAIVED'}
].map(r=>({...r,events:{title:r.id},user_id:r.id}));
(async()=>{
  const browser=await puppeteer.launch({headless:'new',...(process.env.CHROME_BIN ? {executablePath:process.env.CHROME_BIN} : {})});
  try {
    for(const access of ['delegate','editor','missing-rpc']){
      const page = await browser.newPage();
      await page.setRequestInterception(true);
      page.on('request', req=>{
        const u=new URL(req.url());
        const f=path.join(root,u.pathname);
        if(u.origin!==origin||!fs.existsSync(f)||!fs.statSync(f).isFile()) return req.abort();
        return req.respond({contentType:{'.js':'application/javascript','.html':'text/html; charset=utf-8','.css':'text/css'}[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)});
      });
      await page.evaluateOnNewDocument((access,fixtures)=>{
        window.__activations=[];
        window.KUNSANG_GAR_CONFIG={};
        window.supabase={};
        window.KunsangGar={ current:async()=>({}), guard:async()=>({profile:{role:'CONTENT_MANAGER'}}),
          esc:s=>String(s??''), fail(){}, status(){}, client:{
            from(table){
              const q={select(){return q;},in(){return q;},order(){return q;},then(resolve){return resolve({data:table==='profiles'?[]:fixtures});}};
              return q;
            },
            async rpc(name,payload){
              if(name==='delegated_class_registration_actions'){
                if(access==='missing-rpc') return {error:{code:'PGRST202'}};
                return {data:access==='delegate'?[{id:'paid',action:'APPROVE_PAID'},{id:'unpaid',action:'WAIVE'}]:[]};
              }
              if(name==='delegate_activate_class_registration'){window.__activations.push(payload); return {data:'APPROVED'};}
              throw Error('Unexpected RPC '+name);
            }
          }};
      },access,fixtures);
      page.on('dialog',dialog=>dialog.accept());
      await page.goto(origin+'/admin/registrations.html');
      await page.waitForSelector('[data-class-registration]');
      assert.equal(await page.$$('form[data-delegated-registration]').then(xs=>xs.length),access==='delegate'?2:0);
      assert.equal(await page.$('a[href="/admin/orders.html"]'),null);
      if(access==='delegate'){
        const waiver='form[data-delegated-registration="WAIVE"]';
        await page.type(waiver+' input','  ');
        await page.click(waiver+' button');
        assert.deepEqual(await page.evaluate(()=>window.__activations),[]);
        await page.type(waiver+' input','Motivo autorizado de prueba');
        await page.click(waiver+' button');
        await page.waitForFunction(()=>window.__activations.length===1);
        assert.deepEqual(await page.evaluate(()=>window.__activations[0]),{p_registration_id:'unpaid',p_action:'WAIVE',p_reason:'Motivo autorizado de prueba'});
        await page.reload();
        await page.waitForSelector('form[data-delegated-registration="APPROVE_PAID"]');
        await page.click('form[data-delegated-registration="APPROVE_PAID"] button');
        await page.waitForFunction(()=>window.__activations.length===1);
        assert.deepEqual(await page.evaluate(()=>window.__activations[0]),{p_registration_id:'paid',p_action:'APPROVE_PAID',p_reason:null});
      }
      await page.close();
    }
    console.log('PASS delegate-only capability, paid and waiver controls, nonblank reason, other editors and absent migration fail closed.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
