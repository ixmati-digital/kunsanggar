(async () => {
  "use strict";
  const status = document.querySelector("#registration-export-status");
  const area = document.querySelector("#registration-export");
  const form = document.querySelector("#registration-export-form");
  const tell = (message) => { status.textContent = message; };
  const api = window.KunsangGar;
  const pageSize = 250;
  const labels = { APPROVED:"Aprobada", PENDING:"Pendiente", REJECTED:"Rechazada", CANCELLED:"Revocada" };
  const cell = (value) => {
    let v = String(value ?? "");
    if (/^[\s\u200b-\u200f\ufeff]*[=+@-]|^[\t\r\n]/u.test(v)) v = "'" + v;
    return '"' + v.replaceAll('"', '""') + '"';
  };
  const pages = async (query) => {
    const result = [];
    for (let start = 0; ; start += pageSize) {
      const {data, error} = await query().range(start, start + pageSize - 1);
      if (error) throw error;
      result.push(...(data || []));
      if ((data || []).length < pageSize) return result;
    }
  };
  try {
    const access = await api?.guard("ADMIN");
    if (!access || access.profile?.role !== "ADMIN") { tell("Solo el equipo de administración puede descargar este listado."); return; }
    const client = api.client;
    const events = await pages(() => client.from("events").select("id,title,starts_at").order("starts_at", {ascending:false}).order("id"));
    const format = new Intl.DateTimeFormat("es-MX", {dateStyle:"medium", timeZone:"America/Mexico_City"});
    for (const event of events) form.elements.class.add(new Option(event.starts_at ? `${event.title} · ${format.format(new Date(event.starts_at))}` : event.title,event.id));
    area.hidden = false;
    tell(events.length ? "Elige la clase y el estado de inscripción." : "No hay clases ni actividades registradas.");
    form.onsubmit = async (e) => {
      e.preventDefault();
      const id = form.elements.class.value;
      const state = form.elements.status.value;
      const event = events.find(row => row.id === id);
      if (!event || (state && !Object.hasOwn(labels,state))) return;
      const button = form.querySelector("button[type=submit]");
      button.disabled = true;
      tell("Preparando el listado…");
      try {
        const registrations = await pages(() => {
          let q = client.rpc("admin_class_registrations_with_waiver_details").eq("event_id",id).order("id");
          if (state) q = q.eq("status",state);
          return q;
        });
        if (!registrations.length) {tell("No hay inscripciones para la clase y el estado seleccionados.");return;}
        const ids = [...new Set(registrations.map(r => r.user_id))];
        const byId = new Map();
        for (let offset=0;offset<ids.length;offset+=30) {
          const rows = await pages(() => client.rpc("admin_student_directory").select("student_id,full_name,email,request_type,requested_at")
            .in("student_id",ids.slice(offset,offset+30)).order("student_id").order("requested_at").order("request_type"));
          for (const row of rows) byId.set(row.student_id,row);
        }
        const items = registrations.map(r => {
          const p = byId.get(r.user_id);
          return [p?.full_name || "Estudiante",p?.email || "",event.title,labels[r.status] || r.status,r.created_at];
        }).sort((a,b) => a[0].localeCompare(b[0],"es"));
        const rows = [["Nombre","Correo electrónico","Clase","Estado","Fecha de inscripción (UTC)"],...items];
        const output = new Blob(["\ufeff",rows.map(row=>row.map(cell).join(",")).join("\r\n"),"\r\n"],{type:"text/csv;charset=utf-8"});
        const url = URL.createObjectURL(output);
        const a = Object.assign(document.createElement("a"),{href:url,download:`inscritos-${id}.csv`});
        document.body.append(a);a.click();a.remove();setTimeout(() => URL.revokeObjectURL(url),5000);
        const incomplete = items.filter(row=>!row[1]).length;
        tell(`Descarga preparada: ${items.length} inscripciones.${incomplete ? ` Sin correo disponible: ${incomplete}.` : ""}`);
      } catch { tell("No se pudo preparar el listado. Vuelve a intentarlo desde una cuenta de administración."); }
      finally { button.disabled = false; }
    };
  } catch { tell("No fue posible comprobar el acceso o cargar las clases."); }
})();
