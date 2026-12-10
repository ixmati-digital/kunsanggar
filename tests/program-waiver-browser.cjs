'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.join(__dirname,'..'),origin='http://kunsang-program-waiver.test';
(async()=>{
 const browser=await chromium.launch();
 try{
  for(const variant of ['es','en','missing-rpc','editor']){
   const ctx=await browser.newContext();const page=await ctx.newPage();const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',async r=>{
    const u=new URL(r.request().url()),f=path.join(root,u.pathname);
    if(u.origin!==origin)return r.abort();
    if(!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404});
    return r.fulfill({path:f,contentType:({'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css'})[path.extname(f)]});
   });
   await page.addInitScript(variant=>{
    localStorage.setItem('kunsang-language',variant==='en'?'en':'es');
    window.KUNSANG_GAR_CONFIG={};window.supabase={};
    const profiles=[{id:'operator',role:'ADMIN',full_name:'Admin QA'},{id:'student',role:'PRACTITIONER',full_name:'Alumno QA'}];
    const programs=[{id:'paid',title:'QA pagado',status:'PUBLISHED'},{id:'free',title:'QA gratuito',status:'PUBLISHED'},{id:'checked',title:'QA confirmado',status:'PUBLISHED'}];
    function enrollments(){return programs.map(p=>({id:'enrollment-'+p.id,user_id:'student',program_id:p.id,status:p.id==='paid'&&sessionStorage.getItem('waived')?'ACTIVE':'PENDING',programs:{title:p.title}}))}
    function directory(){return programs.map(p=>({student_id:'student',full_name:'Alumno QA',email:'qa@example.invalid',request_type:'PROGRAM',requested_item:p.title,request_status:'PENDING',payment_status:({paid:'NOT_CONFIGURED',free:'NOT_REQUIRED',checked:'CONFIRMED'})[p.id],access_status:'PENDING'}))}
    window.__calls=[];window.KunsangGar={current:async()=>({user:{id:'operator'}}),guard:async()=>({profile:{role:variant==='editor'?'CONTENT_MANAGER':'ADMIN'}}),
     esc:s=>String(s??''),fail(){},status(){},
     client:{from(table){const q={select(){return q;},eq(){return q;},order(){return q;},then(resolve){return resolve({data:({profiles,programs,enrollments:enrollments()})[table]||[]})}};return q;},
     async rpc(n,p){
      if(n==='admin_student_directory')return {data:directory()};
      if(n==='admin_program_waiver_states')return variant==='missing-rpc'?{error:{code:'PGRST202'}}:{data:[{enrollment_id:'enrollment-paid',waiver_state:sessionStorage.getItem('waived')?'WAIVED':'ELIGIBLE'}]};
      if(n==='admin_waive_program_enrollment'){window.__calls.push(p);sessionStorage.setItem('waived','1');return {data:'ACTIVE'}}
      throw Error('Unexpected '+n);
     }}
    };
   },variant);
   await page.goto(origin+'/admin/students.html');
   if(variant==='editor'){await page.waitForURL('**/admin/?access=admin-required');assert.equal(await page.locator('[data-program-waiver]').count(),0);await ctx.close();continue;}
   const direct=page.locator('[data-enrollment-status][data-id="enrollment-paid"] option[value=ACTIVE]');
   await direct.waitFor({state:'attached'});assert.equal(await direct.getAttribute('disabled'),'');
   const f=page.locator('[data-program-waiver]');
   assert.equal(await f.count(),variant==='missing-rpc'?0:1);
   if(variant!=='missing-rpc'){
    assert.equal((await f.getByRole('button').textContent()).trim(),variant==='en'?'Waive program fee and grant access':'Exentar programa y activar acceso');
    await f.locator('input').fill('   ');await f.getByRole('button').click();assert.deepEqual(await page.evaluate(()=>window.__calls),[]);
    page.once('dialog',d=>d.dismiss());await f.locator('input').fill(' Beca QA ');await f.getByRole('button').click();assert.deepEqual(await page.evaluate(()=>window.__calls),[]);
    page.once('dialog',d=>d.accept());await f.getByRole('button').click();
    await page.locator('[data-enrollment-status][data-id="enrollment-paid"][data-payment-status="WAIVED"]').waitFor();
    assert.deepEqual(await page.evaluate(()=>sessionStorage.getItem('waived')),'1');
    assert.equal(await f.count(),0);
   }
   assert.deepEqual(errors,[]);await ctx.close();
  }
  console.log('OK: admin UI ES/EN, no direct approval, only eligible, reason, confirmation, waived on reload, missing RPC and content manager');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
