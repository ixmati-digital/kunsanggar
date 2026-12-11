(async function () {
  "use strict";
  const root = document.querySelector("#attendance");
  const en = localStorage.getItem("kunsang-language") === "en";
  const tr = (es, english) => en ? english : es;
  const dateFormat = new Intl.DateTimeFormat("sv-SE", { dateStyle:"short",timeZone:"America/Mexico_City" });
  const today = dateFormat.format(new Date());
  const norm = s => s.trim().replace(/\s+/g," ");
  const csvCell = value => {
    let s = String(value ?? "");
    if (/^[\s\u200b-\u200f\ufeff]*[=+@-]|^[\t\r\n]/u.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"','""') + '"';
  };
  function exportCsv(path, rows) {
    const url = URL.createObjectURL(new Blob(["\ufeff",rows.map(row=>row.map(csvCell).join(",")).join("\r\n"),"\r\n"], {type:"text/csv;charset=utf-8"}));
    const a = Object.assign(document.createElement("a"),{href:url,download:path});
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
  }
  try {
    const api = window.KunsangGar;
    const auth = await api?.guard("ADMIN");
    if (!auth || auth.profile?.role !== "ADMIN") {
      root.textContent = tr("Esta sección es solo para administradores.","This section is for administrators only.");
      return;
    }
    const client = api.client;
    document.documentElement.lang = en ? "en" : "es";
    document.title = tr("Asistencia | Kunsang Gar","Attendance | Kunsang Gar");
    root.innerHTML = `
      <div class="bar"><a class="btn secondary" href="/admin/registrations.html">${tr("Volver a Inscripciones","Back to Registrations")}</a></div>
      <h1>${tr("Asistencia","Attendance")}</h1>
      <p>${tr("Pasa lista por clase y consulta el acumulado anual por ciclo. Inscribirse no equivale a asistir.","Take attendance by class and review annual totals by series. Registration does not count as attendance.")}</p>
      <section class="card card-pad"><h2>${tr("Lista de asistencia","Class attendance")}</h2>
        <form id="roster-form"><div class="fields">
         <label>${tr("Clase","Class")}<select id="event" required><option value="">${tr("Selecciona una clase","Select a class")}</option></select></label>
         <label>${tr("Fecha en Ciudad de México","Date in Mexico City")}<input type="date" id="day" required value="${today}" min="2000-01-01" max="${today}"></label>
         <label>${tr("Ciclo para el acumulado","Series for annual totals")}<input id="series" list="series-options" maxlength="80"></label>
        </div><p class="meta">${tr("Usa el mismo nombre de ciclo para agrupar sus clases. Incluye solo sesiones que sí se impartieron.","Use the same series name to group its classes. Include only sessions that took place.")}</p>
        <div class="bar"><button class="btn" type="submit">${tr("Cargar lista","Load roster")}</button>
        <button class="btn secondary" type="button" id="all" disabled>${tr("Marcar todos presentes","Mark all present")}</button>
        <button class="btn secondary" type="button" id="export-class" disabled>${tr("Descargar lista (CSV)","Download roster (CSV)")}</button></div></form>
        <div id="roster" class="table-wrap"></div><div class="bar"><button type="button" class="btn" id="save" disabled>${tr("Guardar asistencia","Save attendance")}</button></div>
        <div id="class-status" class="alert" role="status"></div>
      </section>
      <section class="card card-pad"><h2>${tr("Acumulado anual","Annual report")}</h2>
        <p>${tr("El 75% se calcula sobre todas las sesiones guardadas de ese ciclo y año. No incluye clases históricas que no se hayan registrado aquí.","The 75% is based on all saved sessions in the selected series and year. Historical classes not recorded here are not included.")}</p>
        <form id="report-form"><div class="fields"><label>${tr("Año","Year")}<input type="number" id="year" min="2000" max="2100" value="${today.slice(0,4)}" required></label>
        <label>${tr("Ciclo","Series")}<input id="report-series" list="series-options" maxlength="80" required></label></div>
        <div class="bar"><button class="btn" type="submit">${tr("Consultar acumulado","Run report")}</button><button id="export-year" class="btn secondary" type="button" disabled>${tr("Descargar acumulado (CSV)","Download report (CSV)")}</button></div></form>
        <div id="annual" class="table-wrap"></div><div id="annual-status" class="alert" role="status"></div>
        <datalist id="series-options"></datalist>
      </section>`;
    const $ = id => document.getElementById(id);
    const status = (id,msg,isError=false) => {$(id).textContent=msg;$(id).classList.toggle("status-error",isError);};
    const option = (value,label) => new Option(label,value);
    const table = (target,headers,rows) => {
      const t=document.createElement("table");const head=t.createTHead().insertRow();
      headers.forEach(text=>{const th=document.createElement("th");th.scope="col";th.textContent=text;head.append(th);});
      const tbody=t.createTBody();rows.forEach(row=>{const tr=tbody.insertRow();row.forEach(x=>{const cell=tr.insertCell();if(x instanceof Node)cell.append(x);else cell.textContent=x;});});
      $(target).replaceChildren(t);
    };
    const rpc = async (name,args) => {const {data,error}=await client.rpc(name,args);if(error)throw error;return data;};
    const names = new Map();
    let current=null, annual=null, busy=false, request=0,reportRequest=0;
    const loadSeries = async () => {
      const {data,error}=await client.from("class_attendance_sessions").select("series").order("session_date",{ascending:false}).limit(1000);
      if(!error){const unique=new Map((data||[]).map(x=>[x.series.toLocaleLowerCase(),x.series]));$("series-options").replaceChildren(...[...unique.values()].map(x=>option(x,x)));}
    };
    const refreshActions = () => {
      $("all").disabled = busy || !current?.rows.length;
      $("save").disabled = busy || !current?.rows.length;
      $("export-class").disabled = busy || !current?.revision || current.dirty;
    };
    function clearRoster() {
      ++request; current=null;$("roster").replaceChildren();status("class-status","");refreshActions();
    }
    $("event").addEventListener("change",()=>{
      clearRoster();
      const start=names.get($("event").value)?.starts_at;
      $("day").value=start?dateFormat.format(new Date(start)):today;
    });
    $("day").addEventListener("change",clearRoster);
    $("series").addEventListener("input",()=>{if(current){current.dirty=true;refreshActions();}});
    const present=tr("Presente","Present"), absent=tr("Ausente","Absent");
    const rosterHeaders=[tr("Estudiante","Student"),tr("Asistencia","Attendance")];
    $("roster-form").addEventListener("submit",async e=>{
      e.preventDefault();if(busy)return;clearRoster();const run=request;
      const event=$("event").value,day=$("day").value;
      status("class-status",tr("Cargando lista…","Loading roster…"));
      try{
        const rows=await rpc("kg_attendance_roster",{p_event:event,p_date:day});
        if(run!==request)return;
        if(!rows.length){status("class-status",tr("No hay inscripciones aprobadas para esta clase y fecha.","There are no approved registrations for this class and date."));return;}
        current={event,day,rows,revision:rows[0].revision,dirty:!rows[0].revision,selects:[]};
        if(rows[0].series)$("series").value=rows[0].series;
        table("roster",rosterHeaders,rows.map(row=>{
          const s=document.createElement("select");s.setAttribute("aria-label",tr("Asistencia de ","Attendance for ")+row.full_name);
          s.add(option("",tr("Sin marcar","Unmarked")));s.add(option("yes",present));s.add(option("no",absent));
          s.value=row.present===null?"":row.present?"yes":"no";current.selects.push(s);
          s.addEventListener("change",()=>{current.dirty=true;refreshActions();});return[row.full_name,s];
        }));
        status("class-status",current.revision?tr("Lista guardada. Puedes corregirla si hace falta.","Roster saved. You can correct it if needed."):tr("Marca presente o ausente para cada estudiante.","Mark each student present or absent."));
        refreshActions();
      }catch(error){if(run===request)status("class-status",tr("No se pudo cargar la lista. Vuelve a intentarlo.","Could not load the roster. Try again."),true);}
    });
    $("all").onclick=()=>{if(current&&!busy){current.selects.forEach(s=>s.value="yes");current.dirty=true;refreshActions();}};
    $("save").onclick=async()=>{
      if(!current||busy)return;
      const series=norm($("series").value);
      if(!series||current.selects.some(s=>!s.value)){status("class-status",tr("Escribe el ciclo y marca a todos los estudiantes antes de guardar.","Enter the series and mark every student before saving."),true);return;}
      busy=true;const active=current;const inputs=[$("event"),$("day"),$("series"),...active.selects,$("roster-form").querySelector('[type="submit"]')];
      inputs.forEach(i=>i.disabled=true);refreshActions();
      try{
        active.revision=await rpc("kg_attendance_save",{p_event:active.event,p_date:active.day,p_series:series,p_revision:active.revision,p_marks:active.rows.map((r,i)=>({user_id:r.user_id,present:active.selects[i].value==="yes"}))});
        active.dirty=false;$("series").value=series;
        status("class-status",tr("Asistencia guardada. El acumulado ya incluye esta sesión.","Attendance saved. The annual report now includes this session."));
        $("report-series").value=series;$("year").value=active.day.slice(0,4);
        clearAnnual();await loadSeries();
      }catch(error){status("class-status",["22023","40001"].includes(error.code)?tr("La lista cambió o la fecha no es válida. Cárgala de nuevo antes de guardar.","The roster changed or the date is invalid. Reload it before saving."):tr("No se pudo guardar. No se confirmó ningún cambio.","Could not save. No change was confirmed."),true);}
      finally{busy=false;inputs.forEach(i=>i.disabled=false);refreshActions();}
    };
    $("export-class").onclick=()=>{if(current?.revision&&!current.dirty)exportCsv("asistencia-"+current.day+".csv",[[tr("Clase","Class"),tr("Fecha","Date"),...rosterHeaders],...current.rows.map((r,i)=>[names.get(current.event)?.title,current.day,r.full_name,current.selects[i].value==="yes"?present:absent])]);};
    const headers=[tr("Estudiante","Student"),tr("Asistió","Attended"),tr("Sesiones","Sessions"),tr("Porcentaje","Percentage"),tr("Alcanza 75%","Meets 75%")];
    const viewRow=r=>[r.full_name,r.attended,r.sessions,(100*r.attended/r.sessions).toFixed(2)+"%",r.qualifies?tr("Sí","Yes"):tr("No","No")];
    function clearAnnual(){++reportRequest;annual=null;$("annual").replaceChildren();$("export-year").disabled=true;status("annual-status","");}
    for(const id of ["year","report-series"])$(id).addEventListener("input",clearAnnual);
    $("report-form").addEventListener("submit",async e=>{
      e.preventDefault();clearAnnual();const run=reportRequest;const year=Number($("year").value),series=norm($("report-series").value);
      if(!series)return;
      status("annual-status",tr("Calculando…","Calculating…"));
      try {
        const rows=await rpc("kg_attendance_year",{p_year:year,p_series:series});
        if(run!==reportRequest)return;
        if(!rows.length){status("annual-status",tr("Todavía no hay sesiones guardadas para este ciclo y año.","There are no saved classes for this series and year yet."));return;}
        annual={year,rows};table("annual",headers,rows.map(viewRow));$("export-year").disabled=false;
        status("annual-status",tr("Sesiones contabilizadas: ","Sessions counted: ")+rows[0].sessions);
      }catch(error){if(run===reportRequest)status("annual-status",tr("No se pudo calcular el acumulado. Vuelve a intentarlo.","Could not calculate the report. Try again."),true);}
    });
    $("export-year").onclick=()=>{if(annual)exportCsv("asistencia-anual-"+annual.year+".csv",[headers,...annual.rows.map(viewRow)]);};
    const {data,error}=await client.from("events").select("id,title,title_en,starts_at,registration_enabled,event_type").or("event_type.eq.CLASS,registration_enabled.eq.true").order("starts_at",{ascending:false,nullsFirst:false}).order("id").limit(1000);
    if(error){status("class-status",tr("No se pudieron cargar las clases. Recarga esta página.","Could not load classes. Refresh this page."),true);return;}
    for (const e of data){names.set(e.id,e);$("event").add(option(e.id,(en?e.title_en||e.title:e.title)+(e.starts_at?" · "+dateFormat.format(new Date(e.starts_at)):"")));}
    await loadSeries();
  }catch(error){
    root.textContent=tr("No se pudo abrir Asistencia. Intenta volver a iniciar sesión.","Could not open Attendance. Try signing in again.");
  }
})();
