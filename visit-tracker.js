(() => {
  "use strict";

  if (window.__megaroadVisitTrackerLoaded) return;
  window.__megaroadVisitTrackerLoaded = true;

  // Visit logging endpoint deployed as a Google Apps Script web app.
  const VISIT_API_URL = "https://script.google.com/macros/s/AKfycbyFXzEglcNDCV6Gpx8kAW5MX7pqDbjNU3BW6eFzkO9QKMXTFxV3SqT1V1O4o_clsNrfCg/exec";
  const VISITOR_KEY = "megaroad_visitor_id_v1";
  const SESSION_KEY = "megaroad_session_id_v1";

  function randomId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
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

      const visitUrl = new URL(VISIT_API_URL);
      Object.entries(payload).forEach(([key, value]) => visitUrl.searchParams.set(key, String(value)));
      visitUrl.searchParams.set("_", Date.now().toString());
      await fetch(visitUrl, { method: "GET", mode: "no-cors", cache: "no-store", keepalive: true });
    } catch (error) {
      console.error("No se pudo registrar la visita:", error);
    }
  }

  recordPageView();
})();