const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const src = fs.readFileSync('admin/admin.js', 'utf8');
const code = src.slice(src.indexOf('  const eventSaveErrors ='), src.indexOf('\n  async function ', src.indexOf('  async function saveEvent(') + 5));
const errors = { code: '23505' };
let requests, responses, toasts, uploads;
const old = { id: 'existing-id', slug: 'current-slug', image_path: 'old.webp' };
const state = { events: [old], isAdmin: false };
const box = {
  state,
  FormData: function(form) { return Object.entries(form.mockValues); },
  toast: (msg, error = false) => toasts.push({msg,error}),
  uploadSiteImage: async () => { uploads++; return null; },
  api: { slugify: () => 'meditacion', current: async () => ({user:{id:'editor-id'}}), fail() {} },
  setTimeout() {},
  client: {
    from(table) {
      assert.equal(table,'events');
      function record(method, payload) {
        const req = {method,payload}; requests.push(req);
        return {
          eq(k,v) { req[k]=v; return this; },
          select(k) { assert.equal(k,'id'); return this; },
          async single() { return responses.shift(); },
          async maybeSingle() { return responses.shift(); }
        };
      }
      return {insert:p=>record('insert',p), update:p=>record('update',p)};
    }
  }
};
vm.createContext(box);
vm.runInContext(code,box);
async function run(overrides={}, id='', replies=[{data:{id:'new-id'}}]) {
  requests=[]; responses=[...replies]; toasts=[]; uploads=0;
  const button={disabled:false};
  const currentTarget={
    dataset:{id},
    elements:{image:{files:[]},registration_enabled:{checked:false}},
    querySelector:()=>button,
    mockValues:{ title:'Meditación', slug:'', starts_at:'2027-01-08T08:00',ends_at:'2027-01-10T15:30', status:'DRAFT',event_type:'CLASS',...overrides }
  };
  await box.saveEvent({preventDefault(){},currentTarget});
  return button;
}
(async()=>{
  await run({},'', [{error:errors},{data:{id:'new-id'}}]);
  assert.equal(requests.length,2);
  assert.equal(requests[0].payload.slug,'meditacion');
  assert.equal(requests[1].payload.slug,'meditacion-2027-01-08');
  assert.equal(requests[0].payload.created_by,'editor-id');
  assert.equal(requests[1].payload.status,'DRAFT');
  assert.ok(!('price_mxn' in requests[1].payload));
  assert.ok(!('payment_url' in requests[1].payload));
  await run({}, 'existing-id');
  assert.equal(requests[0].method,'update');
  assert.equal(requests[0].id,'existing-id');
  assert.equal(requests[0].payload.slug,'current-slug');
  assert.equal(requests[0].payload.image_path,'old.webp');
  assert.ok(!('created_by' in requests[0].payload));
  let button=await run({ends_at:'2026-01-10T15:30'});
  assert.equal(requests.length,0); assert.equal(uploads,0); assert.equal(button.disabled,false); assert.match(toasts[0].msg,/año/);
  button=await run({slug:'ocupado'},'', [{error:errors}]);
  assert.equal(requests.length,1); assert.equal(button.disabled,false); assert.match(toasts[0].msg,/ya existe/);
  await run({}, 'existing-id', [{data:null}]);
  assert.match(toasts[0].msg,/no tiene permiso/);
  state.isAdmin = true;
  await run({price_mxn:'0',payment_url:'https://example.com'},'existing-id');
  assert.equal(requests[0].payload.price_mxn,0);
  assert.equal(requests[0].payload.payment_url,'https://example.com');
  console.log('OK: creación, duplicado, edición, permisos, fechas, cobros protegidos');
})().catch(e=>{console.error(e);process.exit(1)});
