/* Kunsang Gar browser client. Never place service_role here. */
(function () {
  const cfg = window.KUNSANG_GAR_CONFIG || {};
  const hasConfig = Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase);
  const client = hasConfig ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;
  // Only a verified Supabase recovery callback may unlock the password form.
  const recoveryParams = new URLSearchParams(location.hash.slice(1));
  let recoveryToken = null;
  let recoveryReady = null;
  if (client && location.pathname === "/account/" && recoveryParams.get("type") === "recovery" && recoveryParams.has("access_token")) {
    recoveryReady = new Promise(resolve => {
      client.auth.onAuthStateChange((event, session) => {
        if (event === "PASSWORD_RECOVERY" && session?.access_token === recoveryParams.get("access_token")) {
          recoveryToken = session.access_token;
          resolve();
        }
      });
    });
  }
  const bucket = cfg.storageBucket || "protected-content";
  const siteMediaBucket = cfg.siteMediaBucket || "site-media";
  const stripeClassPaymentLink = "https://buy.stripe.com/6oUdR93H804FaNO6eFg7e0t";
  const stripeClassPaymentUrl = (registrationId, email) => {
    const url = new URL(stripeClassPaymentLink);
    url.searchParams.set("client_reference_id", registrationId);
    if (email) url.searchParams.set("prefilled_email", email);
    return url.toString();
  };
  const safePaymentUrl = (value) => {
    if (!value) return "";
    try {
      const url = new URL(value);
      return url.protocol === "https:" ? url.toString() : "";
    } catch { return ""; }
  };
  // The December 2026 Four Bardos event ended at 18:00 in Mexico City.
  const registrationHasEnded = (event) =>
    event?.slug === "bardo-y-phowa-2026" && Date.now() >= Date.parse("2026-12-07T00:00:00Z");
  const registrationIsOpen = (event) => event?.registration_enabled === true && !registrationHasEnded(event);
  const hasConfiguredClassPrice = (event) => registrationIsOpen(event) && Number.isFinite(Number(event?.price_mxn)) && Number(event?.price_mxn) > 0;
  const classPaymentUrl = (event, registrationId, email) => registrationHasEnded(event) ? "" : safePaymentUrl(event?.payment_url) || (hasConfiguredClassPrice(event) ? stripeClassPaymentUrl(registrationId, email) : "");
  const classPaymentProvider = (event) => {
    const configuredUrl = safePaymentUrl(event?.payment_url);
    if (!configuredUrl) return "Stripe";
    try {
      const host = new URL(configuredUrl).hostname.toLowerCase();
      const isMercadoPago = host === "mpago.la" || host === "mercadopago.com.mx" || host.endsWith(".mercadopago.com.mx") || host === "mercadopago.com" || host.endsWith(".mercadopago.com");
      return isMercadoPago ? "Mercado Pago" : (language() === "en" ? "the configured payment link" : "el enlace de pago configurado");
    }
    catch { return language() === "en" ? "the configured payment link" : "el enlace de pago configurado"; }
  };
  const language = () => document.documentElement.lang === "en" ? "en" : "es";
  const localized = (row, key) => language() === "en" ? (row?.[`${key}_en`] || row?.[key] || "") : (row?.[key] || "");
  const safeNext = (value) => value?.startsWith("/") && !value.startsWith("//") ? value : null;
  const publicImageUrl = (path) => {
    if (!path) return "";
    if (/^(https?:)?\/\//i.test(path) || path.startsWith("/")) return path;
    return client?.storage.from(siteMediaBucket).getPublicUrl(path).data.publicUrl || "";
  };

  const esc = (value) => String(value ?? "").replace(/[&<>'"]/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;", "'":"&#39;", '"':"&quot;"}[c]));
  const status = (message, kind = "info") => document.querySelectorAll("[data-platform-status]").forEach((el) => {
    el.textContent = message;
    el.dataset.status = kind;
    el.hidden = false;
    if (kind === "error" && !el.closest("[hidden]")) {
      requestAnimationFrame(() => el.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    }
  });
  const fail = (error) => { console.error("Kunsang Gar", error); status("No se pudo completar. Inténtalo de nuevo.", "error"); };
  const authError = (error, mode) => {
    const message = String(error?.message || "").toLowerCase();
    if (error?.code === "KG_ROLE_MISMATCH") return error.message;
    const en = language() === "en";
    if (message.includes("invalid login") || message.includes("invalid credentials")) return en ? "The email or password is incorrect." : "El correo o la contraseña no son correctos.";
    if (message.includes("email not confirmed")) return en ? "Confirm your email using the link we sent, then try signing in again." : "Confirma tu correo electrónico desde el enlace que te enviamos y vuelve a iniciar sesión.";
    if (message.includes("too many requests") || message.includes("rate limit")) return en ? "There have been several attempts. Wait a moment before trying again." : "Se realizaron varios intentos. Espera un momento antes de volver a intentarlo.";
    if (message.includes("failed to fetch") || message.includes("network")) return en ? "We could not connect to the sign-in service. Check your connection and try again." : "No se pudo conectar con el servicio de acceso. Comprueba tu conexión e inténtalo de nuevo.";
    if (message.includes("already registered") || message.includes("already been registered")) return "Ya existe una cuenta con ese correo. Inicia sesión.";
    if (message.includes("password") && (message.includes("least") || message.includes("short"))) return "La contraseña debe tener al menos 8 caracteres.";
    if (message.includes("email") && (message.includes("invalid") || message.includes("valid"))) return "Revisa el correo electrónico e inténtalo de nuevo.";
    return mode === "register"
      ? (en ? "We could not create the account. Check the details and try again." : "No se pudo crear la cuenta. Revisa los datos e inténtalo de nuevo.")
      : (en ? "We could not sign you in. Check your details and try again." : "No se pudo iniciar sesión. Revisa tus datos e inténtalo de nuevo.");
  };
  const slugify = (text) => String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
  const eventTimeZone = (location = "") => /Peru|Perú|Cusco|Pisac/i.test(location) ? "America/Lima" : /Mexico|México|CDMX|Ciudad de México|Benito Juárez/i.test(location) ? "America/Mexico_City" : undefined;
  const eventHasScheduledDuration = (event) => !event?.starts_at || !event?.ends_at || new Date(event.ends_at).getTime() - new Date(event.starts_at).getTime() >= 60 * 60 * 1000;
  const eventDateOptions = (location = "", dateStyle = "medium", includeTime = true) => {
    const options = { dateStyle };
    if (includeTime) options.timeStyle = "short";
    const timeZone = eventTimeZone(location);
    if (timeZone) options.timeZone = timeZone;
    return options;
  };
  const fmtDate = (value, location = "", includeTime = true) => value ? new Intl.DateTimeFormat(language() === "en" ? "en-US" : "es-MX", eventDateOptions(location, "medium", includeTime)).format(new Date(value)) : "";
  const current = () => client?.auth.getSession().then(({ data }) => data.session) || Promise.resolve(null);
  const profile = async (userId) => {
    if (!client || !userId) return null;
    const { data, error } = await client.from("profiles").select("id,full_name,role").eq("id", userId).maybeSingle();
    if (error) throw error;
    return data;
  };

  async function guard(role) {
    if (!client) {
      status("El acceso no está disponible en este momento. Inténtalo más tarde.", "error");
      return null;
    }
    const session = await current();
    if (!session) {
      const loginPath = ["ADMIN", "CMS"].includes(role) ? "/admin/login/" : "/account/";
      window.location.replace(`${loginPath}?next=${encodeURIComponent(location.pathname + location.search)}`);
      return null;
    }
    const me = await profile(session.user.id);
    const allowed = role === "CMS" ? ["ADMIN", "CONTENT_MANAGER"] : role === "ADMIN" ? ["ADMIN"] : null;
    if (allowed && !allowed.includes(me?.role)) {
      window.location.replace("/admin/login/?access=admin-required");
      return null;
    }
    return { session, profile: me };
  }

  async function login(email, password) {
    if (!client) throw new Error("El acceso no está disponible en este momento.");
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    const profileData = await profile(data.user.id);
    const expectedRole = document.body.dataset.authRole || "PRACTITIONER";
    const allowedRoles = expectedRole === "ADMIN" ? ["ADMIN"] : expectedRole === "CMS" ? ["ADMIN", "CONTENT_MANAGER"] : [expectedRole];
    if (!profileData || !allowedRoles.includes(profileData.role)) {
      await client.auth.signOut();
      const roleError = new Error(expectedRole === "PRACTITIONER" && ["ADMIN", "CONTENT_MANAGER"].includes(profileData?.role)
        ? (language() === "en" ? "This is an administrator account. Sign in through the CMS." : "Esta cuenta pertenece al equipo administrativo. Inicia sesión en el CMS.")
        : ["ADMIN", "CMS"].includes(expectedRole) && profileData?.role === "PRACTITIONER"
          ? (language() === "en" ? "This is a student account. Sign in through the practitioner area." : "Esta cuenta es de estudiante. Inicia sesión en el área del practicante.")
          : ["ADMIN", "CMS"].includes(expectedRole)
            ? "Esta cuenta no tiene acceso al CMS. Comprueba tus datos o contacta al administrador."
            : "Esta cuenta no tiene acceso al área de estudiantes.");
      roleError.code = "KG_ROLE_MISMATCH";
      roleError.suggestedPath = expectedRole === "PRACTITIONER" ? "/admin/login/" : "/account/";
      throw roleError;
    }
    const requested = new URLSearchParams(location.search).get("next");
    window.location.replace(safeNext(requested) || (["ADMIN", "CMS"].includes(expectedRole) ? "/admin/" : "/account/"));
  }

  function normalizeSignupMobile(value) {
    const input = String(value ?? "").trim();
    if (!input) return null;
    const canonical = input.replace(/[\s().-]/g, "");
    if (input.length > 32 || !/^\+[1-9][0-9]{6,14}$/.test(canonical)) {
      const error = new Error(language() === "en" ? "Enter a mobile number starting with + and the country code." : "Escribe el celular empezando con + y la clave de país.");
      error.code = "KG_INVALID_MOBILE";
      throw error;
    }
    return canonical;
  }
  async function register(fullName, email, password, mobileInput) {
    if (!client) throw new Error("El registro no está disponible en este momento.");
    const requested = safeNext(new URLSearchParams(location.search).get("next"));
    const emailRedirectTo = new URL("/account/", location.origin);
    if (requested) emailRedirectTo.searchParams.set("next", requested);
    const mobile = normalizeSignupMobile(mobileInput);
    const metadata = { full_name: fullName, ...(mobile ? { mobile_phone: mobile } : {}) };
    const { data, error } = await client.auth.signUp({ email, password, options: { data: metadata, emailRedirectTo: emailRedirectTo.toString() } });
    if (error) throw error;
    return data;
  }

  function loginView() {
    const form = document.querySelector("[data-login-form]");
    if (!form) return;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = form.querySelector("button[type=submit]");
      const defaultButtonText = button.dataset.defaultText || button.textContent.trim();
      button.dataset.defaultText = defaultButtonText;
      button.disabled = true;
      button.textContent = language() === "en" ? "Signing in…" : "Iniciando sesión…";
      status(language() === "en" ? "Signing in…" : "Iniciando sesión…");
      try { await login(form.email.value.trim(), form.password.value); }
      catch (error) {
        button.disabled = false;
        button.textContent = defaultButtonText;
        status(authError(error, "login"), "error");
        const roleHelp = form.querySelector("[data-auth-switch-link]");
        if (roleHelp) {
          roleHelp.hidden = error?.code !== "KG_ROLE_MISMATCH" || !error.suggestedPath;
          if (!roleHelp.hidden) {
            roleHelp.href = error.suggestedPath;
            roleHelp.textContent = language() === "en"
              ? (error.suggestedPath === "/admin/login/" ? "Go to CMS sign in" : "Go to practitioner sign in")
              : (error.suggestedPath === "/admin/login/" ? "Ir al acceso del CMS" : "Ir al área del practicante");
          }
        }
      }
    });
    const registerForm = document.querySelector("[data-register-form]");
    if (registerForm && language() === "en") {
      const mobileLabel = registerForm.querySelector("[data-register-phone-label]");
      const mobileHelp = registerForm.querySelector("#register-phone-help");
      if (mobileLabel) mobileLabel.textContent = "Mobile number with country code (optional)";
      if (mobileHelp) mobileHelp.textContent = "Include + and your country code. If you share it, the team may use it to follow up on your registration.";
    }
    registerForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = registerForm.querySelector("button[type=submit]");
      const notice = document.querySelector("[data-register-status]");
      button.disabled = true;
      try {
        const data = await register(registerForm.full_name.value.trim(), registerForm.email.value.trim(), registerForm.password.value, registerForm.elements.mobile_phone?.value);
        if (data.session) window.location.replace(safeNext(new URLSearchParams(location.search).get("next")) || "/account/");
        else {
          const hasNext = Boolean(safeNext(new URLSearchParams(location.search).get("next")));
          notice.textContent = language() === "en"
            ? (hasNext ? "Account created. Confirm your email; the link will return you to the registration you started." : "Account created. Check your email to confirm access, then sign in.")
            : (hasNext ? "Cuenta creada. Confirma tu correo; el enlace te devolverá a la inscripción que comenzaste." : "Cuenta creada. Revisa tu correo para confirmar el acceso y después inicia sesión.");
          notice.hidden = false;
        }
      } catch (error) { button.disabled = false; notice.textContent = error?.code === "KG_INVALID_MOBILE" ? error.message : authError(error, "register"); notice.dataset.status = "error"; notice.hidden = false; }
    });
    bindPasswordRecovery();
  }

  function bindPasswordRecovery() {
    const requestForm = document.querySelector("[data-password-reset-request]");
    const completeForm = document.querySelector("[data-password-reset-complete]");
    const loginForm = document.querySelector("[data-login-form]");
    const toggle = document.querySelector("[data-show-password-reset]");
    const params = new URLSearchParams(location.search);
    const resetMode = params.get("reset") === "1" || recoveryParams.get("type") === "recovery";
    const requestMode = resetMode || params.get("recover") === "1";
    const recoveryStatus = (form, message, kind = "success") => {
      const target = form?.querySelector("[data-password-reset-status]");
      if (!target) return;
      target.textContent = message;
      target.dataset.status = kind;
      target.hidden = false;
      requestAnimationFrame(() => target.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    };
    if (!requestForm || requestForm.dataset.bound) return;
    requestForm.dataset.bound = "true";
    if (requestMode) {
      if (loginForm) loginForm.hidden = true;
      if (toggle) toggle.hidden = true;
      const hasRecovery = resetMode && Boolean(recoveryToken);
      requestForm.hidden = hasRecovery;
      completeForm.hidden = !hasRecovery;
      if (resetMode && !hasRecovery) recoveryStatus(requestForm, language() === "en"
        ? "This reset link is not valid anymore. Request a new one below."
        : "Este enlace ya no es válido. Solicita uno nuevo aquí.", "error");
    }
    toggle?.addEventListener("click", (event) => {
      event.preventDefault();
      const opening = requestForm.hidden;
      requestForm.hidden = !opening;
      if (loginForm) loginForm.hidden = opening;
      if (opening) requestForm.querySelector("input")?.focus();
    });
    requestForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = requestForm.querySelector("button[type=submit]");
      button.disabled = true;
      const email = requestForm.elements.email.value.trim();
      const redirectTo = new URL("/account/", location.origin);
      redirectTo.searchParams.set("reset", "1");
      try {
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: redirectTo.toString() });
        if (error) throw error;
        recoveryStatus(requestForm, language() === "en" ? "If that email is registered, a password reset link will arrive shortly." : "Si el correo está registrado, recibirás un enlace para restablecer la contraseña.");
      } catch (error) {
        recoveryStatus(requestForm, language() === "en" ? "Could not send the reset email. Check the address and try again." : "No se pudo enviar el correo de recuperación. Revisa la dirección e inténtalo de nuevo.", "error");
        button.disabled = false;
      }
    });
    completeForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = completeForm.querySelector("button[type=submit]");
      button.disabled = true;
      try {
        const session = await current();
        if (!recoveryToken || session?.access_token !== recoveryToken) throw new Error("Recovery link required");
        const { error } = await client.auth.updateUser({ password: completeForm.elements.password.value });
        if (error) throw error;
        recoveryStatus(completeForm, language() === "en" ? "Password updated. Sign in with your new password." : "Contraseña actualizada. Inicia sesión con tu nueva contraseña.");
        recoveryToken = null;
        await client.auth.signOut({ scope: "local" });
        completeForm.reset();
        completeForm.hidden = true;
        if (loginForm) loginForm.hidden = false;
        if (toggle) toggle.hidden = false;
        button.disabled = false;
        history.replaceState(null, "", location.pathname);
        status(language() === "en" ? "Password updated. Sign in with your new password." : "Contraseña actualizada. Inicia sesión con tu nueva contraseña.", "success");
      } catch (error) {
        recoveryStatus(completeForm, language() === "en" ? "Could not update the password. Reopen the link from your email and try again." : "No se pudo actualizar la contraseña. Abre de nuevo el enlace del correo e inténtalo otra vez.", "error");
        button.disabled = false;
      }
    });
  }

  async function accountPage() {
    const loading = document.querySelector("[data-account-loading]");
    const session = await current();
    const loginBox = document.querySelector("[data-login-box]");
    const accountBox = document.querySelector("[data-account-box]");
    const showLogin = () => {
      if (loading) loading.hidden = true;
      loginBox?.removeAttribute("hidden");
      accountBox?.setAttribute("hidden", "");
      loginView();
    };
    if (!client) {
      showLogin();
      status("El acceso no está disponible en este momento. Inténtalo más tarde.", "error");
      return;
    }
    const params = new URLSearchParams(location.search);
    if (params.get("reset") === "1" || params.get("recover") === "1" || recoveryParams.get("type") === "recovery") {
      if (recoveryReady && !recoveryToken) await Promise.race([recoveryReady, new Promise(resolve => setTimeout(resolve, 1800))]);
      showLogin();
      return;
    }
    if (!session) { showLogin(); return; }
    const me = await profile(session.user.id);
    const preview = params.get("view") === "student" && ["ADMIN", "CONTENT_MANAGER"].includes(me?.role);
    if (me?.role === "ADMIN" && !preview) {
      window.location.replace("/admin/");
      return;
    }
    const requested = safeNext(params.get("next"));
    if (!preview && requested && !requested.startsWith("/account/")) {
      window.location.replace(requested);
      return;
    }
    if (loading) loading.hidden = true;
    loginBox?.setAttribute("hidden", "");
    accountBox?.removeAttribute("hidden");
    document.querySelectorAll("[data-user-email]").forEach((el) => el.textContent = session.user.email || "");
    document.querySelectorAll("[data-user-name]").forEach((el) => el.textContent = me?.full_name || session.user.email || "Practicante");
    document.querySelectorAll("[data-logout]").forEach((el) => el.addEventListener("click", async () => { await client.auth.signOut(); window.location.replace("/account/"); }));
    if (preview) {
      const note = document.createElement("p");
      note.className = "root-page-note";
      note.textContent = language() === "en" ? "Student view. This screen only shows registrations on your own account." : "Vista de estudiante. Aquí solo se muestran las inscripciones de tu propia cuenta.";
      accountBox.prepend(note);
      accountBox.querySelectorAll("[data-user-email]").forEach((el) => { if (el.parentElement) el.parentElement.hidden = true; });
      const back = document.createElement("a");
      back.href = "/admin/";
      back.textContent = language() === "en" ? "Return to the CMS" : "Volver al panel de administración";
      accountBox.append(back);
    }
    const registrationList = document.createElement("section");
    registrationList.className = "account-class-registrations";
    registrationList.innerHTML = `<h3>${language() === "en" ? "My classes and registrations" : "Mis clases e inscripciones"}<\/h3><p class="account-registration-intro">${language() === "en" ? "Review your requests here. Continue to the payment option configured for each class." : "Consulta aquí tus solicitudes y continúa al medio de pago configurado para cada clase."}</p><div data-class-registrations>${language() === "en" ? "Loading…" : "Cargando…"}<\/div>`;
    accountBox.appendChild(registrationList);
    const { data: registrations, error: registrationError } = await client.from("class_registrations").select("id,status,payment_status,created_at,events(title,title_en,slug,starts_at,ends_at,location,program_id,price_mxn,payment_url,registration_enabled)").eq("user_id", session.user.id).order("created_at", { ascending: false });
    if (registrationError) throw registrationError;
    const list = registrationList.querySelector("[data-class-registrations]");
    const labels = { PENDING: language() === "en" ? "Awaiting review" : "Pendiente de revisión", APPROVED: language() === "en" ? "Approved" : "Aprobada", REJECTED: language() === "en" ? "Not approved" : "No aprobada", CANCELLED: language() === "en" ? "Cancelled" : "Cancelada" };
    const isPaid = (row) => ["CONFIRMED", "WAIVED"].includes(row.payment_status);
    const registrationCards = (registrations || []).map((row) => {
      const title = localized(row.events, "title") || (language() === "en" ? "Class" : "Clase");
      const registrationStatus = labels[row.status] || row.status;
      const paymentStatus = isPaid(row)
        ? (language() === "en" ? (row.payment_status === "WAIVED" ? "Payment waived" : "Payment verified") : (row.payment_status === "WAIVED" ? "Pago exento" : "Pago verificado"))
        : (language() === "en" ? "Payment pending" : "Pago pendiente");
      const date = row.events?.starts_at ? fmtDate(row.events.starts_at, row.events.location, eventHasScheduledDuration(row.events)) : "";
      const active = ["PENDING", "APPROVED"].includes(row.status);
      const classHref = row.events?.slug ? `/class.html?slug=${encodeURIComponent(row.events.slug)}` : "/classes.html";
      const paymentUrl = classPaymentUrl(row.events, row.id, session.user.email);
      const paymentReady = hasConfiguredClassPrice(row.events);
      const paymentConfigured = Boolean(paymentUrl);
      const provider = classPaymentProvider(row.events);
      const amountText = paymentReady
        ? new Intl.NumberFormat(language() === "en" ? "en-US" : "es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 2 }).format(Number(row.events.price_mxn))
        : "";
      const paymentAmount = registrationHasEnded(row.events)
        ? (language() === "en" ? "This event has ended. No new payments are available here." : "Este evento ya terminó. Aquí no se pueden iniciar nuevos pagos.")
        : safePaymentUrl(row.events?.payment_url)
        ? (language() === "en" ? `Continue using ${provider}${amountText ? ` and enter ${amountText}` : ""}. Payment remains pending until the team verifies it.` : `Continúa con ${provider}${amountText ? ` e ingresa ${amountText}` : ""}. El pago seguirá pendiente hasta que el equipo lo verifique.`)
        : paymentReady
          ? (language() === "en" ? `Stripe contribution: MXN $${Number(row.events.price_mxn).toLocaleString("en-US")}.` : `Aportación indicada: $${Number(row.events.price_mxn).toLocaleString("es-MX")} MXN.`)
          : (language() === "en" ? "Payment details are not configured yet. Your request is saved; no payment has been requested." : "Los datos de pago aún no están configurados. Tu solicitud está guardada; no se ha solicitado ningún pago.");
      let nextStep = "";
      if (!isPaid(row) && active) {
        nextStep = `<p class="account-registration-next">${esc(paymentAmount)} ${paymentReady && !safePaymentUrl(row.events?.payment_url) ? (language() === "en" ? "Access activates only after Stripe confirms this exact amount." : "El acceso se activa únicamente cuando Stripe confirma este importe exacto.") : ""}</p><div class="root-page-actions account-registration-actions">${paymentConfigured ? `<a class="btn" href="${esc(paymentUrl)}" target="_blank" rel="noopener noreferrer">${language() === "en" ? `Continue to ${provider} ↗` : `Continuar a ${provider} ↗`}</a>` : ""}<a class="btn secondary" href="${esc(classHref)}">${language() === "en" ? "Return to this class" : "Volver a esta clase"}</a></div>`;
      } else if (isPaid(row) && row.status === "APPROVED") {
        const materialsUrl = row.events?.program_id ? `/library/?program=${encodeURIComponent(row.events.program_id)}` : "/library/";
        nextStep = `<div class="root-page-actions account-registration-actions"><a class="btn" href="${materialsUrl}">${language() === "en" ? "Open my materials" : "Acceder a mis materiales"}</a><a class="btn secondary" href="${esc(classHref)}">${language() === "en" ? "View this class" : "Ver esta clase"}</a></div>`;
      } else if (isPaid(row) && row.status === "PENDING") {
        nextStep = `<p class="account-registration-next">${language() === "en" ? "Payment verified. Access is being synchronized; refresh this page shortly if your materials are not visible yet." : "Pago verificado. El acceso se está sincronizando; actualiza esta página en un momento si todavía no aparecen tus materiales."}</p><div class="root-page-actions account-registration-actions"><a class="btn secondary" href="${esc(classHref)}">${language() === "en" ? "View this class" : "Ver esta clase"}</a></div>`;
      } else if (isPaid(row)) {
        nextStep = `<p class="account-registration-next">${language() === "en" ? "Payment verified, but this request is closed. Contact Kunsang Gar for help." : "Pago verificado, pero esta solicitud está cerrada. Contacta a Kunsang Gar para recibir ayuda."}</p><div class="root-page-actions account-registration-actions"><a class="btn secondary" href="/contact.html">${language() === "en" ? "Contact the team" : "Contactar al equipo"}</a></div>`;
      } else {
        nextStep = `<p class="account-registration-next">${language() === "en" ? "This request is closed. Contact Kunsang Gar if you need help." : "Esta solicitud está cerrada. Contacta a Kunsang Gar si necesitas ayuda."}</p><div class="root-page-actions account-registration-actions"><a class="btn secondary" href="/contact.html">${language() === "en" ? "Contact the team" : "Contactar al equipo"}</a></div>`;
      }
      return `<article class="account-registration-card"><div class="account-registration-heading"><h4>${esc(title)}</h4>${date ? `<span>${esc(date)}</span>` : ""}</div><p class="account-registration-status"><span>${esc(registrationStatus)}</span><span>${esc(paymentStatus)}</span></p>${nextStep}</article>`;
    });
    list.className = "account-registration-list";
    list.innerHTML = registrationCards.length ? registrationCards.join("") : `<div class="root-page-note">${language() === "en" ? "You have no class requests yet." : "Todavía no tienes solicitudes de inscripción."}<div class="root-page-actions"><a class="btn" href="/classes.html">${language() === "en" ? "Explore classes" : "Explorar clases"}</a></div></div>`;
  }

  async function adminLoginPage() {
    if (!client) {
      status("El acceso no está disponible en este momento. Inténtalo más tarde.", "error");
      return;
    }
    const session = await current();
    if (session) {
      const me = await profile(session.user.id);
      if (["ADMIN", "CONTENT_MANAGER"].includes(me?.role)) {
        const requested = new URLSearchParams(location.search).get("next");
        window.location.replace(safeNext(requested) || "/admin/");
        return;
      }
    }
    const params = new URLSearchParams(location.search);
    if (params.get("access") === "admin-required") {
      status("Esta cuenta no tiene acceso al CMS. Inicia sesión con una cuenta autorizada.", "error");
    }
    loginView();
  }

  const canSelfEnroll = (program) => program.access_level === "PUBLIC" && program.allow_self_enrollment === true;
  function programCard(program, { enrolled = false } = {}) {
    const title = localized(program, "title");
    const description = localized(program, "description");
    const levels = language() === "en"
      ? { Beginner: "Beginner", Intermediate: "Intermediate", Advanced: "Advanced" }
      : { Beginner: "Inicial", Intermediate: "Intermedio", Advanced: "Avanzado" };
    const meta = [levels[program.level] || program.level, program.teacher].filter(Boolean).join(" · ");
    const action = enrolled
      ? `<a class="btn small" href="/library/?program=${encodeURIComponent(program.id)}">${language() === "en" ? "Continue studying" : "Continuar estudiando"}</a>`
      : canSelfEnroll(program)
      ? `<button class="btn small" type="button" data-enroll-program="${esc(program.id)}">${program.enrollment_payment_mode === "FREE" ? (language() === "en" ? "Enroll for free" : "Inscribirme gratis") : (language() === "en" ? "Request enrollment" : "Solicitar inscripción")}</button>`
      : `<a class="btn small" href="/library/?program=${encodeURIComponent(program.id)}">${language() === "en" ? "View materials" : "Ver materiales"}</a>`;
    return `<article class="root-page-card" id="program-${esc(program.id)}" tabindex="-1"><h3>${esc(title)}</h3>${description ? `<p>${esc(description)}</p>` : ""}${meta ? `<p class="platform-meta">${esc(meta)}</p>` : ""}<div class="root-page-actions">${action}</div><p data-program-request-status class="platform-meta" role="status" aria-live="polite" hidden></p></article>`;
  }

  async function renderProgramList(target, { selfEnrollOnly = false, emptyMessage } = {}) {
    const { data, error } = await client.from("programs").select("*").eq("status", "PUBLISHED").order("created_at", { ascending: false });
    if (error) throw error;
    const available = data || [];
    const rows = selfEnrollOnly ? available.filter(canSelfEnroll) : available;
    const defaultEmptyMessage = selfEnrollOnly
      ? (language() === "en" ? "No programs are open for direct enrollment. See the public classes above." : "No hay programas con inscripción directa abierta. Consulta las clases públicas que aparecen arriba.")
      : (language() === "en" ? "No programs are available right now." : "No hay programas disponibles por el momento.");
    target.innerHTML = rows.length ? rows.map(programCard).join("") : `<div class="root-page-note">${emptyMessage || defaultEmptyMessage}</div>`;
    bindProgramRequests(target);
  }

  function programRequestStatus(button, message, kind = "info") {
    const inline = button?.closest("article")?.querySelector("[data-program-request-status]");
    const output = inline || document.querySelector("[data-program-return-status]");
    if (!output) { status(message, kind); return; }
    output.textContent = message;
    output.dataset.status = kind;
    output.hidden = false;
    if (!inline) output.scrollIntoView({ block: "nearest" });
  }

  function bindProgramRequests(target) {
    target.querySelectorAll("[data-enroll-program]").forEach((button) => button.addEventListener("click", () => runProgramRequest(button.dataset.enrollProgram, button)));
  }

  async function runProgramRequest(programId, button) {
    if (button) button.disabled = true;
    programRequestStatus(button, language() === "en" ? "Saving your request…" : "Guardando tu solicitud…");
    try {
      const saved = await enrollInProgram(programId, button);
      if (saved && button) button.textContent = language() === "en" ? "Request saved" : "Solicitud registrada";
      else if (button) button.disabled = false;
    } catch (error) {
      console.error("Kunsang Gar enrollment", error);
      if (button) button.disabled = false;
      const en = language() === "en";
      const body = String(error?.message || "");
      const message = error?.code === "PGRST202" || error?.code === "42883"
        ? (en ? "The enrollment service is not available yet. No request was saved." : "El servicio de inscripción aún no está disponible. No se guardó una solicitud.")
        : error?.code === "42501" && /not open/i.test(body)
          ? (en ? "Registration is not open for this program." : "La inscripción a este programa no está abierta.")
          : (en ? "We could not confirm that your request was saved. Try again." : "No se pudo confirmar que tu solicitud se guardara. Inténtalo de nuevo.");
      programRequestStatus(button, message, "error");
    }
  }

  async function enrollInProgram(programId, button) {
    const session = await current();
    const programPath = `/programs/?enroll=${encodeURIComponent(programId)}&lang=${language()}`;
    if (!session) {
      window.location.href = `/account/?next=${encodeURIComponent(programPath)}&lang=${language()}`;
      return;
    }
    const { data: existing, error: lookupError } = await client.from("enrollments").select("id,status").eq("user_id", session.user.id).eq("program_id", programId).maybeSingle();
    if (lookupError) throw lookupError;
    if (existing?.status === "ACTIVE") {
      window.location.href = `/library/?program=${encodeURIComponent(programId)}`;
      return;
    }
    if (existing?.status === "CANCELLED") {
      programRequestStatus(button, language() === "en" ? "Contact Kunsang Gar to request reactivation." : "Contacta a Kunsang Gar para solicitar la reactivación.", "error");
      return;
    }
    const { data: result, error } = await client.rpc("request_program_enrollment", { p_program_id: programId });
    if (error) throw error;
    if (result === "ACTIVE") {
      status(language() === "en" ? "Enrollment complete. Your program is ready." : "Inscripción completada. Ya puedes acceder al programa.", "success");
      window.location.assign(`/library/?program=${encodeURIComponent(programId)}`);
      return;
    }
    if (result === "CANCELLED") {
      programRequestStatus(button, language() === "en" ? "This request is closed. Contact the team for help." : "Esta solicitud está cerrada. Consulta al equipo para recibir ayuda.", "error");
      return;
    }
    if (result !== "PENDING") throw new Error("Unexpected enrollment status");
    programRequestStatus(button, language() === "en" ? "Your request is saved. Access remains pending until eligibility is verified." : "Tu solicitud quedó registrada. El acceso sigue pendiente de verificación.", "success");
    return true;
  }

  async function loadPrograms(target) {
    await renderProgramList(target);
  }

  async function programsPage() {
    const target = document.querySelector("[data-program-catalog]");
    if (!target) return;
    const showCatalogError = () => {
      target.innerHTML = `<div class="root-page-note" role="alert">${language() === "en" ? "Classes and programs could not be loaded." : "No se pudieron cargar las clases y los programas."}<div class="root-page-actions"><a class="btn small" href="/classes.html">${language() === "en" ? "Browse public classes" : "Ver clases públicas"}</a><a class="btn small secondary" href="${esc(location.pathname)}">${language() === "en" ? "Try again" : "Intentar de nuevo"}</a></div></div>`;
    };
    if (!client) { showCatalogError(); status("No fue posible cargar los programas. Inténtalo más tarde.", "error"); return; }
    try {
      const [programResult, eventResult] = await Promise.all([
        client.from("programs").select("*").eq("status", "PUBLISHED").order("created_at", { ascending: false }),
        client.from("events").select("*").eq("status", "PUBLISHED").eq("event_type", "CLASS").eq("registration_enabled", true).order("starts_at", { ascending: true })
      ]);
      if (programResult.error) throw programResult.error;
      if (eventResult.error) throw eventResult.error;
      const publishedPrograms = programResult.data || [];
      const session = await current();
      let activeProgramIds = new Set();
      let pendingProgramIds = new Set();
      if (session) {
        const { data: enrollments, error: enrollmentError } = await client.from("enrollments").select("program_id,status").eq("user_id", session.user.id).in("status", ["ACTIVE", "PENDING"]);
        if (enrollmentError) throw enrollmentError;
        activeProgramIds = new Set((enrollments || []).filter((row) => row.status === "ACTIVE").map((row) => row.program_id));
        pendingProgramIds = new Set((enrollments || []).filter((row) => row.status === "PENDING").map((row) => row.program_id));
      }
      const enrolledPrograms = publishedPrograms.filter((program) => activeProgramIds.has(program.id));
      const pendingPrograms = publishedPrograms.filter((program) => pendingProgramIds.has(program.id));
      const programs = publishedPrograms.filter((program) => canSelfEnroll(program) && !activeProgramIds.has(program.id) && !pendingProgramIds.has(program.id));
      const now = Date.now();
      const events = (eventResult.data || []).filter((event) => {
        const date = event.ends_at || event.starts_at;
        return date && new Date(date).getTime() >= now;
      });
      const sections = [];
      if (enrolledPrograms.length) sections.push(`<section class="programs-student-section" aria-labelledby="my-programs-heading"><h2 id="my-programs-heading">${language() === "en" ? "My programs" : "Mis programas"}</h2><div class="root-page-cards">${enrolledPrograms.map((program) => programCard(program, { enrolled: true })).join("")}</div></section>`);
      if (pendingPrograms.length) sections.push(`<section class="programs-student-section" aria-labelledby="pending-programs-heading"><h2 id="pending-programs-heading">${language() === "en" ? "Requests awaiting review" : "Solicitudes en revisión"}</h2><div class="root-page-cards">${pendingPrograms.map((program) => `<article class="root-page-card" id="program-${esc(program.id)}" tabindex="-1"><h3>${esc(localized(program, "title"))}</h3><p>${language() === "en" ? "Your request is saved. The team will review it before enabling access." : "Tu solicitud está registrada. El equipo la revisará antes de habilitar el acceso."}</p><div class="root-page-actions"><a class="btn small secondary" href="/account/">${language() === "en" ? "View my account" : "Ver mi cuenta"}</a></div></article>`).join("")}</div></section>`);
      const publicCards = [...events.map((event) => eventCard(event)), ...programs.map((program) => programCard(program))];
      if (publicCards.length) sections.push(`<section aria-labelledby="open-classes-heading"><h2 id="open-classes-heading">${language() === "en" ? "Open classes and programs" : "Clases y programas abiertos"}</h2><div class="root-page-cards">${publicCards.join("")}</div></section>`);
      if (!sections.length) sections.push(`<div class="root-page-note">${language() === "en" ? "No class registrations are open in this catalog right now. Browse all public classes and activities." : "No hay inscripciones abiertas en este catálogo por el momento. Consulta las clases y actividades públicas."}<div class="root-page-actions"><a class="btn small" href="/classes.html#sadhana">${language() === "en" ? "Browse public classes" : "Ver clases abiertas"}</a></div></div>`);
      target.innerHTML = sections.join("");
      if (/^#program-[0-9a-f-]{36}$/i.test(location.hash)) {
        const linkedProgram = document.getElementById(location.hash.slice(1));
        if (linkedProgram && target.contains(linkedProgram)) {
          linkedProgram.focus({ preventScroll: true });
          linkedProgram.scrollIntoView({ block: "start" });
        }
      }
      bindProgramRequests(target);
      const programId = new URLSearchParams(location.search).get("enroll");
      if (programId && session) {
        const cleanUrl = new URL(location.href);
        cleanUrl.searchParams.delete("enroll");
        history.replaceState(history.state, "", cleanUrl);
        const button = [...target.querySelectorAll("[data-enroll-program]")].find((el) => el.dataset.enrollProgram === programId);
        await runProgramRequest(programId, button);
      }
    } catch (error) { showCatalogError(); fail(error); }
  }

  function eventCard(event, past = false, campaignRegistration = false) {
    const title = localized(event, "title");
    const description = localized(event, "description");
    const format = localized(event, "format");
    const locationText = localized(event, "location");
    const formatter = new Intl.DateTimeFormat(language() === "en" ? "en-US" : "es-MX", eventDateOptions(event.location, "long", eventHasScheduledDuration(event)));
    const date = event.starts_at ? formatter.format(new Date(event.starts_at)) : "";
    const endDate = event.ends_at ? formatter.format(new Date(event.ends_at)) : "";
    const when = date && endDate && date !== endDate ? `${date} – ${endDate}` : date;
    const image = publicImageUrl(event.image_path);
    const registration = past ? "" : registrationIsOpen(event)
        ? (campaignRegistration
          ? `<a class="btn small" href="#visit-registration" data-visit-event="${esc(event.id)}">${language() === "en" ? "Register for this teaching" : "Inscribirme a esta enseñanza"}</a>`
          : `<a class="btn small" href="/class.html?slug=${encodeURIComponent(event.slug)}">${language() === "en" ? "Details and registration" : "Detalles e inscripción"}</a>`)
        : "";
    const typeLabel = event.event_type === "CLASS" ? (language() === "en" ? "Class" : "Clase") : event.event_type === "COMMUNITY" ? "Sangha" : (language() === "en" ? "Event" : "Evento");
    const teacher = localized(event, "teacher");
    const price = event.price_mxn != null ? new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(Number(event.price_mxn)) : "";
    return `<article class="root-page-card event-card">${image ? `<img class="event-card-image" src="${esc(image)}" alt="${esc(title)}" loading="lazy">` : ""}<span class="pill">${esc(typeLabel)}${format ? ` · ${esc(format)}` : ""}</span><h3>${esc(title)}</h3>${when ? `<p class="platform-meta">${esc(when)}${locationText ? ` · ${esc(locationText)}` : ""}</p>` : ""}${teacher ? `<p class="platform-meta">${language() === "en" ? "Teacher" : "Maestro"}: ${esc(teacher)}</p>` : ""}${price ? `<p class="platform-meta">${language() === "en" ? "Price" : "Precio"}: ${esc(price)}</p>` : ""}${description ? `<p>${esc(description)}</p>` : ""}${registration ? `<div class="root-page-actions">${registration}</div>` : ""}</article>`;
  }

  async function renderPendingClassPayments() {
    if (!client) return;
    const session = await current();
    if (!session) return;
    const dismissedKey = `kg-class-payment-reminder-dismissed:${session.user.id}`;
    if (sessionStorage.getItem(dismissedKey) === "1") return;
    let target = document.querySelector("[data-pending-class-payments]");
    if (!target) {
      target = document.createElement("div");
      target.dataset.pendingClassPayments = "";
      document.body.appendChild(target);
    }
    const { data, error } = await client.from("class_registrations").select("id,status,payment_status,events(title,title_en,slug,starts_at,registration_enabled,price_mxn,payment_url)").eq("user_id", session.user.id).order("created_at", { ascending: false });
    if (error) throw error;
    const pending = (data || []).filter((row) => ["PENDING", "APPROVED"].includes(row.status) && !["CONFIRMED", "WAIVED"].includes(row.payment_status) && registrationIsOpen(row.events));
    if (!pending.length) return;
    const entries = pending.map((row) => {
      const title = localized(row.events, "title") || (language() === "en" ? "Your class" : "Tu clase");
      const classHref = row.events?.slug ? `/class.html?slug=${encodeURIComponent(row.events.slug)}` : "/account/";
      const paymentUrl = classPaymentUrl(row.events, row.id, session.user.email);
      const provider = classPaymentProvider(row.events);
      const amount = hasConfiguredClassPrice(row.events) ? new Intl.NumberFormat(language() === "en" ? "en-US" : "es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 2 }).format(Number(row.events.price_mxn)) : "";
      const paymentAction = paymentUrl ? `<a class="btn small" href="${esc(paymentUrl)}" target="_blank" rel="noopener noreferrer">${language() === "en" ? `Continue to ${provider} ↗` : `Continuar a ${provider} ↗`}</a>` : `<span class="platform-meta">${language() === "en" ? "Payment details pending configuration" : "Pago pendiente de configuración"}</span>`;
      return `<li><strong>${esc(title)}</strong>${amount ? `<span class="platform-meta">${language() === "en" ? `Configured amount: ${esc(amount)}` : `Monto configurado: ${esc(amount)}`}</span>` : ""}<div class="class-payment-nudge-actions"><a href="${esc(classHref)}">${language() === "en" ? "Return to class details" : "Volver a los detalles de la clase"}</a>${paymentAction}</div></li>`;
    }).join("");
    target.innerHTML = `<aside class="class-payment-nudge" role="region" aria-live="polite" aria-label="${language() === "en" ? "Your pending class registration" : "Tu inscripción pendiente"}"><button class="class-payment-nudge-close" type="button" aria-label="${language() === "en" ? "Dismiss payment reminder for this session" : "Cerrar recordatorio durante esta sesión"}" title="${language() === "en" ? "Dismiss for this session" : "Cerrar por esta sesión"}">×</button><div class="class-payment-nudge-inner"><div><p class="eyebrow">${language() === "en" ? "Registration in progress" : "Inscripción en curso"}</p><p>${language() === "en" ? "Your class request is saved. Payment options appear when configured." : "Tu solicitud está guardada. Las opciones de pago aparecerán cuando estén configuradas."}</p><ul>${entries}</ul></div><a class="class-payment-nudge-account" href="/account/">${language() === "en" ? "My account" : "Mi cuenta"}</a></div></aside>`;
    target.querySelector(".class-payment-nudge-close")?.addEventListener("click", () => {
      sessionStorage.setItem(dismissedKey, "1");
      target.remove();
      document.body.classList.remove("has-pending-class-payment");
    });
    document.body.classList.add("has-pending-class-payment");
  }

  async function syncAccountNavigation() {
    const session = await current();
    const navLink = document.querySelector(".nav-cta");
    if (navLink) {
      if (!session) {
        navLink.href = "/account/";
        navLink.textContent = language() === "en" ? "Sign in" : "Acceso";
      } else {
        const me = await profile(session.user.id);
        const admin = ["ADMIN", "CONTENT_MANAGER"].includes(me?.role);
        navLink.href = admin ? "/admin/" : "/account/";
        navLink.textContent = admin
          ? (language() === "en" ? "Administration" : "Administración")
          : (language() === "en" ? "My account" : "Mi cuenta");
      }
    }
    const page = document.body.dataset.platformPage;
    if (session && !["account", "class", "admin-login"].includes(page)) {
      await renderPendingClassPayments();
    }
  }

  async function registerForClass(eventId) {
    const session = await current();
    const event = await client.from("events").select("slug,title,registration_enabled,price_mxn,payment_url").eq("id", eventId).eq("status", "PUBLISHED").maybeSingle();
    if (event.error) throw event.error;
    if (!event.data) throw new Error(language() === "en" ? "This class is no longer available." : "La clase ya no está disponible.");
    if (!registrationIsOpen(event.data)) throw new Error(language() === "en" ? "Registration is not open for this activity." : "La inscripción no está abierta para esta actividad.");
    if (!session) {
      const next = `/class.html?slug=${encodeURIComponent(event.data.slug)}&register=1`;
      window.location.href = `/account/?next=${encodeURIComponent(next)}`;
      return;
    }
    const { data: existing, error: lookupError } = await client.from("class_registrations").select("id,status,payment_status").eq("event_id", eventId).eq("user_id", session.user.id).maybeSingle();
    if (lookupError) throw lookupError;
    if (existing) {
      if (existing.payment_status === "CONFIRMED" || existing.payment_status === "WAIVED") {
        status(language() === "en" ? (existing.status === "APPROVED" ? "Payment verified. Your access is approved." : "Payment verified. Access is syncing.") : (existing.status === "APPROVED" ? "Pago verificado. Tu acceso está aprobado." : "Pago verificado. El acceso se está sincronizando."));
      } else {
        const paymentUrl = classPaymentUrl(event.data, existing.id, session.user.email);
        const provider = classPaymentProvider(event.data);
        status(language() === "en" ? (existing.status === "APPROVED" ? "Your request is approved; payment confirmation is still required." : paymentUrl ? `Your request is saved. Continue to ${provider}; access remains pending until payment is verified.` : "Your request is saved. Payment details are not configured yet; no payment has been requested.") : (existing.status === "APPROVED" ? "Tu solicitud está aprobada; espera la confirmación del pago." : paymentUrl ? `Tu solicitud está registrada. Continúa a ${provider}; el acceso seguirá pendiente hasta verificar el pago.` : "Tu solicitud está registrada. Los datos de pago aún no están configurados; no se ha solicitado ningún pago."));
        window.location.assign(paymentUrl || "/account/");
      }
      return;
    }
    const { data: registration, error } = await client.from("class_registrations").insert({ event_id: eventId, user_id: session.user.id }).select("id").single();
    if (error) throw error;
    const paymentUrl = classPaymentUrl(event.data, registration.id, session.user.email);
    if (paymentUrl) {
      const provider = classPaymentProvider(event.data);
      status(language() === "en" ? `Request saved. Continue to ${provider}; access remains pending until payment is verified.` : `Solicitud enviada. Continúa a ${provider}; el acceso seguirá pendiente hasta verificar el pago.`);
      window.location.assign(paymentUrl);
    } else {
      status(language() === "en" ? "Request saved. Payment details are not configured yet; no payment has been requested." : "Solicitud enviada. Los datos de pago aún no están configurados; no se ha solicitado ningún pago.", "success");
      window.location.assign("/account/");
    }
  }

  async function classDetailPage() {
    const target = document.querySelector("[data-class-detail]");
    if (!target || !client) return;
    const params = new URLSearchParams(location.search);
    const slug = params.get("slug");
    if (!slug) { target.textContent = language() === "en" ? "This class could not be found." : "No se encontró esta clase."; return; }
    const { data: event, error } = await client.from("events").select("*").eq("slug", slug).eq("status", "PUBLISHED").maybeSingle();
    if (error) throw error;
    if (!event) { target.textContent = language() === "en" ? "This class is unavailable." : "Esta clase no está disponible."; return; }
    const title = localized(event, "title");
    document.title = `${title} | Kunsang Gar`;
    const description = localized(event, "description");
    const format = localized(event, "format");
    const locationText = localized(event, "location");
    const teacher = localized(event, "teacher");
    const image = publicImageUrl(event.image_path);
    const includeTime = eventHasScheduledDuration(event);
    const date = event.starts_at ? fmtDate(event.starts_at, event.location, includeTime) : "";
    const end = event.ends_at ? fmtDate(event.ends_at, event.location, includeTime) : "";
    const when = date && end && date !== end ? `${date} – ${end}` : date;
    const price = event.price_mxn != null ? new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(Number(event.price_mxn)) : "";
    const paymentUrl = classPaymentUrl(event, "", "");
    const paymentProvider = classPaymentProvider(event);
    const paymentReady = Boolean(paymentUrl);
    const registrationAction = registrationIsOpen(event)
        ? `<p>${paymentReady ? (language() === "en" ? `Continue to ${paymentProvider}. Access remains pending until the payment is verified; returning here does not confirm it.` : `Continúa a ${paymentProvider}. El acceso seguirá pendiente hasta verificar el pago; volver aquí no lo confirma.`) : (language() === "en" ? "Registration is available. Payment details are not configured yet, so this request will be saved without starting a payment." : "La inscripción está disponible. Los datos de pago aún no están configurados; la solicitud se guardará sin iniciar un cobro.")}</p><button class="btn" type="button" data-register-class data-event-id="${esc(event.id)}">${language() === "en" ? (paymentReady ? `Request registration and continue to ${paymentProvider}` : "Request registration") : (paymentReady ? `Solicitar inscripción y continuar a ${paymentProvider}` : "Solicitar inscripción")}</button><p><a href="/account/">${language() === "en" ? "View my account and registrations" : "Ver mi cuenta e inscripciones"}</a></p>`
         : registrationHasEnded(event)
          ? `<p>${language() === "en" ? "This event has ended. Registration is closed." : "Este evento ya terminó. La inscripción está cerrada."}</p><p><a href="/account/">${language() === "en" ? "View my account and registrations" : "Ver mi cuenta e inscripciones"}</a></p>`
          : `<p>${language() === "en" ? "Registration is not open yet." : "El registro aún no está abierto."}</p>`;
    target.innerHTML = `${image ? `<img class="event-card-image" src="${esc(image)}" alt="${esc(title)}">` : ""}<p class="eyebrow">${language() === "en" ? "Class" : "Clase"}</p><h1>${esc(title)}</h1>${when ? `<p class="platform-meta">${esc(when)}</p>` : ""}${teacher ? `<p><strong>${language() === "en" ? "Teacher:" : "Maestro:"}</strong> ${esc(teacher)}</p>` : ""}${format ? `<p><strong>${language() === "en" ? "Format:" : "Modalidad:"}</strong> ${esc(format)}</p>` : ""}${locationText ? `<p><strong>${language() === "en" ? "Location:" : "Lugar:"}</strong> ${esc(locationText)}</p>` : ""}${price ? `<p><strong>${language() === "en" ? "Price:" : "Precio:"}</strong> ${esc(price)}</p>` : ""}${description ? `<p>${esc(description)}</p>` : ""}<div data-platform-status class="root-page-note" hidden role="status" aria-live="polite"></div>${registrationAction}`;
    document.querySelector("[data-register-class]")?.addEventListener("click", async (clickEvent) => {
      const button = clickEvent.currentTarget;
      button.disabled = true;
      try { await registerForClass(event.id); }
      catch (error) { button.disabled = false; fail(error); }
    });
    const session = await current();
    if (session && registrationIsOpen(event)) {
      const { data: registration, error: registrationError } = await client.from("class_registrations").select("id,status,payment_status").eq("event_id", event.id).eq("user_id", session.user.id).maybeSingle();
      if (registrationError) throw registrationError;
      const button = document.querySelector("[data-register-class]");
      if (registration) {
        const paid = ["CONFIRMED", "WAIVED"].includes(registration.payment_status);
        const closed = ["REJECTED", "CANCELLED"].includes(registration.status);
        status(language() === "en"
          ? (closed ? "This request is closed. Contact the team if you need help." : paid ? (registration.status === "APPROVED" ? "Payment verified and access approved." : "Payment verified. Access is syncing.") : paymentReady ? `Your request is saved. Continue to ${paymentProvider}; access remains pending until payment is verified.` : "Your request is saved. Payment details are not configured yet; no payment has been requested.")
          : (closed ? "Esta solicitud está cerrada. Contacta al equipo si necesitas ayuda." : paid ? (registration.status === "APPROVED" ? "Pago verificado y acceso aprobado." : "Pago verificado. El acceso se está sincronizando.") : paymentReady ? `Solicitud registrada. Continúa a ${paymentProvider}; el acceso seguirá pendiente hasta verificar el pago.` : "Solicitud registrada. Los datos de pago aún no están configurados y no se ha iniciado un cobro."));
        if (button) {
          const statefulButton = button.cloneNode(true);
          button.replaceWith(statefulButton);
          statefulButton.textContent = language() === "en" ? (closed ? "Request closed" : paid ? (registration.status === "APPROVED" ? (event.program_id ? "Open my materials" : "View my registration") : "Syncing access") : paymentReady ? `Continue to ${paymentProvider}` : "Registration saved") : (closed ? "Solicitud cerrada" : paid ? (registration.status === "APPROVED" ? (event.program_id ? "Acceder a mis materiales" : "Ver mi inscripción") : "Sincronizando acceso") : paymentReady ? `Continuar a ${paymentProvider}` : "Inscripción registrada");
          if (closed) {
            statefulButton.disabled = true;
            const contactLink = document.createElement("a");
            contactLink.className = "btn secondary";
            contactLink.href = "/contact.html";
            contactLink.textContent = language() === "en" ? "Contact the team" : "Contactar al equipo";
            statefulButton.after(contactLink);
          } else if (paid) {
            statefulButton.disabled = registration.status !== "APPROVED";
            if (registration.status === "APPROVED") statefulButton.addEventListener("click", () => { window.location.href = event.program_id ? `/library/?program=${encodeURIComponent(event.program_id)}` : "/account/"; });
          } else if (paymentReady) statefulButton.addEventListener("click", () => { window.location.assign(classPaymentUrl(event, registration.id, session.user.email)); });
          else statefulButton.disabled = true;
        }
      }
    }
    if (params.get("register") === "1" && !registrationHasEnded(event)) await registerForClass(event.id).catch(fail);
  }

  function testimonialCopy(row, english) {
    // Editorial corrections are keyed to the exact published source, so future CMS edits win.
    const zulema = "Mi profunda gratitud al Maestro por su guía compasiva, y a la Sangha por ser el refugio y el espejo en este camino del Dharma. Gracias a sus enseñanzas y su presencia, hoy camino con la mente más clara, el corazón más abierto y una paz profunda en mi vida. Que el mérito de estas enseñanzas se extienda a todos los seres sintientes.";
    const mayela = "Mi experiencia de pertenecer a kungsang gar México ha sido una experiencia llena de matices que han enriquecido mi vida , sobre todo la cercanía de poder compartir con un maestro del nivel de Geshe Dangson ha sido una gran experiencia que ha disipado dudas y enriquecido mi experiencia en la práctica de meditación y también como persona .";
    if (row.name === "Mayela" && row.body === mayela) {
      if (!english) return { text: "Mi experiencia de pertenecer a Kunsang Gar México ha estado llena de matices que han enriquecido mi vida. Sobre todo, la cercanía de poder compartir con un maestro del nivel de Geshe Dangsong ha disipado mis dudas y me ha enriquecido tanto en mi práctica de meditación como en lo personal.", lang: "es" };
      if (!row.body_en?.trim() || row.body_en.trim() === '\"My experience belonging to Kungsang Gar Mexico has been full of nuances that have enriched my life. Above all, the closeness of being able to share with a master of Geshe Dangson\'s level has been a great experience that has dispelled doubts and enriched my experience in meditation practice, as well as as a person.\"') {
        return { text: "Being part of Kunsang Gar Mexico has enriched my life in many ways. Above all, spending time with a teacher of Geshe Dangsong’s caliber has helped clear up my doubts and enriched both my meditation practice and my life as a person.", lang: "en" };
      }
    }
    if (english && row.body_en?.trim()) {
      const text = row.body_en.trim();
      return { text: row.name === "Roberto Vargas" ? text.replace("I met Master Gehe Dangsong.", "I met Master Geshe Dangsong.") : text, lang: "en" };
    }
    if (english && row.name === "Zulema Toriz (Sherab Zangmo)" && row.body === zulema) {
      return { text: "I am deeply grateful to the Teacher for his compassionate guidance, and to the Sangha for being a refuge and a mirror on this path of Dharma. Thanks to his teachings and his presence, I now walk with a clearer mind, a more open heart, and a deep peace in my life. May the merit of these teachings extend to all sentient beings.", lang: "en" };
    }
    return { text: row.body?.trim() || "", lang: "es" };
  }

  async function renderTestimonials(target) {
    const { data, error } = await client.from("testimonials").select("name,country,body,body_en,image_path").eq("status", "PUBLISHED").order("sort_order", { ascending: true }).order("created_at", { ascending: true });
    if (error) throw error;
    target.innerHTML = (data || []).map((row) => {
      const image = publicImageUrl(row.image_path);
      const english = language() === "en";
      const quote = testimonialCopy(row, english);
      const country = english ? (row.country === "España" ? "Spain" : row.country === "México" ? "Mexico" : row.country) : row.country;
      return `<article class="root-page-card testimonial-card" data-i18n-skip>${image ? `<img class="testimonial-image" src="${esc(image)}" alt="${esc(row.name)}" loading="lazy">` : ""}<blockquote lang="${quote.lang}">${esc(quote.text)}</blockquote><p class="platform-meta"><strong>${esc(row.name)}</strong>${country ? ` · ${esc(country)}` : ""}</p></article>`;
    }).join("");
  }

  async function renderEvents(target, { past = false, type = null } = {}) {
    let query = client.from("events").select("*").eq("status", "PUBLISHED").order("starts_at", { ascending: !past });
    if (type) query = query.eq("event_type", type);
    const { data, error } = await query;
    if (error) throw error;
    const now = Date.now();
    const rows = (data || []).filter((event) => {
      const date = event.ends_at || event.starts_at;
      return past ? Boolean(date && new Date(date).getTime() < now) : Boolean(date && new Date(date).getTime() >= now);
    });
    const campaignRegistration = target.hasAttribute("data-upcoming-events");
    target.innerHTML = rows.length ? rows.map((event) => eventCard(event, past, campaignRegistration)).join("") : `<div class="root-page-note">${language() === "en" ? (past ? "Past events will appear here." : "New classes and activities will be announced here.") : (past ? "Aquí aparecerán los eventos pasados." : "Aquí se anunciarán las próximas clases y actividades.")}</div>`;
    if (campaignRegistration) {
      const form = document.querySelector("[data-visit-registration]");
      const select = form?.querySelector("select[name='event_id']");
      const submit = form?.querySelector("button[type='submit']");
      const offerings = rows.filter(registrationIsOpen);
      if (select) {
        const empty = language() === "en" ? "No registrations are open right now" : "No hay inscripciones abiertas por el momento";
        select.innerHTML = `<option value="">${offerings.length ? (language() === "en" ? "Choose a teaching" : "Elige una enseñanza") : empty}</option>` + offerings.map((event) => {
          const title = localized(event, "title");
          const formatter = new Intl.DateTimeFormat(language() === "en" ? "en-US" : "es-MX", eventDateOptions(event.location, "long", eventHasScheduledDuration(event)));
          const date = event.starts_at ? formatter.format(new Date(event.starts_at)) : "";
          return `<option value="${esc(event.id)}">${esc(title)}${date ? ` · ${esc(date)}` : ""}</option>`;
        }).join("");
      }
      if (submit) submit.disabled = offerings.length === 0;
      target.querySelectorAll("[data-visit-event]").forEach((link) => link.addEventListener("click", () => {
        if (select) select.value = link.dataset.visitEvent;
      }));
      form?.addEventListener("submit", async (submitEvent) => {
        submitEvent.preventDefault();
        const eventId = select?.value;
        if (!eventId) return;
        if (submit) submit.disabled = true;
        try { await registerForClass(eventId); }
        catch (error) { fail(error); }
        finally { if (submit) submit.disabled = false; }
      });
    }
  }

  async function renderGallery(target) {
    const { data, error } = await client.from("gallery_items").select("*").eq("status", "PUBLISHED").is("album_id", null).order("sort_order", { ascending: true }).order("created_at", { ascending: true });
    if (error) throw error;
    target.innerHTML = (data || []).map((item) => {
      const title = localized(item, "title");
      const alt = localized(item, "alt_text") || title;
      const image = publicImageUrl(item.image_path);
      return image ? `<figure><img src="${esc(image)}" alt="${esc(alt || title)}" loading="lazy"></figure>` : "";
    }).join("");
  }

  async function renderSanghaAlbums(target) {
    const { data: albums, error } = await client.from("gallery_albums").select("*, events(title,starts_at,ends_at,location)").eq("status", "PUBLISHED").order("sort_order", { ascending: true }).order("created_at", { ascending: true });
    if (error) throw error;
    const visibleAlbums = albums || [];
    if (!visibleAlbums.length) {
      const { data: photos, error: photosError } = await client.from("gallery_items").select("title,title_en,description,description_en,alt_text,alt_text_en,image_path").eq("status", "PUBLISHED").is("album_id", null).order("sort_order", { ascending: true }).order("created_at", { ascending: true });
      if (photosError) throw photosError;
      if (!photos?.length && !album.cover_image_path) return null;
      const photoMarkup = (photos || []).map((photo) => {
        const title = localized(photo, "title") || photo.title || "";
        const description = localized(photo, "description") || photo.description || "";
        const alt = localized(photo, "alt_text") || photo.alt_text || title;
        const url = publicImageUrl(photo.image_path);
        return url ? `<figure><img src="${esc(url)}" alt="${esc(alt)}" loading="lazy">${description ? `<figcaption>${esc(description)}</figcaption>` : ""}</figure>` : "";
      }).join("");
      target.innerHTML = photoMarkup
        ? `<div class="sangha-album-photos">${photoMarkup}</div>`
        : `<div class="root-page-note">${language() === "en" ? "Community activity albums will appear here." : "Aquí aparecerán los álbumes de las actividades de la comunidad."}</div>`;
      return;
    }
    const groups = await Promise.all(visibleAlbums.map(async (album) => {
      const { data: photos, error: photosError } = await client.from("gallery_items").select("title,title_en,description,description_en,alt_text,alt_text_en,image_path,sort_order").eq("album_id", album.id).eq("status", "PUBLISHED").order("sort_order", { ascending: true }).order("created_at", { ascending: true });
      if (photosError) throw photosError;
      const event = album.events;
      const coverPath = album.cover_image_path || photos?.[0]?.image_path;
      const cover = publicImageUrl(coverPath);
      const remainingPhotos = (photos || []).filter((photo) => photo.image_path !== coverPath);
      const context = [event?.title, event?.starts_at ? fmtDate(event.starts_at, event.location, eventHasScheduledDuration(event)) : "", event?.location].filter(Boolean).join(" · ");
      const photoMarkup = remainingPhotos.map((photo) => {
        const title = localized(photo, "title") || photo.title || "";
        const description = localized(photo, "description") || photo.description || "";
        const alt = localized(photo, "alt_text") || photo.alt_text || title;
        const url = publicImageUrl(photo.image_path);
        return url ? `<figure><img src="${esc(url)}" alt="${esc(alt)}" loading="lazy">${description ? `<figcaption>${esc(description)}</figcaption>` : ""}</figure>` : "";
      }).join("");
      const description = localized(album, "description") || album.description || "";
      const title = localized(album, "title") || album.title;
      return `<article class="sangha-album${cover ? "" : " sangha-album-text-only"}">${cover ? `<div class="sangha-album-cover"><img src="${esc(cover)}" alt="${esc(title)}" loading="lazy"></div>` : ""}<div class="sangha-album-copy"><p class="eyebrow">${language() === "en" ? "Community activity" : "Actividad de la comunidad"}</p><h3>${esc(title)}</h3>${context ? `<p class="sangha-album-meta">${esc(context)}</p>` : ""}${description ? `<p>${esc(description)}</p>` : ""}</div>${photoMarkup ? `<div class="sangha-album-photos">${photoMarkup}</div>` : ""}</article>`;
    }));
    target.innerHTML = groups.filter(Boolean).join("") || `<div class="root-page-note">${language() === "en" ? "There are no published albums at the moment." : "No hay álbumes publicados por el momento."}</div>`;
  }

  async function publicClassesPage() {
    const eventTarget = document.querySelector("[data-public-classes]");
    const programTarget = document.querySelector("[data-public-programs]");
    const upcomingTarget = document.querySelector("[data-upcoming-events]");
    const pastTargets = document.querySelectorAll("[data-past-events]");
    const galleryTarget = document.querySelector("[data-gallery-items]");
    const sanghaGalleryTarget = document.querySelector("[data-sangha-gallery]");
    const testimonialsTarget = document.querySelector("[data-testimonials]");
    if (!client) {
      if (upcomingTarget) {
        const select = document.querySelector("[data-visit-registration] select[name='event_id']");
        const submit = document.querySelector("[data-visit-registration] button[type='submit']");
        if (select) select.innerHTML = `<option value="">${language() === "en" ? "Registration is temporarily unavailable" : "El registro no está disponible por el momento"}</option>`;
        if (submit) submit.disabled = true;
        status(language() === "en" ? "The registration service could not be reached. Please try again later." : "No fue posible conectar con el servicio de inscripción. Inténtalo más tarde.", "error");
      }
      return;
    }
    const tasks = [];
    if (eventTarget) tasks.push(renderEvents(eventTarget, { type: "CLASS" }));
    if (upcomingTarget) tasks.push(renderEvents(upcomingTarget));
    pastTargets.forEach((target) => tasks.push(renderEvents(target, { past: true })));
    if (programTarget) tasks.push(renderProgramList(programTarget, { selfEnrollOnly: true }));
    if (galleryTarget) tasks.push(renderGallery(galleryTarget));
    if (sanghaGalleryTarget) tasks.push(renderSanghaAlbums(sanghaGalleryTarget));
    if (testimonialsTarget) tasks.push(renderTestimonials(testimonialsTarget));
    const results = await Promise.allSettled(tasks);
    results.filter((result) => result.status === "rejected").forEach((result) => fail(result.reason));
  }

  async function libraryPage() {
    const target = document.querySelector("[data-library]");
    if (!target) return;
    if (!client) { status("No fue posible cargar los recursos. Inténtalo más tarde.", "error"); return; }
    try {
      const params = new URLSearchParams(location.search);
      let query = client.from("content_items").select("id,title,title_en,description,description_en,content_type,access_level,storage_path,external_url,programs(title,title_en)").eq("status", "PUBLISHED").order("created_at", { ascending: false });
      if (params.get("program")) query = query.eq("program_id", params.get("program"));
      const { data, error } = await query;
      if (error) throw error;
      const session = await current();
      let hasActiveProgramEnrollment = false;
      if (session && params.get("program")) {
        const { data: enrollment, error: enrollmentError } = await client.from("enrollments").select("id").eq("user_id", session.user.id).eq("program_id", params.get("program")).eq("status", "ACTIVE").maybeSingle();
        if (enrollmentError) throw enrollmentError;
        hasActiveProgramEnrollment = Boolean(enrollment);
      }
      const rows = [];
      const availableItems = data || [];
      for (const item of availableItems) {
        let href = item.external_url || "";
        if (item.storage_path && (session || item.access_level === "PUBLIC")) {
          const signed = await client.storage.from(bucket).createSignedUrl(item.storage_path, 300);
          if (!signed.error) href = signed.data.signedUrl;
        }
        const typeLabels = language() === "en" ? { VIDEO: "Video", AUDIO: "Audio", PDF: "PDF", TEXT: "Text", OTHER: "Resource" } : { VIDEO: "Video", AUDIO: "Audio", PDF: "PDF", TEXT: "Texto", OTHER: "Recurso" };
        rows.push(`<article class="root-page-card"><span class="pill">${esc(typeLabels[item.content_type] || "Recurso")}</span><h3>${esc(localized(item, "title"))}</h3>${localized(item, "description") ? `<p>${esc(localized(item, "description"))}</p>` : ""}${item.programs ? `<p class="platform-meta">${esc(localized(item.programs, "title"))}</p>` : ""}${href ? `<a class="btn small" href="${esc(href)}" target="_blank" rel="noopener">${language() === "en" ? "Open resource" : "Abrir recurso"}</a>` : `<span class="platform-locked">${language() === "en" ? "Not available right now." : "No disponible en este momento."}</span>`}</article>`);
      }
      if (rows.length) target.innerHTML = rows.join("");
      else if (params.get("program")) target.innerHTML = `<div class="root-page-note">${session
        ? (hasActiveProgramEnrollment
          ? (language() === "en" ? "Your enrollment is active, but no study materials have been published for this program yet." : "Tu inscripción está activa, pero aún no hay materiales de estudio publicados para este programa.")
          : (language() === "en" ? "You do not have access to this program's materials yet. Check your registration in your account; access opens after Stripe confirms the configured class amount." : "Aún no tienes acceso a los materiales de este programa. Consulta tu inscripción en tu cuenta; el acceso se activa cuando Stripe confirma el importe configurado de la clase."))
        : (language() === "en" ? "Sign in to check materials for this program. Access is available after Stripe confirms the class amount or the team records an authorized waiver." : "Inicia sesión para consultar los materiales de este programa. El acceso se activa cuando Stripe confirma el importe de la clase o el equipo registra una exención autorizada.")}
        <div class="root-page-actions"><a class="btn small" href="/account/">${language() === "en" ? "My account and requests" : "Mi cuenta e inscripciones"}</a><a class="btn small secondary" href="/programs/">${language() === "en" ? "Back to my programs" : "Volver a mis programas"}</a></div></div>`;
      // Keep the curated public brochures and student access card already in the page when no CMS resource is published.
    } catch (error) { fail(error); }
  }

  window.KunsangGar = { client, cfg, esc, slugify, fmtDate, status, fail, current, profile, guard, login, register, loadPrograms, bucket, siteMediaBucket };
  async function boot() {
    try {
      const path = location.pathname;
      if (document.body.dataset.protected === "admin" && !path.startsWith("/admin/login/")) {
        const access = await guard("ADMIN");
        if (!access) return;
      }
      if (document.body.dataset.platformPage === "account" || path.startsWith("/account")) await accountPage();
      if (document.body.dataset.platformPage === "admin-login") await adminLoginPage();
      if (document.body.dataset.platformPage === "programs" || path.startsWith("/programs")) {
        const results = await Promise.allSettled([programsPage()]);
        results.filter((result) => result.status === "rejected").forEach((result) => fail(result.reason));
      }
      if (document.body.dataset.platformPage === "library" || path.startsWith("/library")) await libraryPage();
      if (path === "/class.html") await classDetailPage();
      if (["home", "classes", "events", "sangha"].includes(document.body.dataset.platformPage) || document.querySelector("[data-public-classes],[data-public-programs],[data-upcoming-events],[data-past-events],[data-gallery-items],[data-sangha-gallery]")) await publicClassesPage();
      await syncAccountNavigation();
    } catch (error) {
      const loading = document.querySelector("[data-account-loading]");
      if (loading && !loading.hidden) {
        loading.hidden = true;
        document.querySelector("[data-login-box]")?.removeAttribute("hidden");
        loginView();
      }
      fail(error);
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true }); else boot();
})();
