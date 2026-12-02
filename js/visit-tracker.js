(() => {
  "use strict";

  if (window.__megaroadVisitTrackerLoaded) return;
  window.__megaroadVisitTrackerLoaded = true;

  // Keep this URL in sync with the Trivia Apps Script deployment.
  const VISIT_API_URL = "https://script.google.com/macros/s/AKfycby-nzIrx6g3ekYuE7feHeAQkk59wCddwv5PMgkGNBx0SDTLhu8xgHQsgeoasWMdU8X_aw/exec";
  const VISITOR_KEY = "megaroad_visitor_id_v1";
  const SESSION_KEY = "megaroad_session_id_v1";
  const EXCLUDED_KEY = "megaroad_visits_excluded_v1";

  function randomId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
  }

  function applyTrackingPreference() {
    const preference = new URLSearchParams(location.search).get("visitTracking");
    if (preference === "off") localStorage.setItem(EXCLUDED_KEY, "1");
    if (preference === "on") localStorage.removeItem(EXCLUDED_KEY);
    return localStorage.getItem(EXCLUDED_KEY) === "1";
  }

  function getIds() {
    let visitorId = localStorage.getItem(VISITOR_KEY);
    const isNewVisitor = !visitorId;
    if (!visitorId) {
      visitorId = randomId();
      localStorage.setItem(VISITOR_KEY, visitorId);
    }

    let sessionId = sessionStorage.getItem(SESSION_KEY);
    if (!sessionId) {
      sessionId = randomId();
      sessionStorage.setItem(SESSION_KEY, sessionId);
    }
    return { visitorId, sessionId, visitorType: isNewVisitor ? "Nuevo" : "Recurrente" };
  }

  function safeReferrer() {
    if (!document.referrer) return "";
    try {
      const url = new URL(document.referrer);
      return `${url.origin}${url.pathname}`.slice(0, 500);
    } catch {
      return "";
    }
  }

  async function getApproximateLocation() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch("https://ipwho.is/?fields=success,country_code,country,region,city", {
        cache: "no-store",
        signal: controller.signal
      });
      if (!response.ok) return {};
      const data = await response.json();
      if (!data || !data.success) return {};
      return {
        city: data.city || "",
        region: data.region || "",
        country: data.country || "",
        countryCode: data.country_code || ""
      };
    } catch {
      return {};
    } finally {
      clearTimeout(timeout);
    }
  }

  async function recordPageView() {
    try {
      if (applyTrackingPreference()) return;
      const ids = getIds();
      const locationData = await getApproximateLocation();
      const payload = {
        tipo: "visita",
        ...ids,
        page: location.pathname.slice(0, 500),
        title: document.title.slice(0, 200),
        referrer: safeReferrer(),
        city: locationData.city || "",
        region: locationData.region || "",
        country: locationData.country || "",
        countryCode: locationData.countryCode || "",
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
        language: navigator.language || ""
      };

      await fetch(VISIT_API_URL, {
        method: "POST",
        mode: "no-cors",
        keepalive: true,
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      });
    } catch {
      // Analytics errors must never interrupt the page.
    }
  }

  recordPageView();
})();
