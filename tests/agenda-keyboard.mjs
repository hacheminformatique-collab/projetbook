#!/usr/bin/env node
// Run after a production build; requires a locally installed Google Chrome.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preview } from "vite";

const server = await preview({ base: "/masalledereception/", preview: { host: "127.0.0.1", port: 0 } });
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const profile = await mkdtemp(join(tmpdir(), "bookili-agenda-keyboard-"));
const chrome = spawn("google-chrome", [
  "--headless", "--no-sandbox", "--disable-dev-shm-usage", "--remote-debugging-pipe",
  `--user-data-dir=${profile}`, "about:blank",
], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });

let id = 0;
let buffer = "";
let sessionId;
const pending = new Map();
function send(method, params = {}, session = sessionId) {
  return new Promise((resolve, reject) => {
    const requestId = ++id;
    const timeout = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error(`Chrome did not respond to ${method}`));
    }, 6000);
    pending.set(requestId, (message) => {
      clearTimeout(timeout);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    });
    chrome.stdio[3].write(`${JSON.stringify({ id: requestId, method, params, sessionId: session })}\0`);
  });
}
chrome.stdio[4].on("data", (chunk) => {
  buffer += chunk.toString();
  const messages = buffer.split("\0");
  buffer = messages.pop();
  for (const raw of messages) {
    const message = JSON.parse(raw);
    const callback = pending.get(message.id);
    if (callback) { pending.delete(message.id); callback(message); }
  }
});
async function evaluate(expression) {
  const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
async function waitFor(expression) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await evaluate(expression)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Not found: ${expression}`);
}
function setInput(selector, value) {
  return evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value").set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event(input.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  })()`);
}
async function key(value) {
  const windowsVirtualKeyCode = { Enter: 13, Escape: 27, ArrowUp: 38, ArrowDown: 40 }[value];
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: value, code: value, windowsVirtualKeyCode });
  if (value === "Enter") await send("Input.dispatchKeyEvent", { type: "char", key: value, code: value, text: "\r", windowsVirtualKeyCode });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: value, code: value, windowsVirtualKeyCode });
}

try {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  ({ sessionId } = await send("Target.attachToTarget", { targetId, flatten: true }));
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    const OriginalDate = Date;
    window.Date = class extends OriginalDate {
      constructor(...args) { super(...(args.length ? args : ["2026-11-19T09:30:45Z"])); }
      static now() { return new OriginalDate("2026-11-19T09:30:45Z").valueOf(); }
    };
    const originalFetch = window.fetch;
    let clientNote = "Préférence salon";
    window.clientFields = [
      { id: 31, label: "Dernier soin", type: "date", active: true, required: false },
      { id: 32, label: "Appeler avant la visite", type: "yes_no", active: true, required: false },
      { id: 33, label: "Désactivé", type: "text", active: false, required: true },
    ];
    window.salonServices = [];
    window.priceHistory = [];
    window.priceAttempts = [];
    window.waitlistEntries = [];
    window.waitlistEnabled = false;
    window.appointmentMutations = 0;
    window.cashRequests = [];
    window.staffSaveBody = null;
    window.agendaPauses = false;
    window.agendaDisplay = {
      showTime: true, showClient: true, showServices: true, showNote: true, showAddButton: true, showColors: true,
      fieldOrder: ["showTime", "showClient", "showServices", "showNote"],
    };
    window.adminNotificationTest = location.pathname === "/masalledereception/super-admin";
    window.notificationItems = [
      { id: 11, appointmentId: 55, kind: "confirmation", status: "failed", attempts: 5, reason: "delivery", obsolete: false, nextAttempt: null, appointmentStartsAt: "2026-11-20 10:30:00", salonName: "Salon test" },
      { id: 12, appointmentId: 56, kind: "reminder_1d", status: "retry", attempts: 1, reason: "delivery", obsolete: false, nextAttempt: "2026-11-19 12:00:00", appointmentStartsAt: "2026-11-20 12:00:00", salonName: "Salon test" },
      { id: 13, appointmentId: 57, kind: "cancelled", status: "failed", attempts: 5, reason: "interrupted", obsolete: true, nextAttempt: null, appointmentStartsAt: "2026-11-21 12:00:00", salonName: "Salon test" },
    ];
    window.campaignItems = [
      { id: 21, subject: "Actualités", status: "completed", created_at: "2026-11-18 10:00:00", completed_at: "2026-11-19 10:00:00", recipients: 4, sent: 2, pending: 0, retrying: 0, failed: 1, cancelled: 1, next_retry: null },
      { id: 22, subject: "Offres", status: "sending", created_at: "2026-11-19 10:00:00", completed_at: null, recipients: 1, sent: 0, pending: 1, retrying: 1, failed: 0, cancelled: 0, next_retry: "2026-11-19 12:00:00" },
      { id: 23, subject: "Ancienne campagne", status: "cancelled", created_at: "2026-11-17 10:00:00", completed_at: null, recipients: 1, sent: 0, pending: 0, retrying: 0, failed: 0, cancelled: 1, next_retry: null },
    ];
    window.clientBookingTest = location.pathname.startsWith("/masalledereception/salons/");
    window.favoriteSalons = [];
    window.clientBookingGuest = new URLSearchParams(location.search).get("bookingTest") === "guest"
      || (location.pathname.endsWith("/espace-client") && location.search.startsWith("?avis="));
    const ratings = { welcome: 5, cleanliness: 3, atmosphere: 4, quality: 5 };
    const reviewSummary = { total: 2, score: 4.3, ...ratings };
    window.myReview = { canEdit: true, version: 0, status: null, deadline: "2026-11-25 20:00:00",
      salonName: "Salon test", serviceName: "Coupe + Soin", startsAt: "2026-11-18 10:30:00" };
    const visitReview = { ...window.myReview, appointmentId: 57, version: 1, status: "pending", date: "2026-11-19",
      ratings, score: 4.25, comment: "Très bien", reply: "", clientName: "Test Client", staffName: "Sonia",
      endsAt: "2026-11-18 11:45:00", price: 2500, city: "Sétif", overdue: window.adminNotificationTest };
    window.reviewPosts = [];
    window.multiGuestTest = new URLSearchParams(location.search).get("multiTest") === "1";
    window.multiBookingTest = new URLSearchParams(location.search).get("multiTest") === "booking";
    if (window.multiGuestTest || window.multiBookingTest) {
      window.extraServices = Array.from({ length: 6 }, (_, index) => ({
        id: index + 2, name: window.multiBookingTest && index === 5 ? "Prestation " + "x".repeat(150) : "Prestation " + (index + 2),
        category: "coiffeur", duration_minutes: 15, price_dzd: 500,
      }));
    }
    window.loginPayload = null;
    window.bookingConfirmationTest = false;
    window.bookingPayload = null;
    window.clientAppointments = [
      { id: 55, version: 1, salon_id: 1, service_id: 1, service_count: 1, services: [{ id: 1, name: "Coupe test", duration_minutes: 45, price_dzd: 2500 }], staff_id: 1, status: "confirmed", starts_at: "2026-11-20 10:30:00", ends_at: "2026-11-20 11:15:00", service_name: "Coupe test", price_dzd: 2500, salon_name: "Salon test", address: "10 rue de test", city: "Sétif", salon_phone: "0550123456", staff_name: "Sonia" },
      { id: 56, salon_id: 1, service_id: 1, service_count: 2, services: [
        { id: 1, name: "Coupe annulée", duration_minutes: 30, price_dzd: 1000 },
        { id: 2, name: "Soin annulé", duration_minutes: 45, price_dzd: 1500 },
      ], status: "cancelled", starts_at: "2026-11-20 12:00:00", ends_at: "2026-11-20 13:15:00", service_name: "Coupe annulée + Soin annulé", price_dzd: 2500, salon_name: "Salon test", address: "10 rue de test", city: "Sétif", salon_phone: "0550123456", staff_name: null },
    ];
    window.calendarFiles = [];
    URL.createObjectURL = (blob) => {
      blob.text().then((text) => window.calendarFiles.push({ type: blob.type, text }));
      return "blob:bookili-test";
    };
    URL.revokeObjectURL = () => {};
    let appointmentSaleId = null;
    window.fetch = async (input, options) => {
      const url = new URL(typeof input === "string" ? input : input.url, location.href);
      let data;
      if (url.pathname.endsWith("/api/csrf.php")) {
        data = { csrfToken: "test" };
      } else if (url.pathname.endsWith("/api/login.php")) {
        window.loginPayload = JSON.parse(options.body);
        window.clientBookingGuest = false;
        window.clientBookingTest = true;
        data = { account: { role: "client" }, csrfToken: "test" };
      } else if (url.pathname.endsWith("/api/session.php")) {
        data = window.clientBookingGuest
          ? { authenticated: false }
          : { authenticated: true, account: { id: window.adminNotificationTest ? (sessionStorage.getItem("mock-admin-id") || "1") : "2", role: window.adminNotificationTest ? "super_admin" : window.clientBookingTest ? "client" : "professional", email: "admin@example.test" }, csrfToken: "test" };
      } else if (url.pathname.endsWith("/api/admin-homepage-image.php")) {
        data = { hasImage: false };
      } else if (url.pathname.endsWith("/api/admin-profile-reviews.php")) {
        if (options?.method === "POST") {
          window.reviewPayload = JSON.parse(options.body);
          if (window.reviewPayload.action.endsWith("-description")) {
            window.revisedModerationText = "Nouvelle version pendant la lecture.";
            return new Response(JSON.stringify({ error: "Le descriptif a changé." }), { status: 409 });
          }
          window.photoReviewed = true;
          data = { message: "Le contenu a été publié." };
        } else {
          data = {
            descriptions: [{ id: 1, name: "Salon test", city: "Sétif", public_description: "Descriptif publié.", profile_description: window.revisedModerationText || "Texte proposé." }],
            entries: [{ id: 2, salon_name: "Salon test", city: "Sétif", category: "access", title: "Entrée", details: "De plain-pied." }],
            photos: window.photoReviewed ? [] : [{ id: 3, salon_name: "Salon test", city: "Sétif" }],
          };
        }
      } else if (url.pathname.endsWith("/api/admin-notifications.php")) {
        if (options?.method === "POST") {
          window.notificationPayload = JSON.parse(options.body);
          if (window.notificationFail) return new Response(JSON.stringify({ error: "Cet e-mail n’est plus en erreur définitive." }), { status: 409, headers: { "Content-Type": "application/json" } });
          const targets = window.notificationItems.filter(item => item.status === "failed" && (window.notificationPayload.action === "retry-failed" || item.id === window.notificationPayload.notificationId));
          targets.forEach(item => { item.status = "retry"; item.attempts = 0; item.nextAttempt = "2026-11-19 12:00:00"; item.reason = "unknown"; });
          data = { retried: targets.length };
        } else {
          if (window.notificationLoadFails) return new Response(JSON.stringify({ error: "Chargement indisponible." }), { status: 503, headers: { "Content-Type": "application/json" } });
          const page = Number(url.searchParams.get("page") || 1);
          data = {
            counts: { queued: 0, retry: window.notificationItems.filter(item => item.status === "retry").length, failed: window.notificationItems.filter(item => item.status === "failed").length },
            nextSend: null, lastSent: null, problems: window.notificationItems.slice((page - 1) * 2, page * 2),
            hasMoreProblems: page * 2 < window.notificationItems.length,
          };
        }
      } else if (url.pathname.endsWith("/api/admin-campaigns.php")) {
        if (options?.method === "POST") {
          window.campaignPayload = JSON.parse(options.body);
          if (window.campaignPayload.action === "preview") {
            const subject = window.campaignPayload.subject.trim(), body = window.campaignPayload.body.trim();
            data = { subject, body, recipients: window.previewRecipients ?? 4, previewBody: body + "\\n\\n---\\nPour vous désinscrire : [lien-personnel]" };
          } else if (window.campaignPayload.action === "create") {
            if (window.campaignAudienceChanged) return new Response(JSON.stringify({ code: "campaign_audience_changed", error: "Le nombre de destinataires a changé. Vérifiez un nouvel aperçu avant de confirmer." }), { status: 409, headers: { "Content-Type": "application/json" } });
            window.campaignRequests ||= JSON.parse(localStorage.getItem("mock-campaign-requests") || "{}");
            window.createdCampaigns = Object.keys(window.campaignRequests).length;
            const key = window.campaignPayload.requestKey;
            if (!window.campaignRequests[key]) {
              window.campaignRequests[key] = window.campaignPayload;
              window.createdCampaigns = (window.createdCampaigns || 0) + 1;
              localStorage.setItem("mock-campaign-requests", JSON.stringify(window.campaignRequests));
              if (window.loseCampaignResponse) throw new Error("Réseau interrompu");
              data = { message: "Campagne mise en file." };
            } else {
              data = { message: "Campagne déjà enregistrée." };
            }
          } else {
            if (window.campaignFail) return new Response(JSON.stringify({ error: "Cette campagne ne comporte plus d’e-mails en échec." }), { status: 409, headers: { "Content-Type": "application/json" } });
            const item = window.campaignItems.find(entry => entry.id === window.campaignPayload.campaignId);
            item.status = "sending"; item.completed_at = null; item.failed = 0; item.pending = 1; item.retrying = 1; item.next_retry = "2026-11-19 12:00:00";
            data = { retried: 1, message: "1 e-mail(s) remis en attente. Le consentement sera vérifié avant l’envoi." };
          }
        } else {
          if (window.campaignLoadFails) return new Response(JSON.stringify({ error: "Campagnes indisponibles." }), { status: 503, headers: { "Content-Type": "application/json" } });
          const page = Number(url.searchParams.get("page") || 1);
          const query = (url.searchParams.get("q") || "").toLowerCase();
          const status = url.searchParams.get("status") || "all";
          const from = url.searchParams.get("from") || "";
          const to = url.searchParams.get("to") || "";
          window.campaignQuery = { page, q: query, status, from, to };
          const filtered = window.campaignItems.filter(item => {
            const date = item.created_at.slice(0, 10);
            return item.subject.toLowerCase().includes(query) && (status === "all" || item.status === status)
              && (!from || date >= from) && (!to || date <= to);
          });
          data = { consentingClients: 4, campaigns: filtered.slice((page - 1) * 2, page * 2), hasMore: page * 2 < filtered.length };
        }
      } else if (url.pathname.endsWith("/api/client-profile.php")) {
        data = { email: "client@example.test", profile: { first_name: "Test", last_name: "Client", phone_number: "0550123456", date_of_birth: "1990-01-01", marketing_consent: 0 } };
      } else if (url.pathname.endsWith("/api/appointment-reviews.php")) {
        const params = window.reviewQuery = Object.fromEntries(url.searchParams);
        if (options.method === "POST") {
          const body = JSON.parse(options.body);
          if (options.headers["X-CSRF-Token"] !== "test" || Number(body.appointmentId) !== 57) throw Error("Unexpected review request");
          window.reviewPosts.push(body);
          if (window.staleReview) {
            window.staleReview = false;
            visitReview.version++;
            visitReview.comment = "Commentaire modifié";
            return new Response(JSON.stringify({ error: "L’avis a changé." }), { status: 409 });
          }
          if (body.action === "submit") {
            if (window.holdReview) await new Promise(resolve => { window.releaseReview = resolve; });
            Object.assign(window.myReview, { ratings: body.ratings, comment: body.comment, version: body.expectedVersion + 1, status: "pending" });
            data = { message: "Avis envoyé.", review: { status: "pending", canEdit: true } };
          } else {
            visitReview.status = body.action === "reject" ? "rejected" : "approved";
            visitReview.version++;
            visitReview.reply = body.reply || "";
            data = { message: "Avis traité." };
          }
        } else if (params.view === "mine") {
          data = { review: window.myReview };
        } else if (params.view === "statistics") {
          const stats = { ...reviewSummary, id: 1, minimum: 3.75, maximum: 4.75 };
          data = { staff: [{ ...stats, name: "Sonia" }], services: [{ ...stats, name: "Coupe" }] };
        } else if (params.view === "public") {
          data = { entries: [{ ratings, score: 4.25, comment: params.page === "1" ? "Accueil agréable" : "شكراً", date: "2026-11-19", reply: "Merci !" }],
            hasMore: params.page === "1" };
        } else {
          const visible = params.view === (visitReview.overdue ? "escalated" : "pending") && visitReview.status === "pending";
          data = { entries: visible || params.view === visitReview.status ? [visitReview] : [], hasMore: false, summary: reviewSummary,
            pendingCount: visitReview.status === "pending" ? 1 : 0, editedCount: visitReview.status === "pending" && visitReview.version > 1 ? 1 : 0,
            reasons: { inappropriate: "Propos injurieux", spam: "Spam", unrelated: "Sans rapport", commercial: "Contenu commercial" } };
        }
      } else if (url.pathname.endsWith("/api/client-favorites.php")) {
        if (options?.method === "POST") {
          const body = JSON.parse(options.body);
          if (options.headers["X-CSRF-Token"] !== "test" || ![1, 2].includes(body.salonId)) throw Error("Unexpected favorite");
          const salon = body.salonId === 1 ? { id: 1, name: "Salon test", city: "Sétif" }
            : { id: 2, name: "Salon de Ghazaouet", city: "Ghazaouet" };
          window.favoriteSalons = body.favorite ? [salon] : [];
          data = { favorite: body.favorite };
        } else data = { salons: window.favoriteSalons };
      } else if (url.pathname.endsWith("/api/waitlist.php")) {
        if (options?.method === "POST") {
          if (options.headers["X-CSRF-Token"] !== "test") throw Error("Missing token");
          const body = window.waitlistPayload = JSON.parse(options.body);
          if (body.action === "settings") window.waitlistEnabled = body.enabled;
          else if (body.action === "leave") window.waitlistEntries = window.waitlistEntries.filter(item => item.id !== body.entryId);
          else if (body.action === "join" && window.slotFreed) {
            return new Response(JSON.stringify({ code: "slot_available", error: "Un créneau est disponible." }), { status: 409 });
          }
          else if (body.action === "join") window.waitlistEntries.push({
            id: 45, date: body.date, salonId: 1, salonName: "Salon test", serviceIds: body.serviceIds, serviceName: "Coupe",
            ...(body.clientId ? { client: { id: body.clientId, first_name: "Test", last_name: "Client", phone_number: "0550123456" },
              canBook: true, joinedBySalon: true, staffName: "Sonia" } : {}),
          });
          data = { message: body.action === "join" ? "Demande enregistrée." : "Liste actualisée." };
        } else {
          if (window.waitlistUnavailable) return new Response(JSON.stringify({ error: "Liste indisponible." }), { status: 503 });
          window.waitlistDate = url.searchParams.get("date");
          const entries = window.waitlistEntries.filter(entry => !window.waitlistDate || window.waitlistDate === entry.date);
          const enabled = window.clientBookingTest || window.waitlistEnabled;
          data = { enabled, entries: entries.map(entry => ({
            ...entry, paused: !enabled,
            slot: enabled && window.offerTime ? { time: window.offerTime, staffId: 1, staffName: "Sonia", duration: 30, price: 1000 } : null,
          })) };
        }
      } else if (url.pathname.endsWith("/api/salons.php")) {
        if (url.searchParams.has("id")) {
          data = {
            salon: {
              id: 1, name: "Salon test", city: "Sétif", wilaya_code: "19",
              address: "10 rue de test", phone_number: "0550123456", booking_message: "",
            },
            services: [
              ...(window.hideService ? [] : [{ id: 1, name: "Coupe test", category: "coiffeur", duration_minutes: 30, price_dzd: 1000 }]),
              ...(window.extraServices || []),
            ],
            hours: [], profileEntries: [], photos: [], reviewSummary,
          };
        } else if (url.searchParams.get("view") === "cities") {
          window.citySuggestionQuery = url.searchParams.get("q");
          data = { cities: ["Sétif", "Setif", "Oran"].filter((city) => city.toLowerCase().startsWith(window.citySuggestionQuery.toLowerCase())) };
        } else {
          window.directoryQuery = Object.fromEntries(url.searchParams);
          window.directoryRequests = (window.directoryRequests || 0) + 1;
          const ghazaouet = window.directoryQuery.ville === "Ghazaouet" && window.directoryQuery.wilaya === "13";
          data = {
            salons: ghazaouet ? [{ id: 2, name: "Salon de Ghazaouet", city: "Ghazaouet", wilaya_code: "13", from_price: 1000, reviewSummary,
              nextSlot: { serviceId: 1, serviceName: "Coupe test", price: 1000, date: "2026-11-20", time: "11:30", staffId: 1 } }] : [],
            hasMore: window.directoryQuery.tri === "prix" && !window.directoryQuery.page,
          };
        }
      } else if (url.pathname.endsWith("/api/professional-salon.php")) {
        if (options?.method === "POST") {
          (window.salonSaves ||= []).push(JSON.parse(options.body));
        }
        const saved = window.salonSaves?.at(-1);
        data = { salon: { id: 1, name: "Salon test", city: saved?.city || "Sétif", wilaya_code: "19", is_public: saved?.isPublic ? 1 : 0, address: "10 rue de test", phone_number: "0550123456" }, hours: saved?.hours || [], reviewAlert: { pendingCount: 1, editedCount: 0 } };
      } else if (url.pathname.endsWith("/api/professional-salon-profile.php")) {
        if (options?.method === "POST") window.profileSave = JSON.parse(options.body);
        data = { salon: {
          is_public: 0, public_description: "Texte publié du salon.",
          profile_description: window.profileSave?.description ?? "Texte en attente.",
          profile_description_status: "pending",
        }, entries: [] };
      } else if (url.pathname.endsWith("/api/professional-salon-photos.php")) {
        if (options?.method === "POST") window.photoReorder = JSON.parse(options.body);
        const order = [...(window.photoReorder?.photoIds || [11, 12, 13]), 14];
        const statuses = { 11: "pending", 12: "approved", 13: "approved", 14: "rejected" };
        data = { photos: order.map((id, index) => ({ id, position: index + 1, status: statuses[id] })) };
      } else if (url.pathname.endsWith("/api/professional-services.php")) {
        if (options?.method === "POST") {
          const body = JSON.parse(options.body);
          if (body.action === "reorder") {
            window.serviceOrder = body;
            window.salonServices = body.ids.map(id => window.salonServices.find(item => item.id === id));
          } else if (body.action === "preview_prices") {
            window.pricePreview = body;
            window.priceChanges = body.items.map(({ id }) => {
              const service = window.salonServices.find(item => item.id === id);
              return { id, name: service.name, active: !!service.is_active, oldPrice: service.price_dzd, newPrice: 1125 };
            });
            return new Response(JSON.stringify({ changes: window.priceChanges }));
          } else if (body.action === "apply_prices") {
            if (window.priceConflict) {
              window.salonServices[0].catalog_version++;
              return new Response(JSON.stringify({ error: "Catalogue modifié." }), { status: 409 });
            }
            window.priceAttempts.push(body);
            if (!window.priceHistory.some(batch => batch.requestKey === body.requestKey)) {
              for (const change of window.priceChanges) {
                const item = window.salonServices.find(service => service.id === change.id);
                item.price_dzd = change.newPrice;
                item.catalog_version++;
              }
              window.priceHistory.push({ id: 1, changedAt: "2026-11-19 10:00:00", ...body, changes: window.priceChanges });
            }
            if (window.lostPriceResponse) return new Response(JSON.stringify({ error: "Réponse interrompue." }), { status: 503 });
            window.appliedPrices = body;
          } else if (body.id && window.editConflict) {
            window.conflictingEdit = body;
            const current = window.salonServices.find(item => item.id === body.id);
            current.catalog_version++;
            current.price_dzd = 1250;
            return new Response(JSON.stringify({ error: "Cette prestation a changé." }), { status: 409 });
          } else {
            window.savedSalonService = body;
            window.salonServices.push({ id: window.salonServices.length + 1, name: body.name, category: body.category,
              duration_minutes: body.duration, price_dzd: body.price, is_active: Number(body.isActive), agenda_color: body.agendaColor, catalog_version: 1 });
            if (window.salonServices.length === 1) window.salonServices.push(
              { id: 2, name: "Soin interne", category: "institut", duration_minutes: 45, price_dzd: 2500, is_active: 0, catalog_version: 1 });
          }
        }
        data = url.searchParams.get("view") === "history" ? { history: window.priceHistory, hasMore: false } : { services: window.salonServices };
      } else if (url.pathname.endsWith("/api/professional-staff.php")) {
        const hours = Array.from({ length: 7 }, (_, index) => ({
          weekday: index + 1, opens_at: "09:00:00", closes_at: "18:00:00",
          pause_starts_at: index === 0 ? "12:00:00" : null,
          pause_ends_at: index === 0 ? "13:00:00" : null,
        }));
        window.staffRows ||= [{ id: 1, name: "Sonia", is_active: 1, hours, serviceIds: null },
          { id: 2, name: "Lina", is_active: 0, hours, serviceIds: null }];
        if (options?.method === "POST") {
          const body = JSON.parse(options.body);
          if (body.action === "reorder") {
            if (window.staffOrderConflict) {
              window.staffRows.reverse();
              return new Response(JSON.stringify({ error: "La liste a changé." }), { status: 409 });
            }
            window.staffOrder = body;
            window.staffRows = body.ids.map(id => window.staffRows.find(item => item.id === id));
          } else {
            window.staffSaveBody = body;
            Object.assign(window.staffRows[0], { serviceIds: body.serviceIds, agenda_color: body.agendaColor });
          }
        }
        data = {
          staff: window.staffRows, message: "Horaires enregistrés.",
          services: [{ id: 1, name: "Coupe", is_active: 1 }, { id: 2, name: "Soin", is_active: 0 }],
        };
      } else if (url.pathname.endsWith("/api/professional-agenda-settings.php")) {
        if (options?.method === "POST") window.agendaDisplay = JSON.parse(options.body).settings;
        data = { settings: window.agendaDisplay, message: "Affichage enregistré." };
      } else if (url.pathname.endsWith("/api/professional-cancellations.php")) {
        const cancelled = {
          id: 9, service_id: 1, service_name: "Coupe", staff_id: 1, staff_name: "Sonia",
          first_name: "Test", last_name: "Client", booking_source: "online", cancelled_by: "client",
          client: { id: 7, first_name: "Test", last_name: "Client", phone_number: "0550123456" },
          starts_at: "2026-11-19 11:30:00", ends_at: "2026-11-19 12:00:00", price_dzd: 900,
          created_at: "2026-11-10 15:30:00", cancelled_at: "2026-11-18 12:00:00",
          services: [{ id: 1, name: "Coupe", duration_minutes: 30, price_dzd: 900 }],
        };
        data = { appointments: [cancelled, { ...cancelled, id: 10, services: [] },
          { ...cancelled, id: 11, staff_id: null, staff_name: null }], hasMore: false };
      } else if (url.pathname.endsWith("/api/professional-client-statistics.php")) {
        const row = { id: 7, first_name: "Test", last_name: "Client" };
        window.statsQuery = Object.fromEntries(url.searchParams);
        if (window.statsQuery.view === "new") data = { rows: [{ ...row, starts_at: "2026-11-10 15:30:00", booking_source: "online" }], total: 1 };
        else if (window.statsQuery.view === "frequency") data = { rows: [{ category: "coiffeur", total: 4.25, woman: 4.25 }] };
        else if (window.statsQuery.view === "locations") data = { rows: [{ wilaya: "16", clients: 1 }], total: 1 };
        else data = { rows: window.statsQuery.metric === "products" ? [] : [{ ...row, amount: 1200 }] };
      } else if (url.pathname.endsWith("/api/professional-agenda.php")) {
        const date = url.searchParams.get("date");
        data = {
          waitlistCount: window.waitlistEntries.filter(item => item.date === date).length,
          salonId: 1, date, hours: {
            opens_at: "09:00:00", closes_at: "18:00:00",
            pause_starts_at: window.agendaPauses ? "13:00:00" : null,
            pause_ends_at: window.agendaPauses ? "13:45:00" : null,
          }, closed: false,
          staff: [
            { id: 1, name: "Sonia", is_active: 1, agenda_color: "#087d79", opens_at: "09:00:00", closes_at: "18:00:00", pause_starts_at: window.agendaPauses ? "14:00:00" : null, pause_ends_at: window.agendaPauses ? "14:30:00" : null },
            { id: 2, name: "Lina", is_active: 1, opens_at: "09:00:00", closes_at: "18:00:00", serviceIds: [2] },
          ],
          staffAbsences: window.agendaPauses ? [] : [{ staff_id: 2 }],
          appointments: date === "2026-11-19" ? [{
            id: 3, version: 1, client_id: 7, staff_id: 1, service_id: 1,
            price_dzd: 1000, cash_sale_id: appointmentSaleId, service_color: "#2863b8",
            services: [{ id: 1, name: "Coupe", duration_minutes: 30, price_dzd: 1000 }],
            starts_at: date + " 11:00:00", ends_at: date + " 11:30:00",
            first_name: "Test", last_name: "Client", service_name: "Coupe", private_note: "",
            ...window.agendaAppointmentOverride,
          }, {
            id: 4, version: 1, client_id: 8, staff_id: 1, service_id: 1, cash_sale_id: 20,
            price_dzd: 1000,
            voided_at: "2026-11-18 10:00:00",
            starts_at: date + " 12:00:00", ends_at: date + " 12:30:00",
            first_name: "Autre", last_name: "Client", service_name: "Coupe encaissée", private_note: "",
          }] : [],
          services: [{ id: 1, name: "Coupe", duration_minutes: 30, price_dzd: 1000 }],
          displaySettings: { ...window.agendaDisplay, showAddButton: window.agendaDisplay.showAddButton && !window.hideAgendaAdd },
        };
      } else if (url.pathname.endsWith("/api/professional-client-fields.php")) {
        if (window.fieldLoadFails) return new Response(JSON.stringify({ error: "Champs indisponibles." }), { status: 503 });
        if (options?.method === "POST") {
          if (options.headers["X-CSRF-Token"] !== "test") throw Error("Missing token");
          const body = JSON.parse(options.body);
          if (body.id) window.clientFields = window.clientFields.map(field => field.id === body.id ? body : field);
          else window.clientFields.push({ ...body, id: 34 });
        }
        data = { fields: window.clientFields };
      } else if (url.pathname.endsWith("/api/professional-clients.php")) {
        const fields = window.clientFields.filter(field => field.active);
        const original = { id: 7, first_name: "Test", last_name: "Client", email: "client@example.test",
          phone_number: "0550123456", date_of_birth: "1990-01-01", appointment_count: 2, latest_visit: null };
        if (options?.method === "POST") {
          const body = JSON.parse(options.body);
          if (body.action === "create") {
            const client = body.newClient;
            window.manualClient = { id: 12, first_name: client.firstName, last_name: client.lastName, email: client.email,
              clientType: client.clientType, wilaya: client.wilaya,
              phone_number: client.phone, date_of_birth: client.dateOfBirth, appointment_count: 0, latest_visit: null, customFields: client.customFields };
            data = { clientId: 12, message: "Fiche créée sans rendez-vous." };
          } else if (body.action === "save_fields" && body.clientId === 12) {
            Object.assign(window.manualClient.customFields, body.customFields);
            if ("wilaya" in body) window.manualClient.wilaya = body.wilaya;
            data = { message: "Champs enregistrés." };
          } else if (["delete", "restore"].includes(body.action) && body.clientId === 12) {
            window.manualClient.deleted_at = body.action === "delete" ? "2026-11-19 10:30:45" : null;
            data = { message: body.action === "delete" ? "Fiche supprimée." : "Fiche restaurée." };
          } else if (["merge", "unmerge"].includes(body.action) && body.clientId === 7 && body.sourceId === 12) {
            window.merged = body.action === "merge";
            data = { message: window.merged ? "Fiches fusionnées." : "Fiches séparées." };
          } else {
            if (body.clientId !== 7 || body.action !== "save_note") throw Error("Unexpected client mutation");
            clientNote = body.note;
            data = { message: "Note enregistrée.", updatedAt: "2026-11-19 10:30:45" };
          }
        } else if (url.searchParams.get("view") === "duplicates") {
          data = { pairs: [{ first: original, second: window.manualClient, reason: "Même téléphone" }], hasMore: false };
        } else if (!url.searchParams.has("clientId")) {
          const query = (url.searchParams.get("q") || "").toLowerCase();
          const deleted = url.searchParams.get("view") === "deleted";
          const clients = [original, ...(window.manualClient && !window.merged ? [window.manualClient] : [])]
            .filter(client => !!client.deleted_at === deleted && client.email.includes(query));
          data = { total: clients.length, hasMore: false, clients };
        } else if (url.searchParams.get("clientId") === "12") {
          data = { fields, client: { ...window.manualClient, private_note: "", confirmed_count: 0, cancelled_count: 0, total_spent_dzd: 0,
            total_collected_dzd: 0, total_gift_card_dzd: 0, paid_visit_days: 0 }, appointments: [], historyPage: 1, hasMoreHistory: false };
        } else {
          if (url.searchParams.get("clientId") !== "7") throw Error("Unexpected client");
          const secondPage = url.searchParams.get("historyPage") === "2";
          data = {
            client: {
              ...original, confirmed_count: 2, cancelled_count: 0, next_appointment: null, total_spent_dzd: 0,
              total_collected_dzd: 0, total_gift_card_dzd: 0, paid_visit_days: 0, last_paid_visit: null, average_visit_interval_days: null,
              private_note: clientNote, private_note_updated_at: null,
            },
            fields, linkedClients: window.merged ? [window.manualClient] : [],
            appointments: [{
              id: secondPage ? 1 : 3, starts_at: secondPage ? "2026-10-10 09:00:00" : "2026-11-19 11:00:00",
              service_name: secondPage ? "Ancien soin" : "Coupe", status: "confirmed",
              price_dzd: 1000, private_note: "", sale_total_dzd: null,
            }],
            historyPage: secondPage ? 2 : 1, hasMoreHistory: !secondPage,
          };
        }
      } else if (url.pathname.endsWith("/api/professional-stock-suppliers.php")) {
        data = { suppliers: [{ id: 7, name: "Fournisseur test", phone: "0550123456", email: "", is_active: 1 }] };
      } else if (url.pathname.endsWith("/api/professional-stock-orders.php")) {
        if (options?.method === "POST") {
          const body = JSON.parse(options.body);
          if (body.action === "create") {
            window.stockOrder = { id: 3, status: "open", supplier_name: "Fournisseur test", reference: body.reference, created_at: "2026-11-19 10:00:00",
              items: body.items.map((item) => ({ product_id: item.productId, product_name: "Lotion test", ordered_quantity: item.quantity, received_quantity: 0 })) };
          } else if (body.action === "receive") {
            window.stockReceipt = body;
            window.stockOrder.items[0].received_quantity += body.items[0].quantity;
            window.stockOrder.status = "partial";
          }
          data = { orderId: 3 };
        } else if (url.searchParams.has("orderId")) {
          data = { order: window.stockOrder };
        } else {
          data = { orders: window.stockOrder ? [window.stockOrder] : [], hasMore: false };
        }
      } else if (url.pathname.endsWith("/api/professional-stock-batches.php")) {
        window.stockBatch = JSON.parse(options.body);
        data = { batchId: 42 };
      } else if (url.pathname.endsWith("/api/professional-products.php")) {
        window.inventoryQuery = Object.fromEntries(url.searchParams);
        data = { products: [{ id: 1, name: "Lotion test", reference: "LOT-1", category: "Soins", quantity: 8,
          max_stock_quantity: 5, low_stock_threshold: 2, price_dzd: 1200, is_active: 1, stock_version: "19" }],
        lowStockCount: 0, overStockCount: 1, hasMore: false };
        if (url.searchParams.get("q") === "" && url.searchParams.get("page") === "1" && !url.searchParams.has("stock")) {
          data.products.push({ id: 2, name: "Crème test", quantity: 3, stock_version: "20", is_active: 1 });
        }
      } else if (url.pathname.endsWith("/api/professional-cash-drawer.php")) {
        const today = "2026-11-19";
        if (options?.method === "POST") {
          const body = JSON.parse(options.body);
          if (body.action === "open") window.drawerOpening = body.amountDzd;
          else window.drawerMovement = body;
          data = { duplicate: false };
        } else {
          const date = url.searchParams.get("date");
          const opening = date === today && window.drawerOpening != null ? { opening_dzd: window.drawerOpening, opened_at: today + " 10:30:45" } : null;
          const deposit = opening ? window.drawerMovement?.amountDzd || 0 : 0;
          data = { today, date, opening, cashNetDzd: date === today ? 1000 : 0, totals: { deposit, withdrawal: 0, bank: 0 },
            expectedDzd: opening ? opening.opening_dzd + 1000 + deposit : null, hasMore: false,
            movements: deposit ? [{ id: 1, kind: "deposit", amount_dzd: deposit, note: window.drawerMovement.note, recorded_at: today + " 10:30:45" }] : [] };
        }
      } else if (url.pathname.endsWith("/api/professional-cash.php")) {
        if (options?.method === "POST") {
          window.cashRequests.push(JSON.parse(options.body));
          if (window.cashRequests.length === 1 || window.failNextCash) {
            window.failNextCash = false;
            return new Response(JSON.stringify({ error: "Réponse temporairement indisponible." }), {
              status: 503, headers: { "Content-Type": "application/json" },
            });
          }
          appointmentSaleId = 21;
          data = { saleId: appointmentSaleId, duplicate: true };
        } else if (url.searchParams.get("view") === "team-report") {
          data = { entries: [{ staff_id: 2, staff_name: "Équipe test", is_active: 0, gross_dzd: 500,
            net_dzd: 0, void_dzd: 500, received_dzd: 0, sale_count: 1, void_count: 1 }], hasMore: false };
        } else if (url.searchParams.get("view") === "comparison") {
          data = {
            current: { from: "2026-11-01", to: "2026-11-19", gross_dzd: 1500, net_dzd: 1500, void_dzd: 0, received_dzd: 1500, sale_count: 2, void_count: 0 },
            previous: { from: "2026-10-13", to: "2026-10-31", gross_dzd: 1200, net_dzd: 1200, void_dzd: 0, received_dzd: 1200, sale_count: 1, void_count: 0 },
          };
        } else if (url.searchParams.get("view") === "items-report") {
          const isProduct = url.searchParams.get("kind") === "product";
          data = { entries: [{ item_id: 1, item_name: isProduct ? "Shampooing test" : "Coupe test",
            sold_quantity: 2, void_quantity: 1, gross_dzd: 2000, void_dzd: 1000 }], hasMore: false };
        } else if (url.searchParams.get("view") === "voids") {
          data = { entries: [{ id: 21, event_at: "2026-11-19 10:30:45", payment_method: "cash", amount_dzd: -1000, reason: "Erreur de saisie" }], hasMore: false };
        } else if (url.searchParams.get("view") === "payments") {
          data = { totals: { collected: 1000, gift: 0 }, entries: [
            { id: 21, payment_method: "cash", event_kind: "sale", event_at: "2026-11-19 10:30:45", collected_dzd: 1000, gift_card_applied_dzd: 0 },
          ], hasMore: false };
        } else if (url.searchParams.get("view") === "cards") {
          data = { cards: url.searchParams.get("status") === "expired" ? [
            { id: 5, balance_dzd: 300, initial_value_dzd: 500, expires_on: "2026-11-18", status: "expired" },
          ] : [], hasMore: false };
        } else if (["overview", "statistics"].includes(url.searchParams.get("view"))) {
          data = { summary: { gross_dzd: 1000, net_dzd: 1000, received_dzd: 1000, void_dzd: 0, gift_card_dzd: 0, sale_count: 1, void_count: 0 }, payments: [], days: [] };
          if (url.searchParams.get("view") === "statistics") {
            const assigned = url.searchParams.get("staff") !== "unassigned";
            data.staff = [{ id: 1, name: "Sonia", is_active: 1 }];
            data.average_basket_dzd = assigned ? 1000 : null;
            data.no_show_count = assigned ? 1 : 2;
            data.ended_count = 8;
            data.no_show_rate = assigned ? 12.5 : 25;
            data.returns = assigned ? { rate: 50, returning_count: 1, client_count: 2 } : { rate: null, returning_count: 0, client_count: 0 };
            data.breakdown = { services_dzd: assigned ? 1000 : 0, products_dzd: 0, other_dzd: 0 };
          }
        } else if (url.searchParams.get("view") === "catalog") {
          window.cashCatalogQuery = Object.fromEntries(url.searchParams);
          const items = [
            { id: 3, name: "Shampooing", price_dzd: 750, quantity: 5, reference: "SH-3" },
            { id: 1, name: "Baume", price_dzd: 400, quantity: 3, reference: "BA-1" },
            { id: 2, name: "Huile", price_dzd: 500, quantity: 0, reference: "HU-2" },
          ];
          data = { items: items.filter(item => (item.name + " " + item.reference).includes(window.cashCatalogQuery.q)), hasMore: false };
        } else if (url.searchParams.get("view") === "sale") {
          if (window.saleLookupFails) {
            return new Response(JSON.stringify({ error: "Vente introuvable." }), {
              status: 404, headers: { "Content-Type": "application/json" },
            });
          }
          const saleId = Number(url.searchParams.get("saleId"));
          data = {
            id: saleId, recorded_at: saleId === 20 ? "2026-10-10 10:00:00" : "2026-11-19 10:30:45", payment_method: "cash",
            total_dzd: saleId === 21 ? 2200 : 1000, collected_dzd: saleId === 21 ? 2200 : 1000, gift_card_applied_dzd: 0,
            voided_at: saleId === 20 ? "2026-11-18 10:00:00" : null,
            void_reason: saleId === 20 ? "Erreur de saisie" : null,
            lines: [{ item_kind: "service", item_id: 1, item_name: "Coupe", quantity: 1, unit_price_dzd: 1000 }],
          };
          if (saleId === 21) data.lines.push({ item_kind: "product", item_id: 1, item_name: "Baume", quantity: 3, unit_price_dzd: 400 });
        } else {
          data = { netDzd: 2200, hasMore: false, entries: [{
            id: 21, event_kind: "sale", amount_dzd: 2200,
            event_at: "2026-11-19 10:30:45", payment_method: "cash",
          }] };
        }
      } else if (url.pathname.endsWith("/api/availability.php")) {
        const selectedStaff = url.searchParams.has("staffId");
        window.availabilityQuery = Object.fromEntries(url.searchParams);
        if (window.multiGuestTest && window.clientBookingGuest) {
          return new Response(JSON.stringify({ error: "Connectez-vous pour continuer." }), { status: 401, headers: { "Content-Type": "application/json" } });
        }
        if (window.staffUnavailable === "inactive" && selectedStaff) {
          return new Response(JSON.stringify({ error: "Ce collaborateur n’est plus disponible." }), { status: 422, headers: { "Content-Type": "application/json" } });
        }
        data = {
          slots: window.clientBookingTest
            ? ((window.clientBookingGuest || window.staffUnavailable) && !selectedStaff) || (window.staffUnavailable === "absent" && selectedStaff) ? [] : ["09:00", "09:15", "10:30", "11:00"]
            : ["10:45", "11:30", "11:45"],
          staff: window.clientBookingTest
            ? (window.clientBookingGuest || selectedStaff || window.staffUnavailable) ? [{ id: 1, name: "Sonia", is_absent: window.staffUnavailable === "absent" }] : []
            : [
          { id: 1, name: "Sonia", is_absent: false }, { id: 2, name: "Lina", is_absent: true },
          ],
        };
        if (window.teamBooking && !selectedStaff && url.searchParams.get("anyStaff") === "1") {
          const full = url.searchParams.get("date") === "2026-11-20" && !window.slotFreed;
          data = {
            staff: [{ id: 1, name: "Sonia" }, { id: 2, name: "Lina" }],
            waitlistAvailable: full,
            slots: full ? [] : ["10:30", "11:00", "11:30"], staffBySlot: full ? {} : { "10:30": 1, "11:00": 2, "11:30": 1 },
            nextSlot: full && url.searchParams.get("suggestNext") === "1" ? { date: "2026-11-21", time: "11:00", staffId: 1 } : null,
          };
        }
        if (window.proFull && selectedStaff && url.searchParams.get("professional") === "1") {
          data = { ...data, slots: [], waitlistAvailable: window.waitlistEnabled };
        }
        if (window.noSkills) {
          data = { slots: [], staff: [{ id: 1, name: "Sonia", is_qualified: false }, { id: 2, name: "Lina", is_qualified: false }] };
        }
      } else if (url.pathname.endsWith("/api/appointments.php")) {
        if (window.clientBookingTest && options?.method !== "POST") {
          data = { appointments: url.searchParams.get("filter") === "past"
            ? [{ ...window.clientAppointments[1], id: 57, status: "confirmed", starts_at: "2026-11-18 10:30:00", ends_at: "2026-11-18 11:45:00",
              review: { status: window.myReview.status, canEdit: window.myReview.canEdit } }]
            : window.clientAppointments, hasMore: false };
          return new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        window.appointmentMutations++;
        window.lastAppointmentPayload = JSON.parse(options.body);
        if (window.conflictMode) {
          return new Response(JSON.stringify({ code: "appointment_changed", error: "Ce rendez-vous a changé depuis son affichage." }), {
            status: 409, headers: { "Content-Type": "application/json" },
          });
        }
        if (window.clientBookingTest && window.cancelTestMode && JSON.parse(options.body).action === "cancel") {
          window.cancelPayload = JSON.parse(options.body);
          if (window.cancelTestMode === "success") {
            window.clientAppointments.find(appointment => appointment.id === window.cancelPayload.appointmentId).status = "cancelled";
            return new Response(JSON.stringify({ message: "Rendez-vous annulé." }), { status: 200, headers: { "Content-Type": "application/json" } });
          }
          return new Response(JSON.stringify({ error: "Ce rendez-vous ne peut plus être modifié." }), { status: 409, headers: { "Content-Type": "application/json" } });
        }
        if (window.bookingConfirmationTest) {
          window.bookingPayload = JSON.parse(options.body);
          data = { appointmentId: 55, message: "Votre rendez-vous est confirmé." };
          if (!window.missingConfirmationDetails) {
            const ids = window.bookingPayload.serviceIds || [window.bookingPayload.serviceId];
            const catalog = [{ id: 1, name: "Coupe test", duration_minutes: 30, price_dzd: 1000 }, ...(window.extraServices || [])];
            data.services = window.confirmedServicesOverride || ids.map(id => catalog.find(service => String(service.id) === String(id)));
          }
          return new Response(JSON.stringify(data), { status: 201, headers: { "Content-Type": "application/json" } });
        }
        return new Response(JSON.stringify({ error: "Ce créneau n’est plus disponible." }), {
          status: 409, headers: { "Content-Type": "application/json" },
        });
      } else return originalFetch(input, options);
      return new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
    };
  ` });
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: `${origin}/masalledereception/espace-professionnel` });
  await waitFor("!!document.querySelector('.agenda-slot-free')");
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.agenda-booking'), b => getComputedStyle(b).borderLeftColor)"),
    ["rgb(40, 99, 184)", "rgb(8, 125, 121)"], "the service color overrides the collaborator color only when specified");
  assert.equal(await evaluate("document.querySelector('.agenda-booking-paid .agenda-paid-badge').textContent"), "Encaissé");
  assert.equal(await evaluate("document.querySelectorAll('.agenda-column-title .agenda-color-mark, .agenda-filters .agenda-color-mark').length"), 2);
  assert.equal(await evaluate(`(() => {
    const toolbar = document.querySelector('.agenda-toolbar').getBoundingClientRect();
    const grid = document.querySelector('.agenda-scroll').getBoundingClientRect();
    return toolbar.height <= 60 && Math.abs(grid.top - toolbar.bottom) <= 1 && grid.height >= innerHeight * .8;
  })()`), true, "the desktop grid begins directly below the compact toolbar");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate("document.querySelector('.agenda-toolbar').offsetHeight <= 60"), true);
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate("document.querySelector('.agenda-desktop-options').open"), false);
  await evaluate("void document.querySelector('.agenda-desktop-options summary').click()");
  await evaluate("void document.querySelector('.agenda-full-day input').click()");
  await waitFor("document.querySelector('.agenda-time-label').textContent === '00:00'");
  await evaluate("void document.querySelector('.agenda-full-day input').click()");
  await evaluate("void document.querySelector('.agenda-desktop-options summary').click()");
  await evaluate("void document.querySelector('.agenda-toolbar-add').click()");
  await waitFor("!!document.querySelector('.agenda-create')");
  await key("Escape");
  await waitFor("!document.querySelector('.agenda-create')");
  await evaluate("window.hideAgendaAdd = true; Array.from(document.querySelectorAll('.agenda-toolbar button')).find(b => b.textContent === 'Actualiser').click()");
  await waitFor("!!document.querySelector('.agenda-slot-free') && !document.querySelector('.agenda-toolbar-add')");
  assert.equal(await evaluate("document.querySelector('.agenda-shortcuts').textContent"), "Encaisser");
  await evaluate("window.hideAgendaAdd = false; Array.from(document.querySelectorAll('.agenda-toolbar button')).find(b => b.textContent === 'Actualiser').click()");
  await waitFor("!!document.querySelector('.agenda-toolbar-add')");
  assert.equal(await evaluate("document.querySelectorAll('.agenda-day-column:not(.agenda-day-column-absent) .agenda-slot-free[tabindex=\"0\"]').length"), 1);
  assert.equal(await evaluate("document.querySelectorAll('.agenda-day-column-absent button.agenda-slot-free').length"), 0);
  await evaluate("document.querySelector('.agenda-slot-free[tabindex=\"0\"]').focus()");
  assert.match(await evaluate("document.activeElement.getAttribute('aria-label')"), /Sonia.*10:45/);
  await key("ArrowDown");
  assert.match(await evaluate("document.activeElement.getAttribute('aria-label')"), /Sonia.*11:30/);
  await key("ArrowUp");
  assert.match(await evaluate("document.activeElement.getAttribute('aria-label')"), /Sonia.*10:45/);
  await key("ArrowDown");
  await key("Enter");
  await waitFor("!!document.querySelector('.agenda-create')");
  await evaluate("document.querySelector('.agenda-client-search input').focus()");
  await new Promise((resolve) => setTimeout(resolve, 5200));
  assert.equal(await evaluate("document.activeElement.matches('.agenda-client-search input')"), true);
  await evaluate("Array.from(document.querySelectorAll('.agenda-create button')).find(b => b.textContent.includes('Créer la fiche')).click()");
  await waitFor("!!document.querySelector('.agenda-new-client select[name=field-32]')");
  assert.equal(await evaluate("!!document.querySelector('.agenda-new-client [name=field-33]')"), false);
  await evaluate("document.querySelector('.agenda-service-picker input').click()");
  await waitFor("!!document.querySelector('.agenda-create .booking-time-option input[value=\"11:30\"]')");
  assert.equal(await evaluate("document.querySelector('.agenda-create .booking-time-option input[value=\"11:30\"]').checked"), true);
  await key("Escape");
  await waitFor("!document.querySelector('.agenda-create')");
  assert.match(await evaluate("document.activeElement.getAttribute('aria-label')"), /Sonia.*11:30/);
  await evaluate("document.querySelector('.agenda-booking').click()");
  await waitFor("!!document.querySelector('.agenda-client-link')");
  await evaluate("document.querySelector('.agenda-client-link').click()");
  await waitFor("!!document.querySelector('.agenda-client-info textarea')");
  assert.equal(await evaluate("document.activeElement.textContent.trim()"), "‹ Retour au rendez-vous");
  assert.equal(await evaluate("document.querySelector('.agenda-client-info button[aria-pressed=true]').textContent"), "Historique");
  await evaluate("void Array.from(document.querySelectorAll('.agenda-client-info .client-profile-switch button')).find(b => b.textContent === 'Note privée').click()");
  assert.equal(await evaluate("document.querySelector('.agenda-client-info textarea').value"), "Préférence salon");
  await evaluate(`(() => {
    const textarea = document.querySelector('.agenda-client-info textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(textarea, 'Nouvelle préférence');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await evaluate("document.querySelector('.client-private-note button').click()");
  await waitFor("document.querySelector('.agenda-client-info [role=status]')?.textContent === 'Note enregistrée.'");
  await evaluate("void Array.from(document.querySelectorAll('.agenda-client-info .client-profile-switch button')).find(b => b.textContent === 'Historique').click()");
  await evaluate("Array.from(document.querySelectorAll('.agenda-client-info button')).find(b => b.textContent.includes('plus anciens')).click()");
  await waitFor("document.querySelector('.agenda-client-info')?.textContent.includes('Ancien soin')");
  assert.equal(await evaluate("document.querySelector('.agenda-client-info textarea').value"), "Nouvelle préférence");
  await key("Escape");
  await waitFor("!document.querySelector('.agenda-client-info')");
  assert.equal(await evaluate("document.activeElement.matches('.agenda-client-link')"), true);
  await key("Escape");
  await waitFor("!document.querySelector('[role=dialog]')");
  await evaluate(`(() => {
    window.agendaAppointmentOverride = { services: [], service_name: 'Détail manquant' };
    Array.from(document.querySelectorAll('.agenda-toolbar button')).find(b => b.textContent === 'Actualiser').click();
  })()`);
  await waitFor("document.querySelector('.agenda-booking')?.textContent.includes('Détail manquant')");
  await evaluate("document.querySelector('.agenda-booking').click()");
  await waitFor("document.querySelector('.agenda-detail [role=alert]')?.textContent.includes('détail enregistré')");
  assert.equal(await evaluate("!!document.querySelector('.agenda-detail .agenda-service-lines')"), false);
  assert.equal(await evaluate("document.querySelector('.agenda-cash-button').disabled"), true);
  await evaluate("Array.from(document.querySelectorAll('.agenda-detail button')).find(button => button.textContent === 'Modifier le rendez-vous').click()");
  assert.match(await evaluate("document.querySelector('.agenda-edit [role=status]').textContent"), /Sélectionnez à nouveau/);
  assert.equal(await evaluate("document.querySelectorAll('.agenda-edit .agenda-service-picker input:checked').length"), 0);
  assert.equal(await evaluate("document.querySelector('.agenda-edit button[type=submit]').disabled"), true);
  await evaluate("document.querySelector('.agenda-edit .agenda-service-picker input').click()");
  await waitFor("document.querySelectorAll('.agenda-edit .booking-time-option').length === 3");
  await key("Escape");
  await evaluate(`(() => {
    window.agendaAppointmentOverride = { service_name: 'Coupe + Soin partiel',
      services: [{ id: 1, name: 'Coupe', duration_minutes: 30, price_dzd: 1000 }] };
    Array.from(document.querySelectorAll('.agenda-toolbar button')).find(b => b.textContent === 'Actualiser').click();
  })()`);
  await waitFor("document.querySelector('.agenda-booking')?.textContent.includes('Soin partiel')");
  await evaluate("document.querySelector('.agenda-booking').click()");
  await waitFor("document.querySelector('.agenda-detail [role=alert]')?.textContent.includes('incohérent')");
  assert.equal(await evaluate("document.querySelector('.agenda-cash-button').disabled"), true);
  await key("Escape");
  await evaluate(`(() => {
    window.agendaAppointmentOverride = { service_name: 'Coupe + Soin indisponible',
      services: [{ id: 1, name: 'Coupe', duration_minutes: 15, price_dzd: 300 },
                 { id: 2, name: 'Soin indisponible', duration_minutes: 15, price_dzd: 700 }] };
    Array.from(document.querySelectorAll('.agenda-toolbar button')).find(b => b.textContent === 'Actualiser').click();
  })()`);
  await waitFor("document.querySelector('.agenda-booking')?.textContent.includes('Soin indisponible')");
  await evaluate("document.querySelector('.agenda-booking').click()");
  await waitFor("document.querySelectorAll('.agenda-detail .agenda-service-lines li').length === 2");
  assert.equal(await evaluate("document.querySelector('.agenda-cash-button').disabled"), false);
  await evaluate("Array.from(document.querySelectorAll('.agenda-detail button')).find(button => button.textContent === 'Modifier le rendez-vous').click()");
  assert.match(await evaluate("document.querySelector('.agenda-edit [role=status]').textContent"), /Sélectionnez à nouveau/);
  assert.equal(await evaluate("document.querySelectorAll('.agenda-edit .agenda-service-picker input:checked').length"), 0);
  await key("Escape");
  await evaluate("window.agendaAppointmentOverride = null; Array.from(document.querySelectorAll('.agenda-toolbar button')).find(b => b.textContent === 'Actualiser').click()");
  await waitFor("document.querySelector('.agenda-booking')?.textContent.includes('Coupe') && !document.querySelector('.agenda-booking').textContent.includes('indisponible')");
  await evaluate("window.agendaAppointmentOverride = { version: null }; Array.from(document.querySelectorAll('.agenda-toolbar button')).find(b => b.textContent === 'Actualiser').click()");
  await waitFor("window.agendaAppointmentOverride?.version === null && !!document.querySelector('.agenda-booking')");
  await evaluate("document.querySelector('.agenda-booking').click()");
  await waitFor("document.querySelector('.agenda-detail [role=alert]')?.textContent.includes('version')");
  assert.equal(await evaluate("Array.from(document.querySelectorAll('.agenda-detail button')).find(b => b.textContent === 'Modifier le rendez-vous').disabled"), true);
  assert.equal(await evaluate("Array.from(document.querySelectorAll('.agenda-detail button')).find(b => b.textContent === 'Annuler le rendez-vous').disabled"), true);
  await key("Escape");
  await evaluate("window.agendaAppointmentOverride = null; Array.from(document.querySelectorAll('.agenda-toolbar button')).find(b => b.textContent === 'Actualiser').click()");
  await waitFor("!!document.querySelector('.agenda-booking')");
  assert.equal(await evaluate("document.querySelectorAll('.agenda-booking')[1].draggable"), false);
  await evaluate(`(() => {
    window.agendaDrag = new DataTransfer();
    document.querySelector('.agenda-booking').dispatchEvent(new DragEvent('dragstart', {
      bubbles: true, cancelable: true, dataTransfer: window.agendaDrag,
    }));
  })()`);
  await waitFor("document.querySelector('.pro-agenda').classList.contains('agenda-dragging')");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.agenda-booking')).pointerEvents"), "none");
  const dragOver = (column, row) => evaluate(`(() => {
    const target = document.querySelectorAll('.agenda-day-column')[${column}].querySelectorAll('.agenda-slot')[${row}];
    return !target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: window.agendaDrag }));
  })()`);
  assert.equal(await dragOver(0, 7), true, "10:45 may overlap the original 11:00 appointment");
  assert.equal(await dragOver(0, 11), false, "11:45 cannot fit before the 12:00 appointment");
  assert.equal(await dragOver(0, 35), false, "17:45 cannot fit a 30-minute appointment before closing");
  assert.equal(await dragOver(1, 7), false, "an absent collaborator cannot receive a drop");
  await evaluate(`document.querySelector('.agenda-day-column').querySelectorAll('.agenda-slot')[7]
    .dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: window.agendaDrag }))`);
  await waitFor("document.querySelector('.agenda-edit .booking-time-option input[value=\"10:45\"]')?.checked");
  assert.equal(await evaluate("window.appointmentMutations"), 0, "dropping must only propose a move");
  await evaluate("document.querySelector('.agenda-edit button[type=submit]').click()");
  await waitFor("document.querySelector('.agenda-detail [role=alert]')?.textContent.includes('plus disponible')");
  assert.equal(await evaluate("window.appointmentMutations"), 1);
  assert.equal(await evaluate("window.lastAppointmentPayload.expectedVersion"), 1);
  await evaluate("window.conflictMode = true; document.querySelector('.agenda-edit button[type=submit]').click()");
  await waitFor("document.querySelector('.agenda-detail [role=alert]')?.textContent.includes('a changé')");
  assert.equal(await evaluate("document.querySelector('.agenda-edit button[type=submit]').disabled"), true);
  assert.equal(await evaluate("Array.from(document.querySelectorAll('.agenda-detail button')).find(b => b.textContent === 'Annuler le rendez-vous').disabled"), true);
  await evaluate("window.conflictMode = false; Array.from(document.querySelectorAll('.agenda-detail button')).find(b => b.textContent === 'Actualiser l’agenda').click()");
  await waitFor("!document.querySelector('[role=dialog]')");
  await waitFor("!!document.querySelector('.agenda-booking')");
  await evaluate("window.confirm = () => true; window.conflictMode = true; document.querySelector('.agenda-booking').click()");
  await waitFor("!!document.querySelector('.agenda-detail')");
  await evaluate("Array.from(document.querySelectorAll('.agenda-detail button')).find(b => b.textContent === 'Annuler le rendez-vous').click()");
  await waitFor("document.querySelector('.agenda-detail [role=alert]')?.textContent.includes('a changé')");
  assert.deepEqual(await evaluate("window.lastAppointmentPayload"), { action: "cancel", appointmentId: 3, expectedVersion: 1 });
  assert.equal(await evaluate("Array.from(document.querySelectorAll('.agenda-detail button')).find(b => b.textContent === 'Annuler le rendez-vous').disabled"), true);
  await evaluate("window.conflictMode = false; Array.from(document.querySelectorAll('.agenda-detail button')).find(b => b.textContent === 'Actualiser l’agenda').click()");
  await waitFor("!document.querySelector('[role=dialog]')");
  assert.match(await evaluate("document.querySelector('.agenda-booking').textContent"), /11:00–11:30/);
  await evaluate("window.agendaPauses = true; Array.from(document.querySelectorAll('.agenda-toolbar button')).find(b => b.textContent === 'Actualiser').click()");
  await waitFor("document.querySelectorAll('.agenda-slot-pause').length > 0");
  assert.equal(await evaluate("document.querySelectorAll('.agenda-day-column')[0].querySelectorAll('.agenda-slot')[16].classList.contains('agenda-slot-pause')"), true);
  assert.equal(await evaluate("document.querySelectorAll('.agenda-day-column')[0].querySelectorAll('.agenda-slot')[20].classList.contains('agenda-slot-pause')"), true);
  assert.equal(await evaluate("document.querySelectorAll('.agenda-day-column')[0].querySelectorAll('.agenda-slot')[22].classList.contains('agenda-slot-pause')"), false);
  await evaluate(`(() => {
    window.agendaDrag = new DataTransfer();
    document.querySelector('.agenda-booking').dispatchEvent(new DragEvent('dragstart', {
      bubbles: true, cancelable: true, dataTransfer: window.agendaDrag,
    }));
  })()`);
  assert.equal(await dragOver(0, 15), false, "a move overlapping a salon pause must be rejected");
  assert.equal(await dragOver(0, 20), false, "a move overlapping the collaborator pause must be rejected");
  assert.equal(await dragOver(0, 22), true, "a move after both pauses remains possible");
  assert.equal(await evaluate("document.querySelectorAll('.agenda-day-column')[1].querySelectorAll('.agenda-slot')[22].classList.contains('agenda-slot-free')"), true);
  assert.equal(await dragOver(1, 22), false, "a free collaborator who cannot perform the service cannot receive the appointment");
  await evaluate("document.querySelector('.agenda-booking').dispatchEvent(new DragEvent('dragend', { bubbles: true }))");
  await evaluate("window.agendaPauses = false; Array.from(document.querySelectorAll('.agenda-toolbar button')).find(b => b.textContent === 'Actualiser').click()");
  await waitFor("document.querySelectorAll('.agenda-slot-pause').length === 0");
  const clickLabel = (selector, text) => evaluate(`Array.from(document.querySelectorAll('${selector} button')).find(b => b.textContent === ${JSON.stringify(text)}).click()`);
  await clickLabel(".pro-tabs", "Réglages");
  await clickLabel(".pro-sidebar nav", "Affichage agenda");
  await waitFor("!!document.querySelector('.agenda-field-row')");
  await evaluate("document.querySelector('[aria-label=\"Monter Nom du client\"]').focus()");
  await key("Enter");
  await waitFor("document.activeElement.ariaLabel === 'Descendre Nom du client'");
  assert.equal(await evaluate("document.querySelector('.agenda-booking-preview').firstChild.textContent"), "Nom du client");
  await setInput(".agenda-field-row:nth-of-type(2) select", "no");
  await setInput(".agenda-display-options > label select", "no");
  assert.equal(await evaluate("!!document.querySelector('.agenda-booking-preview strong')"), false);
  await evaluate("document.querySelector('.agenda-display-settings .auth-submit').click()");
  await waitFor("document.querySelector('.agenda-display-settings .form-success')?.textContent === 'Affichage enregistré.'");
  await clickLabel(".pro-tabs", "Agenda");
  await waitFor("document.querySelector('.agenda-booking')?.firstChild.textContent === 'Test Client'");
  assert.equal(await evaluate("!!document.querySelector('.agenda-booking strong, .agenda-booking-colored')"), false);
  assert.equal(await evaluate("document.querySelector('.agenda-booking-paid .agenda-paid-badge').textContent"), "Encaissé");
  await evaluate("Object.assign(window.agendaDisplay, { showTime: true, showColors: true, fieldOrder: ['showTime', 'showClient', 'showServices', 'showNote'] })");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate("Array.from(document.querySelectorAll('.pro-tabs button')).find(b => b.textContent === 'Réglages').click()");
  await evaluate("document.querySelector('.pro-mobile-menu').click()");
  await evaluate("Array.from(document.querySelectorAll('.pro-sidebar nav button')).find(b => b.textContent === 'Collaborateurs').click()");
  await waitFor("document.querySelector('.pro-panel h2')?.textContent === 'Collaborateurs'");
  await waitFor("!!document.querySelector('.pro-settings-list button')");
  assert.equal(await evaluate("!!document.querySelector('.pro-settings-editor')"), false);
  await evaluate("Array.from(document.querySelectorAll('.service-list button')).find(b => b.textContent === 'Modifier').click()");
  assert.equal(await evaluate("document.activeElement.matches('.pro-settings-editor h3')"), true);
  assert.equal(await evaluate("document.querySelector('.pro-settings-list').getClientRects().length"), 0);
  assert.match(await evaluate("document.querySelector('.pro-settings-note').textContent"), /sans annuler les rendez-vous déjà pris/);
  await evaluate("document.querySelector('.pro-settings-back').click()");
  assert.equal(await evaluate("document.activeElement.getAttribute('aria-label')"), "Modifier Sonia");
  await evaluate("document.querySelector('.pro-settings-list button').click()");
  assert.equal(await evaluate("document.querySelector('input[aria-label=\"Début pause Lundi\"]').value"), "12:00");
  assert.equal(await evaluate("document.querySelector('input[aria-label=\"Fin pause Lundi\"]').value"), "13:00");
  assert.equal(await evaluate("document.querySelector('.staff-skills input').checked"), true);
  await evaluate("document.querySelector('.staff-skills input').click()");
  assert.equal(await evaluate("document.querySelector('.pro-settings-editor button[type=submit]').disabled"), true);
  assert.match(await evaluate("document.querySelector('.staff-skills').textContent"), /Soin — Masquée/);
  await evaluate("document.querySelectorAll('.staff-skills input')[1].click()");
  await evaluate("document.querySelector('.agenda-color-picker [aria-label=Turquoise]').click()");
  await evaluate(`(() => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const start = document.querySelector('input[aria-label="Début pause Lundi"]');
    const end = document.querySelector('input[aria-label="Fin pause Lundi"]');
    setValue.call(start, '12:15');
    start.dispatchEvent(new Event('input', { bubbles: true }));
    setValue.call(end, '13:15');
    end.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await evaluate("document.querySelector('.pro-panel .auth-form button[type=submit]').click()");
  await waitFor("window.staffSaveBody?.hours[0]?.pause_starts_at === '12:15'");
  assert.equal(await evaluate("window.staffSaveBody.hours[0].pause_ends_at"), "13:15");
  assert.deepEqual(await evaluate("window.staffSaveBody.serviceIds"), [1]);
  assert.equal(await evaluate("window.staffSaveBody.agendaColor"), "#087d79");
  await evaluate("document.querySelector('.pro-settings-list button').click()");
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.staff-skills input'), i => i.checked)"), [false, true, false]);
  assert.equal(await evaluate("document.querySelector('.agenda-color-picker [aria-pressed=true]').ariaLabel"), "Turquoise");
  await evaluate("document.querySelector('.agenda-color-picker .admin-nav-link').click()");
  assert.equal(await evaluate("document.querySelector('.agenda-color-picker [aria-pressed=true]').textContent"), "Automatique");
  await evaluate("document.querySelector('.pro-settings-back').click()");
  await evaluate("document.querySelector('.catalog-order-open').click()");
  await waitFor("document.querySelector('.catalog-order[open] li')?.textContent.includes('Sonia')");
  await evaluate("document.querySelector('.catalog-order [aria-label=\"Monter Lina\"]').click()");
  assert.equal(await evaluate("document.querySelector('.catalog-order li').textContent.includes('Lina')"), true);
  await waitFor("document.activeElement.ariaLabel === 'Descendre Lina'");
  assert.equal(await evaluate("!!window.staffOrder"), false);
  await evaluate("document.querySelector('.catalog-order .auth-submit').click()");
  await waitFor("document.querySelector('.pro-settings-row strong')?.textContent === 'Lina'");
  assert.deepEqual(await evaluate("window.staffOrder"), { action: "reorder", previousIds: [1, 2], ids: [2, 1] });
  await evaluate("window.staffOrderConflict = true; document.querySelector('.catalog-order-open').click()");
  await waitFor("document.querySelectorAll('.catalog-order li').length === 2");
  await evaluate("document.querySelector('.catalog-order .auth-submit').click()");
  await waitFor("document.querySelector('.catalog-order [role=alert]')?.textContent === 'La liste a changé.'");
  await evaluate("document.querySelector('.catalog-order .auth-submit').click()");
  await waitFor("document.querySelector('.pro-settings-row strong')?.textContent === 'Sonia'");
  await evaluate("Array.from(document.querySelectorAll('.pro-sidebar nav button')).find(b => b.textContent === 'Salon et horaires').click()");
  await waitFor("document.querySelector('.pro-panel h2')?.textContent === 'Mon salon et mes horaires'");
  await waitFor("document.querySelector('.salon-publication-steps')?.textContent.includes('Aucune prestation active.')");
  assert.equal(await evaluate("document.querySelector('.salon-settings input[name=isPublic]').disabled"), true);
  await evaluate("void Array.from(document.querySelectorAll('.salon-publication-steps button')).find(b => b.textContent === 'Voir les prestations').click()");
  await waitFor("!!document.querySelector('.pro-settings-header button')");
  await evaluate("document.querySelector('.pro-settings-header button').click()");
  await waitFor("document.querySelector('.pro-panel .auth-form input')?.required");
  await setInput(".pro-panel .auth-form input", "Coupe");
  await setInput(".pro-settings-editor input[type=number][min='0']", "1000");
  await evaluate("document.querySelector('.agenda-color-picker [aria-label=Bleu]').click()");
  await evaluate("document.querySelector('.pro-panel .auth-form button[type=submit]').click()");
  await waitFor("window.savedSalonService?.name === 'Coupe'");
  await waitFor("document.querySelectorAll('.pro-settings-category').length === 2");
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.pro-settings-category')).map(item => item.textContent)"), ["Coiffure", "Institut de beauté"]);
  assert.match(await evaluate("document.querySelector('.pro-settings-list').textContent"), /Coupe.*30 min.*1.?000 DA.*En ligne.*Soin interne.*Masquée/);
  await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 720, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  await evaluate("document.querySelector('[aria-label=\"Dupliquer Coupe\"]').click()");
  await waitFor("document.querySelector('.pro-settings-editor h3')?.textContent === 'Dupliquer la prestation'");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  assert.equal(await evaluate("document.querySelector('.pro-settings-editor .checkbox-label input').checked"), false);
  assert.equal(await evaluate("window.salonServices.length"), 2);
  await setInput(".pro-settings-editor input", "Coupe enfant");
  await evaluate("document.querySelector('.pro-settings-editor button[type=submit]').click()");
  await waitFor("!!document.querySelector('[aria-label=\"Modifier Coupe enfant\"]')");
  assert.deepEqual(await evaluate("window.savedSalonService"), {
    name: "Coupe enfant", category: "coiffeur", duration: 30, price: 1000, isActive: false, agendaColor: "#2863b8",
  });
  assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Modifier Coupe\"]')"), true);
  await evaluate("document.querySelector('.catalog-order-open').click()");
  await waitFor("document.querySelectorAll('.catalog-order li').length === 3");
  assert.equal(await evaluate("document.querySelector('.catalog-order').scrollWidth <= document.querySelector('.catalog-order').clientWidth"), true);
  await evaluate("document.querySelector('.catalog-order [aria-label=\"Descendre Coupe\"]').click()");
  await key("Escape");
  await waitFor("!document.querySelector('.catalog-order[open]')");
  assert.equal(await evaluate("!!window.serviceOrder"), false);
  await evaluate("document.querySelector('.catalog-order-open').click()");
  await waitFor("document.querySelectorAll('.catalog-order li').length === 3");
  await evaluate("document.querySelector('.catalog-order [aria-label=\"Monter Coupe enfant\"]').click()");
  await evaluate("document.querySelector('.catalog-order .auth-submit').click()");
  await waitFor("!!window.serviceOrder");
  assert.deepEqual(await evaluate("window.serviceOrder"), { action: "reorder", previousIds: [1, 2, 3], ids: [1, 3, 2] });
  const openPrices = () => evaluate("document.querySelector('.prices-open').click()");
  const preparePrices = async () => {
    await openPrices();
    await waitFor("!!document.querySelector('.service-prices[open] .price-form')");
    assert.equal(await evaluate("document.querySelectorAll('[name=priceService]').length"), 1);
    await evaluate("document.querySelector('.price-form .checkbox-label input').click()");
    await setInput(".price-form select", "coiffeur");
    await evaluate("document.querySelectorAll('.price-form .checkbox-label input')[1].click()");
    await setInput(".price-form .auth-grid:last-of-type select", "increase");
    await setInput(".price-form input[type=number]", "12.5");
    assert.equal(await evaluate("document.querySelector('.service-prices').scrollWidth <= document.querySelector('.service-prices').clientWidth"), true);
    await evaluate("document.querySelector('.price-form button[type=submit]').click()");
    await waitFor("document.querySelectorAll('.service-prices .price-lines li').length === 2");
  };
  await preparePrices();
  assert.deepEqual(await evaluate("window.pricePreview"), {
    action: "preview_prices", operation: "percent", amount: 1250, items: [{ id: 1, version: 1 }, { id: 3, version: 1 }],
  });
  assert.match(await evaluate("document.querySelector('.price-lines').textContent"), /Coupe.*1.?000 DA.*1.?125 DA.*Masquée/);
  assert.equal(await evaluate("!!window.appliedPrices"), false);
  await evaluate("document.querySelector('.service-prices .review-buttons .admin-nav-link').click()");
  await waitFor("document.activeElement === document.querySelector('.price-form select')");
  assert.equal(await evaluate("document.querySelectorAll('[name=priceService]:checked').length"), 2);
  await key("Escape");
  await waitFor("!document.querySelector('.service-prices[open]')");
  assert.equal(await evaluate("window.priceHistory.length"), 0);
  await preparePrices();
  await evaluate("window.priceConflict = true; document.querySelector('.service-prices .auth-submit').click()");
  await waitFor("document.querySelector('.service-prices .auth-submit')?.textContent === 'Actualiser le catalogue'");
  assert.equal(await evaluate("window.salonServices[0].price_dzd"), 1000);
  await evaluate("window.priceConflict = false; document.querySelector('.service-prices .auth-submit').click()");
  await waitFor("!document.querySelector('.service-prices[open]')");
  await preparePrices();
  assert.equal(await evaluate("window.pricePreview.items[0].version"), 2);
  await evaluate("window.lostPriceResponse = true; document.querySelector('.service-prices .auth-submit').click()");
  await waitFor("document.querySelector('.service-prices .auth-submit')?.textContent === 'Réessayer'");
  assert.match(await evaluate("document.querySelector('.service-prices [role=alert]').textContent"), /Enregistrement incertain/);
  await evaluate("window.lostPriceResponse = false; document.querySelector('.service-prices .auth-submit').click()");
  await waitFor("!!window.appliedPrices && !document.querySelector('.service-prices[open]')");
  assert.equal(await evaluate("window.priceHistory.length"), 1);
  assert.equal(await evaluate("window.priceAttempts.length"), 2);
  assert.deepEqual(await evaluate("window.priceAttempts[0]"), await evaluate("window.priceAttempts[1]"));
  assert.deepEqual(await evaluate("window.appliedPrices.items"), await evaluate("window.pricePreview.items"));
  assert.deepEqual(await evaluate("window.salonServices.map(s => s.price_dzd)"), [1125, 1125, 2500]);
  await evaluate("document.querySelectorAll('.prices-open')[1].click()");
  await waitFor("!!document.querySelector('.price-history-item summary')");
  await evaluate("document.querySelector('.price-history-item summary').click()");
  assert.match(await evaluate("document.querySelector('.price-history-item').textContent"), /12[.,]5 %.*Coupe enfant.*1.?125 DA/);
  assert.equal(await evaluate("document.querySelector('.service-prices').scrollWidth <= document.querySelector('.service-prices').clientWidth"), true);
  await key("Escape");
  await waitFor("!document.querySelector('.service-prices[open]')");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await evaluate("document.querySelector('button[aria-label=\"Modifier Soin interne\"]').click()");
  assert.equal(await evaluate("document.querySelector('.pro-settings-editor .checkbox-label input').checked"), false);
  assert.equal(await evaluate("document.querySelector('.pro-settings-list').getBoundingClientRect().right < document.querySelector('.pro-settings-editor').getBoundingClientRect().left"), true);
  await evaluate("Array.from(document.querySelectorAll('.pro-settings-editor button')).find(button => button.textContent === 'Annuler').click()");
  assert.equal(await evaluate("window.savedSalonService.name"), "Coupe enfant");
  await evaluate("window.editConflict = true; document.querySelector('[aria-label=\"Modifier Coupe\"]').click()");
  await setInput(".pro-settings-editor input[type=number][min='0']", "1400");
  await evaluate("document.querySelector('.pro-settings-editor button[type=submit]').click()");
  await waitFor("document.querySelector('.pro-settings-editor button[type=submit]')?.textContent === 'Actualiser sans enregistrer'");
  assert.equal(await evaluate("window.conflictingEdit.expectedVersion"), 3);
  await evaluate("document.querySelector('.pro-settings-editor button[type=submit]').click()");
  await waitFor("!document.querySelector('.pro-settings-editor')");
  assert.match(await evaluate("document.querySelector('.pro-settings-row').textContent"), /1.?250 DA/);
  console.log("Bulk price preview, cancellation, stale edits, retry and history passed.");
  await evaluate("void Array.from(document.querySelectorAll('.pro-sidebar nav button')).find(b => b.textContent === 'Salon et horaires').click()");
  await waitFor("document.querySelector('.salon-step-marker').dataset.complete === 'true'");
  assert.equal(await evaluate("document.querySelector('.pro-panel input[name=city]').value"), "Sétif");
  await evaluate(`(() => {
    const input = document.querySelector('.pro-panel input[name=city]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Ora');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor("window.citySuggestionQuery === 'Ora'");
  assert.equal(await evaluate("document.querySelector('.pro-panel input[name=city]').list.options[0]?.value"), "Oran");
  assert.equal(await evaluate("document.querySelector('.pro-panel input[name=city]').value"), "Ora", "the professional can keep an unlisted Algerian city");
  await evaluate("void Array.from(document.querySelectorAll('.salon-publication-steps button')).find(b => b.textContent === 'Définir les horaires').click()");
  assert.equal(await evaluate("document.activeElement.textContent"), "Horaires hebdomadaires");
  await evaluate("void document.querySelector('.salon-settings .hours-row input[type=checkbox]').click()");
  assert.equal(await evaluate("document.querySelector('.salon-settings input[name=isPublic]').disabled"), true, "draft hours do not make the salon publishable");
  await evaluate("void document.querySelector('.salon-settings button[type=submit]').click()");
  await waitFor("document.querySelector('.salon-settings input[name=isPublic]').disabled === false");
  assert.equal(await evaluate("window.salonSaves[0].isPublic"), false);
  assert.deepEqual(await evaluate("window.salonSaves[0].hours.map(hour => hour.weekday)"), [1]);
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  await evaluate("void document.querySelector('.salon-settings input[name=isPublic]').click()");
  assert.equal(await evaluate("window.salonSaves.length"), 1, "checking the option does not publish without saving");
  await evaluate("void document.querySelector('.salon-settings button[type=submit]').click()");
  await waitFor("document.querySelector('.salon-publication-status').textContent === 'Salon publié'");
  assert.equal(await evaluate("window.salonSaves[1].isPublic"), true);
  await evaluate("void document.querySelector('.salon-settings input[name=isPublic]').click(); void document.querySelector('.salon-settings button[type=submit]').click()");
  await waitFor("document.querySelector('.salon-publication-status').textContent === 'Salon non publié'");
  assert.equal(await evaluate("window.salonSaves[2].isPublic"), false);
  await evaluate("Array.from(document.querySelectorAll('.salon-settings button')).find(b => b.textContent === 'Descriptif établissement').click()");
  await waitFor("!!document.querySelector('.profile-description-edit textarea')");
  assert.match(await evaluate("document.querySelector('.profile-description-public').textContent"), /fiche est masquée.*Texte publié du salon/);
  assert.equal(await evaluate("document.querySelector('.profile-description-edit textarea').value"), "Texte en attente.");
  await evaluate(`(() => {
    const input = document.querySelector('.profile-description-edit textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, 'Nouveau texte');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('.profile-description-edit button[type=submit]').click();
  })()`);
  await waitFor("document.querySelector('.pro-panel [role=status]')?.textContent.includes('version publiée reste inchangée')");
  assert.deepEqual(await evaluate("window.profileSave"), { action: "save-description", description: "Nouveau texte" });
  assert.equal(await evaluate("document.querySelector('.profile-published-text').textContent"), "Texte publié du salon.");
  await evaluate("Array.from(document.querySelectorAll('.pro-panel button')).find(b => b.textContent.startsWith('Gestion des photos')).click()");
  await waitFor("document.querySelectorAll('.salon-photo-card').length === 4");
  assert.equal(await evaluate("document.querySelector('.photo-upload input').disabled"), true);
  assert.match(await evaluate("document.querySelector('.photo-cover-summary img').src"), /id=12$/);
  await evaluate("Array.from(document.querySelectorAll('.photo-tabs button')).find(b => b.textContent.includes('En attente')).click()");
  assert.equal(await evaluate("document.querySelectorAll('.salon-photo-card').length"), 1);
  assert.match(await evaluate("document.querySelector('.salon-photo-card').textContent"), /Non visible par les clients/);
  assert.equal(await evaluate("Array.from(document.querySelectorAll('.salon-photo-card button')).some(b => b.textContent === 'Choisir en couverture')"), false);
  await evaluate("Array.from(document.querySelectorAll('.photo-tabs button')).find(b => b.textContent.includes('Refusées')).click()");
  assert.equal(await evaluate("document.querySelector('.salon-photo-card .photo-status').textContent"), "Refusée");
  await evaluate("Array.from(document.querySelectorAll('.photo-tabs button')).find(b => b.textContent.includes('Validées')).click()");
  await evaluate("Array.from(document.querySelectorAll('.salon-photo-card button')).find(b => b.textContent === 'Choisir en couverture').click()");
  await waitFor("document.querySelector('.photo-cover-summary img')?.src.endsWith('id=13')");
  assert.deepEqual(await evaluate("window.photoReorder"), { action: "reorder", photoIds: [13, 12, 11] });
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await evaluate("Array.from(document.querySelectorAll('.pro-tabs button')).find(b => b.textContent === 'Agenda').click()");
  await waitFor("!!document.querySelector('.agenda-day-column')");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await waitFor("document.querySelectorAll('.agenda-day-column').length === 1");
  assert.equal(await evaluate("document.querySelector('.agenda-scroll').scrollWidth <= document.querySelector('.agenda-scroll').clientWidth"), true);
  assert.equal(await evaluate("document.querySelector('.agenda-scroll').getBoundingClientRect().height > innerHeight * .65"), true);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.pro-mobile-tabs')).position"), "fixed");
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.pro-mobile-tabs button'), b => b.lastChild.textContent)"), ["Agenda", "Caisse", "Statistiques", "Réglages"]);
  await evaluate("document.querySelectorAll('.pro-mobile-tabs button')[2].click()");
  await waitFor("document.querySelector('.cash-overview')?.textContent.includes('Ventes brutes')");
  assert.equal(await evaluate("document.querySelector('.cash-overview input[name=from]').value"), "2026-11-01");
  for (const [label, from] of [["Jour", "2026-11-19"], ["Semaine", "2026-11-16"], ["Année", "2026-01-01"], ["Mois", "2026-11-01"]]) {
    await evaluate(`Array.from(document.querySelectorAll('[aria-label="Période en cours"] button')).find(button => button.textContent === ${JSON.stringify(label)}).click()`);
    await waitFor(`(() => {
      const link = document.querySelector('.cash-stats-export');
      if (!link) return false;
      const params = new URL(link.href).searchParams;
      return params.get('view') === 'statistics-csv' && params.get('from') === ${JSON.stringify(from)} && params.get('to') === '2026-11-19';
    })()`);
    assert.equal(await evaluate("document.querySelector('.cash-overview input[name=from]').value"), from);
  }
  await evaluate(`(() => {
    const select = document.querySelector('.cash-overview select');
    select.value = 'unassigned';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor("document.querySelector('.cash-stats-export')?.href.includes('staff=unassigned')");
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('.cash-kpis article')).find(card => card.textContent.includes('Panier moyen brut')).querySelector('strong').textContent`), "—");
  const metric = (label) => evaluate(`Array.from(document.querySelectorAll('.cash-kpis article')).find(card => card.textContent.includes(${JSON.stringify(label)})).querySelector('strong').textContent`);
  assert.equal(await metric("Taux de non-présentation"), "25 %");
  assert.equal(await metric("Taux de retour des clients"), "—");
  assert.equal(await evaluate("document.querySelector('.cash-overview select option[value=\"1\"]').textContent"), "Sonia");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  await evaluate("document.querySelector('.pro-mobile-tabs button').click()");
  await waitFor("document.querySelectorAll('.agenda-day-column').length === 1");
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Période en cours\"]')"), null);
  assert.equal(await evaluate("!!document.querySelector('.agenda-add-button') && !document.querySelector('.agenda-toolbar-add')"), true);
  await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 640, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate("document.querySelector('.agenda-shortcuts').scrollWidth <= innerWidth"), true);
  await evaluate("Array.from(document.querySelectorAll('.agenda-shortcuts button')).find(b => b.textContent.includes('Nouveau client')).click()");
  await waitFor("!!document.querySelector('.agenda-new-client input[name=field-31]')");
  assert.equal(await evaluate("document.querySelector('.agenda-create').scrollWidth <= document.querySelector('.agenda-create').clientWidth"), true);
  await key("Escape");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate("document.querySelector('.agenda-shortcuts button:last-child').click()");
  await waitFor("!!document.querySelector('.pro-panel .service-list button')");
  assert.equal(await evaluate("document.querySelector('.cash-mobile-nav').open"), false);
  await evaluate("document.querySelector('.pro-mobile-tabs button').click()");
  await waitFor("!!document.querySelector('.agenda-team-trigger')");
  await evaluate("document.querySelector('.agenda-team-trigger').click()");
  await waitFor("document.querySelector('.agenda-team-dialog').open");
  const toggleTeam = (label) => evaluate(`Array.from(document.querySelectorAll('.agenda-team-dialog label')).find(label => label.textContent.trim() === ${JSON.stringify(label)}).querySelector('input').click()`);
  assert.equal(await evaluate("document.querySelector('.agenda-team-dialog input').indeterminate"), true);
  await toggleTeam("Toute l’équipe");
  await waitFor("document.querySelectorAll('.agenda-day-column').length === 2");
  assert.match(await evaluate("document.querySelector('.agenda-grid-team').textContent"), /Lina.*Absent/);
  await evaluate(`document.querySelector('.agenda-team-dialog header button').click();
    const scale = document.querySelector('.agenda-toolbar select');
    scale.value = '15';
    scale.dispatchEvent(new Event('change', { bubbles: true }))`);
  await evaluate("document.querySelector('.pro-client-shortcut').click()");
  await waitFor("!!document.querySelector('.client-directory-row')");
  await evaluate("document.querySelector('.pro-mobile-tabs button').click()");
  await waitFor("document.querySelectorAll('.agenda-day-column').length === 2");
  assert.equal(await evaluate("document.querySelector('.agenda-toolbar select').value"), "15");
  await evaluate("document.querySelector('.agenda-team-trigger').click()");
  await waitFor("document.querySelector('.agenda-team-dialog').open");
  await toggleTeam("Sonia");
  await waitFor("!!document.querySelector('.agenda-day-column-absent')");
  assert.equal(await evaluate("document.querySelectorAll('.agenda-slot-free').length"), 0);
  await toggleTeam("Toute l’équipe");
  await toggleTeam("Toute l’équipe");
  await waitFor("document.querySelector('.pro-agenda [role=status]')?.textContent.includes('Cochez un collaborateur')");
  await toggleTeam("Sonia");
  await evaluate("document.querySelector('.agenda-team-dialog header button').click()");
  await waitFor("document.activeElement === document.querySelector('.agenda-team-trigger')");
  await waitFor("!!document.querySelector('.agenda-slot-free')");
  await evaluate("document.querySelector('.agenda-booking').click()");
  await waitFor("!!document.querySelector('.agenda-detail')");
  await evaluate("Array.from(document.querySelectorAll('.agenda-detail button')).find(button => button.textContent === 'Modifier le rendez-vous').click()");
  await waitFor("document.querySelectorAll('.agenda-edit .booking-time-option').length === 3");
  assert.equal(await evaluate("document.querySelector('.agenda-edit .booking-time-picker legend').textContent"), "Horaire · 3 créneaux disponibles");
  await evaluate("document.querySelector('.agenda-edit .booking-time-option input[value=\"11:30\"]').click()");
  assert.equal(await evaluate("document.querySelector('.agenda-edit .booking-time-option input[value=\"11:30\"]').checked"), true);
  await evaluate("document.querySelector('.agenda-detail-header button').click()");
  await waitFor("!document.querySelector('.agenda-detail')");
  await evaluate("document.querySelector('.pro-mobile-menu').click()");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.pro-sidebar')).display"), "block");
  await evaluate("document.querySelector('.pro-mobile-menu').click()");
  await evaluate("document.querySelector('.agenda-slot-free[tabindex=\"0\"]').click()");
  await waitFor("!!document.querySelector('.agenda-create')");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= window.innerWidth"), true);
  await key("Escape");
  await evaluate("document.querySelectorAll('.pro-mobile-tabs button')[3].click()");
  await waitFor("!!document.querySelector('.pro-mobile-clients')?.getClientRects().length");
  await evaluate("Array.from(document.querySelectorAll('.pro-sidebar nav button')).find(b => b.textContent === 'Liste d’attente').click()");
  await waitFor("document.querySelector('.waitlist-settings button')?.textContent === 'Activer la liste d’attente'");
  await evaluate("document.querySelector('.waitlist-settings button').click()");
  await waitFor("document.querySelector('.waitlist-settings button')?.textContent === 'Mettre en pause'");
  assert.deepEqual(await evaluate("window.waitlistPayload"), { action: "settings", enabled: true });
  await evaluate("document.querySelector('.pro-mobile-menu').click()");
  await evaluate("document.querySelector('.pro-mobile-clients').click()");
  await waitFor("!!document.querySelector('.client-directory-row')");
  const mutationsBeforeCreation = await evaluate("window.appointmentMutations");
  await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 720, deviceScaleFactor: 1, mobile: true });
  const clientTool = (label) => evaluate(`Array.from(document.querySelectorAll('.client-tools-actions button')).find(b => b.textContent === ${JSON.stringify(label)}).click()`);
  const reviewTab = (label) => evaluate(`Array.from(document.querySelectorAll('.review-management .photo-tabs button')).find(b => b.textContent.startsWith(${JSON.stringify(label)})).click()`);
  const submitReview = () => evaluate("document.querySelector('.review-dialog .auth-submit').click()");
  await clientTool("Statistiques clients");
  await waitFor("!!document.querySelector('.client-ranking tbody button')");
  assert.deepEqual(await evaluate("window.statsQuery"), { view: "ranking", from: "2026-01-01", to: "2026-11-19", metric: "total" });
  await evaluate("document.querySelector('.client-ranking tbody button').click()");
  await waitFor("!!document.querySelector('.statistics-profile[open] .client-profile')");
  await evaluate("document.querySelector('.statistics-profile summary').click()");
  await setInput(".statistics-profile [name=wilaya]", "16");
  await waitFor("document.querySelector('.statistics-profile summary').textContent.includes('non enregistrés')");
  await evaluate("window.confirm = () => false");
  await key("Escape");
  assert.equal(await evaluate("document.querySelector('.statistics-profile[open] [name=wilaya]')?.value"), "16");
  await evaluate("document.querySelector('.statistics-profile').close()");
  await waitFor("document.querySelector('.statistics-profile[open] [name=wilaya]')?.value === '16'");
  await evaluate("window.confirm = () => true");
  await key("Escape");
  await waitFor("!document.querySelector('.statistics-profile[open]')");
  const statisticsTab = (label) => clickLabel(".client-statistics .photo-tabs", label);
  await statisticsTab("Dépense produits");
  await waitFor("document.querySelector('.client-statistics [role=status]')?.textContent.includes('Aucune vente de produits')");
  await statisticsTab("Nouveaux clients");
  await statisticsTab("En ligne");
  await clickLabel(".client-statistics .booking-toolbar", "Mois");
  await waitFor("window.statsQuery.source === 'online' && window.statsQuery.from === '2026-11-01' && !!document.querySelector('.client-new')");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  await statisticsTab("Fréquences globales");
  await waitFor("document.querySelector('.client-frequencies')?.textContent.includes('4,25 j')");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  await statisticsTab("Par wilaya");
  await waitFor("document.querySelector('.client-locations')?.textContent.includes('Alger')");
  await evaluate("document.querySelector('.pro-client-shortcut').click()");
  await waitFor("!!document.querySelector('.client-directory-row')");
  await clientTool("+ Nouveau client");
  await waitFor("!!document.querySelector('.client-tools input[name=firstName]')");
  await setInput(".client-tools input[name=firstName]", "Brouillon");
  await evaluate("window.confirm = () => false; document.querySelector('.pro-review-alert').click()");
  assert.equal(await evaluate("document.querySelector('.client-tools input[name=firstName]').value"), "Brouillon");
  await evaluate("window.confirm = () => true; document.querySelector('.pro-review-alert').click()");
  await waitFor("document.querySelector('.review-entry')?.textContent.includes('Test Client')");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  await setInput(".review-list select", "lowest");
  await waitFor("window.reviewQuery?.sort === 'lowest' && !!document.querySelector('.review-entry')");
  await evaluate("document.querySelector('.review-entry summary').click()");
  assert.match(await evaluate("document.querySelector('.review-entry details').innerText"), /Sonia.*2.500 DA/);
  await evaluate("window.staleReview = true; document.querySelector('.review-entry .auth-submit').click()");
  await waitFor("!!document.querySelector('.review-dialog:modal textarea')");
  await setInput(".review-dialog textarea", "Ancienne réponse");
  await submitReview();
  await waitFor("document.querySelector('.review-dialog [role=alert]')?.textContent.includes('changé')");
  assert.equal(await evaluate("document.querySelector('.review-dialog textarea').value"), "Ancienne réponse");
  await evaluate("document.querySelector('.review-dialog form .admin-nav-link').click()");
  await waitFor("document.querySelector('.review-entry')?.textContent.includes('Commentaire modifié')");
  await evaluate("document.querySelector('.pro-client-shortcut').click()");
  await waitFor("document.querySelector('.pro-review-alert')?.getAttribute('aria-label') === '1 avis à modérer, dont 1 modifié'");
  for (const width of [761, 320]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 720, deviceScaleFactor: 1, mobile: width === 320 });
    assert.equal(await evaluate(`Array.from(document.querySelectorAll('.pro-tabs button')).every(button =>
      !button.offsetWidth || button.getBoundingClientRect().right <= document.querySelector('.pro-session').getBoundingClientRect().left)`), true);
    assert.match(await evaluate("document.querySelector('.pro-review-alert').innerText"), /avis/);
    assert.equal(await evaluate("document.querySelector('.pro-topbar').offsetHeight <= 90 && document.documentElement.scrollWidth <= innerWidth"), true);
  }
  await evaluate("document.querySelector('.pro-review-alert').click()");
  await waitFor("document.querySelector('.review-entry')?.textContent.includes('Commentaire modifié')");
  await evaluate("document.querySelector('.review-entry .auth-submit').click()");
  await setInput(".review-dialog textarea", "Merci beaucoup");
  await submitReview();
  await waitFor("document.querySelector('.review-list')?.textContent.includes('Aucun avis à modérer')");
  assert.deepEqual(await evaluate("window.reviewPosts.at(-1)"), { action: "approve", appointmentId: 57, expectedVersion: 2, reply: "Merci beaucoup" });
  await reviewTab("Avis modérés");
  await waitFor("document.querySelector('.review-response')?.textContent.includes('Merci beaucoup')");
  assert.equal(await evaluate("document.querySelectorAll('.review-summary dt').length"), 4);
  await evaluate("document.querySelector('.review-entry button').click()");
  assert.equal(await evaluate("document.querySelector('.review-dialog textarea').value"), "Merci beaucoup");
  await setInput(".review-dialog textarea", "À bientôt !");
  await submitReview();
  await waitFor("document.querySelector('.review-response')?.textContent.includes('À bientôt !')");
  assert.deepEqual(await evaluate("window.reviewPosts.at(-1)"), { action: "reply", appointmentId: 57, expectedVersion: 3, reply: "À bientôt !" });
  await reviewTab("Avis refusés");
  await waitFor("document.querySelector('.review-list')?.textContent.includes('Aucun avis refusé')");
  await reviewTab("Règles");
  assert.match(await evaluate("document.querySelector('.review-rules').textContent"), /7 jours.*sans commentaire.*super-admin/s);
  await reviewTab("Statistiques");
  await waitFor("document.querySelectorAll('.review-breakdown tbody').length === 2");
  assert.equal(await evaluate("window.reviewQuery.includeRejected"), "0");
  await evaluate("document.querySelectorAll('.review-management .booking-toolbar button')[1].click()");
  await evaluate("document.querySelector('.review-include input').click()");
  await waitFor("window.reviewQuery?.includeRejected === '1' && !!document.querySelector('.review-breakdown')");
  assert.deepEqual(await evaluate("window.reviewQuery"), { view: "statistics", from: "2026-11-16", to: "2026-11-19", includeRejected: "1" });
  for (const width of [320, 1440]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 720, deviceScaleFactor: 1, mobile: width === 320 });
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth && Array.from(document.querySelectorAll('.review-breakdown')).every(el => el.scrollWidth <= el.clientWidth)"), true);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 720, deviceScaleFactor: 1, mobile: true });
  await evaluate("document.querySelector('.pro-client-shortcut').click()");
  await waitFor("!!document.querySelector('.client-directory-row')");
  assert.equal(await evaluate("!!document.querySelector('.pro-review-alert')"), false);
  await clientTool("Mes avis");
  await waitFor("!!document.querySelector('.review-management')");
  await evaluate("document.querySelector('.pro-client-shortcut').click()");
  await waitFor("!!document.querySelector('.client-directory-row')");
  console.log("Professional review alert, moderation conflicts, responses and statistics passed.");
  await clientTool("Champs personnalisés");
  await waitFor("!!document.querySelector('.client-field-settings .pro-settings-header button')");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  await evaluate("document.querySelector('.client-field-settings .pro-settings-header button').click()");
  await setInput(".client-field-settings .pro-settings-editor input", "Référence couleur");
  await evaluate("document.querySelectorAll('.client-field-settings input[type=checkbox]')[1].click()");
  await evaluate("document.querySelector('.client-field-settings button[type=submit]').click()");
  await waitFor("!!document.querySelector('[aria-label=\"Modifier Référence couleur\"]')");
  assert.equal(await evaluate("window.clientFields.at(-1).required"), true);
  await evaluate("document.querySelector('[aria-label=\"Modifier Référence couleur\"]').click()");
  assert.equal(await evaluate("document.querySelector('.client-field-settings select').disabled"), true);
  await evaluate("document.querySelector('.client-field-settings input[type=checkbox]').click()");
  await evaluate("document.querySelector('.client-field-settings button[type=submit]').click()");
  await waitFor("document.querySelector('.client-field-settings .pro-settings-row:last-child')?.textContent.includes('Masqué')");
  await evaluate("document.querySelector('[aria-label=\"Modifier Référence couleur\"]').click()");
  await evaluate("document.querySelector('.client-field-settings input[type=checkbox]').click()");
  await evaluate("document.querySelector('.client-field-settings button[type=submit]').click()");
  await waitFor("document.querySelector('.client-field-settings .pro-settings-row:last-child')?.textContent.includes('Obligatoire')");
  await evaluate("window.fieldLoadFails = true; document.querySelector('.client-field-settings > button').click()");
  await clientTool("+ Nouveau client");
  await waitFor("document.querySelector('.client-tools [role=alert]')?.textContent.includes('Champs indisponibles')");
  assert.equal(await evaluate("document.querySelector('.client-tools button[type=submit]').disabled"), true);
  await evaluate("window.fieldLoadFails = false; document.querySelector('.client-tools [role=alert] button').click()");
  await waitFor("document.querySelector('.client-tools [name=field-34]')?.required");
  assert.equal(await evaluate("!!document.querySelector('.client-tools [name=field-33]')"), false);
  assert.equal(await evaluate("document.documentElement.scrollWidth <= window.innerWidth"), true);
  const clientData = { firstName: "Nadia", lastName: "Test", phone: "+213 550 12 34 56", email: "nadia@example.test",
    dateOfBirth: "1990-01-01", "field-31": "2026-11-05", "field-32": "no", clientType: "woman", wilaya: "16" };
  await evaluate("document.querySelector('.client-tools details summary').click()");
  for (const [name, value] of Object.entries(clientData)) await setInput(`.client-tools [name="${name}"]`, value);
  await evaluate("document.querySelector('.client-tools button[type=submit]').click()");
  assert.equal(await evaluate("!!window.manualClient"), false, "required local values block incomplete creation");
  await setInput(".client-tools [name=field-34]", "Acajou");
  await evaluate("document.querySelector('.client-tools button[type=submit]').click()");
  await waitFor("document.querySelector('.client-profile-heading h3')?.textContent === 'Nadia Test'");
  assert.deepEqual(await evaluate("window.manualClient.customFields"), { 31: "2026-11-05", 32: "no", 34: "Acajou" });
  assert.match(await evaluate("document.querySelector('.client-appointment-history').textContent"), /Aucun rendez-vous/);
  assert.equal(await evaluate("window.appointmentMutations"), mutationsBeforeCreation);
  await evaluate("document.querySelector('.client-custom-panel summary').click()");
  assert.equal(await evaluate("document.querySelector('.client-profile [name=clientType]').value"), "woman");
  await setInput(".client-profile [name=wilaya]", "01");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  await setInput(".client-profile [name=field-34]", "Cuivre");
  await waitFor("document.querySelector('.client-delete button')?.disabled");
  await evaluate("window.confirm = () => false; document.querySelector('.client-directory-profile-bar button').click()");
  await evaluate("document.querySelector('.pro-mobile-tabs button').click()");
  assert.equal(await evaluate("document.querySelector('.client-profile [name=field-34]').value"), "Cuivre");
  await evaluate("document.querySelector('.client-custom-panel button[type=submit]').click()");
  await waitFor("document.querySelector('.client-custom-panel [role=status]')?.textContent === 'Champs enregistrés.'");
  assert.equal(await evaluate("window.manualClient.wilaya"), "01");
  await evaluate("document.querySelector('.client-delete button').click()");
  assert.equal(await evaluate("!!window.manualClient.deleted_at"), false);
  await evaluate("window.confirm = () => true; document.querySelector('.client-delete button').click()");
  await waitFor("!!document.querySelector('.client-undo button') && document.querySelectorAll('.client-directory-row').length === 1");
  await evaluate("document.querySelector('.client-undo button').click()");
  await waitFor("!!document.querySelector('.client-profile [name=field-34]')");
  assert.equal(await evaluate("document.querySelector('.client-profile [name=field-34]').value"), "Cuivre");
  await evaluate("document.querySelector('.client-delete button').click()");
  await waitFor("!!document.querySelector('.client-undo button')");
  await clientTool("Fiches supprimées");
  await waitFor("document.querySelector('.client-directory-header h2')?.textContent === 'Fiches supprimées'");
  await waitFor("!!document.querySelector('.client-restore')");
  await setInput("#client-directory-query", "inconnu");
  await evaluate("document.querySelector('.client-directory-search button').click()");
  await waitFor("document.querySelector('.client-directory').textContent.includes('Aucun client')");
  await setInput("#client-directory-query", "nadia");
  await evaluate("document.querySelector('.client-directory-search button').click()");
  await waitFor("document.querySelector('.client-directory-row small')?.textContent.includes('Supprimée le')");
  await evaluate("document.querySelector('.client-restore').click()");
  await waitFor("document.querySelector('.client-profile-heading h3')?.textContent === 'Nadia Test'");
  assert.equal(await evaluate("document.querySelector('#client-directory-query').value"), "");
  assert.equal(await evaluate("window.appointmentMutations"), mutationsBeforeCreation);
  await evaluate("document.querySelector('.client-directory-profile-bar button').click()");
  await waitFor("document.querySelectorAll('.client-directory-row').length === 2");
  await clientTool("Doublons possibles");
  await waitFor("document.querySelector('.client-pair')?.textContent.includes('nadia@example.test')");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= window.innerWidth"), true);
  await evaluate("window.confirm = () => false; document.querySelector('.client-pair button').click()");
  assert.equal(await evaluate("!!window.merged"), false);
  await evaluate("window.confirm = () => true; document.querySelector('.client-pair button').click()");
  await waitFor("document.querySelector('.client-linked')?.textContent.includes('nadia@example.test')");
  assert.match(await evaluate("document.querySelector('.client-linked').textContent"), /Appeler avant la visite : Non.*Référence couleur : Cuivre/);
  assert.equal(await evaluate("!!document.querySelector('.client-delete')"), false);
  assert.equal(await evaluate("document.querySelectorAll('.client-directory-row').length"), 1);
  await evaluate("document.querySelector('.client-linked button').click()");
  await waitFor("!document.querySelector('.client-linked') && document.querySelectorAll('.client-directory-row').length === 2 && !!document.querySelector('.client-profile-heading')");
  assert.equal(await evaluate("document.querySelector('.client-profile-panel textarea').value"), "Nouvelle préférence");
  await evaluate("document.querySelector('.client-directory-profile-bar button').click()");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate("Array.from(document.querySelectorAll('.client-directory-actions button')).find(b => b.textContent === 'Ouvrir la fiche').click()");
  await waitFor("!!document.querySelector('.client-profile-panel textarea')");
  assert.equal(await evaluate("document.querySelector('.client-profile-panel textarea').value"), "Nouvelle préférence");
  assert.equal(await evaluate("document.querySelector('.client-directory-list').getBoundingClientRect().width"), 0);
  assert.equal(await evaluate("document.querySelector('.client-profile-switch button[aria-pressed=true]').textContent"), "Historique");
  await evaluate("void Array.from(document.querySelectorAll('.client-profile-switch button')).find(b => b.textContent === 'Infos').click()");
  assert.equal(await evaluate("document.querySelector('.client-profile-info').open"), true);
  assert.match(await evaluate("document.querySelector('.client-profile-info').textContent"), /Encaissé hors cartes cadeaux.*Au moins deux jours de visite nécessaires/s);
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate(`(() => {
    const list = document.querySelector('.client-directory-list').getBoundingClientRect();
    const profile = document.querySelector('.client-profile-panel').getBoundingClientRect();
    const history = document.querySelector('.client-appointment-history').getBoundingClientRect();
    const note = document.querySelector('.client-private-note').getBoundingClientRect();
    return list.width > 0 && list.right < profile.left && history.width > 0 && history.right < note.left;
  })()`), true, "on desktop the client list stays beside the profile and the note stays beside the history");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate("void document.querySelector('.client-directory-profile-bar button').click()");
  assert.equal(await evaluate("document.activeElement.textContent"), "Ouvrir la fiche");
  await evaluate("document.activeElement.click()");
  await waitFor("!!document.querySelector('.client-profile-actions button')");
  await evaluate("document.querySelector('.client-profile-actions button').click()");
  await waitFor("document.querySelector('.agenda-client-selected')?.textContent.includes('Test Client')");
  assert.equal(await evaluate("!!document.querySelector('.agenda-create .agenda-service-picker')"), true);
  await evaluate("window.noSkills = true; document.querySelector('.agenda-create .agenda-service-picker input').click()");
  await waitFor("document.querySelector('.agenda-create').textContent.includes('Aucun collaborateur ne réalise')");
  assert.equal(await evaluate("document.querySelectorAll('.agenda-create option:disabled').length"), 2);
  await evaluate("window.noSkills = false; window.proFull = true; document.querySelector('.agenda-create .agenda-service-picker input').click()");
  await waitFor("!document.querySelector('.agenda-create .agenda-service-picker input').checked");
  await evaluate("document.querySelector('.agenda-create .agenda-service-picker input').click()");
  await waitFor("!document.querySelector('.agenda-create option[value=\"1\"]').disabled");
  await setInput(".agenda-create select", "1");
  await waitFor("!!document.querySelector('.agenda-create .waitlist-join button')");
  await evaluate("document.querySelector('.agenda-create .waitlist-join button').click()");
  await waitFor("!document.querySelector('.agenda-create') && !!document.querySelector('.agenda-waitlist')");
  assert.deepEqual(await evaluate("window.waitlistPayload"), {
    action: "join", date: "2026-11-19", serviceIds: [1], clientId: 7, staffId: 1,
  });
  await evaluate("window.proFull = false; window.offerTime = '11:30'; document.querySelector('.agenda-waitlist').click()");
  await waitFor("document.querySelector('.waitlist-offer')?.textContent.includes('11:30 avec Sonia')");
  assert.equal(await evaluate("window.waitlistDate"), "2026-11-19");
  await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 720, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  await evaluate("window.confirm = () => true; document.querySelector('.waitlist-settings button').click()");
  await waitFor("document.querySelector('.waitlist-request')?.textContent.includes('Demande en pause')");
  assert.equal(await evaluate("!!document.querySelector('.waitlist-offer')"), false);
  await evaluate("window.waitlistEntries[0].canBook = false; document.querySelector('.waitlist-settings button').click()");
  await waitFor("document.querySelector('.waitlist-offer')?.textContent.includes('depuis son compte')");
  assert.equal(await evaluate("!!document.querySelector('.waitlist-offer button')"), false);
  await evaluate("window.waitlistEntries[0].canBook = true; document.querySelector('.waitlist-panel .booking-toolbar button:last-child').click()");
  await waitFor("!!document.querySelector('.waitlist-offer button')");
  await evaluate("document.querySelector('.waitlist-offer button').click()");
  await waitFor("document.querySelector('.agenda-create input[value=\"11:30\"]')?.checked");
  assert.equal(await evaluate("document.querySelector('.agenda-create .agenda-service-picker input').checked"), true);
  assert.equal(await evaluate("document.querySelector('.agenda-create select').value"), "1");
  assert.equal(await evaluate("window.appointmentMutations"), mutationsBeforeCreation);
  await key("Escape");
  await waitFor("!document.querySelector('.agenda-create') && !!document.querySelector('.agenda-waitlist')");
  await evaluate("document.querySelector('.agenda-waitlist').click()");
  await waitFor("!!document.querySelector('.waitlist-request > button')");
  await evaluate("window.confirm = () => false; document.querySelector('.waitlist-request > button').click()");
  assert.equal(await evaluate("window.waitlistEntries.length"), 1);
  await evaluate("window.confirm = () => true; document.querySelector('.waitlist-request > button').click()");
  await waitFor("document.querySelector('.waitlist-panel')?.textContent.includes('Aucune demande')");
  console.log("Professional waitlist settings, enrollment, offers and explicit appointment preparation passed.");
  await evaluate("document.querySelector('.pro-mobile-menu').click()");
  await clickLabel(".pro-sidebar nav", "RDV annulés");
  await waitFor("document.querySelectorAll('.cancellation button').length === 3");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  await evaluate("document.querySelectorAll('.cancellation button')[1].click()");
  await waitFor("document.querySelector('.agenda-create [role=alert]')?.textContent.includes('incomplet')");
  assert.equal(await evaluate("document.querySelector('.agenda-service-picker input').checked"), false);
  await key("Escape");
  await evaluate("document.querySelector('.pro-mobile-menu').click()");
  await clickLabel(".pro-sidebar nav", "RDV annulés");
  await waitFor("document.querySelectorAll('.cancellation button').length === 3");
  await evaluate("document.querySelectorAll('.cancellation button')[2].click()");
  await waitFor("document.querySelector('.agenda-create')?.textContent.includes('Choisissez un collaborateur')");
  assert.equal(await evaluate("!!document.querySelector('.agenda-create [role=alert], .agenda-create input[type=radio]:checked')"), false);
  assert.equal(await evaluate("document.querySelector('.agenda-create .auth-submit').disabled"), true);
  await key("Escape");
  await evaluate("document.querySelector('.pro-mobile-menu').click()");
  await clickLabel(".pro-sidebar nav", "RDV annulés");
  await waitFor("!!document.querySelector('.cancellation button')");
  await evaluate("document.querySelector('.cancellation button').click()");
  await waitFor("document.querySelector('.agenda-create input[value=\"11:30\"]')?.checked");
  assert.match(await evaluate("document.querySelector('.agenda-create').textContent"), /900 DA.*Total : 30 min · 1.000 DA/s);
  assert.equal(await evaluate("window.appointmentMutations"), mutationsBeforeCreation);
  await evaluate("document.querySelector('.agenda-create .auth-submit').click()");
  await waitFor("!!document.querySelector('.agenda-create [role=alert]')");
  assert.deepEqual(await evaluate("window.lastAppointmentPayload"), { action: "book", rebookFrom: 9, clientId: 7,
    serviceIds: [1], staffId: 1, date: "2026-11-19", time: "11:30", expectedPrice: 1000, expectedDuration: 30 });
  await key("Escape");
  await waitFor("!document.querySelector('.agenda-create')");
  console.log("Agenda display order, cancellation recovery and client statistics passed.");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const mobileTab = (index) => evaluate(`document.querySelectorAll('.pro-mobile-tabs button')[${index}].click()`);
  await mobileTab(1);
  await waitFor("!!document.querySelector('.cash-mobile-nav[open] .cash-menu-group button')");
  await evaluate("document.querySelector('.cash-mobile-nav button').click()");
  await waitFor("!!document.querySelector('.pro-panel .service-list button')");
  await evaluate("document.querySelector('.pro-panel .service-list button').click()");
  await evaluate(`(() => {
    const quantity = document.querySelector('.pro-panel input[type=number]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(quantity, '2');
    quantity.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await mobileTab(0);
  await waitFor("!!document.querySelector('.agenda-booking')");
  await evaluate("document.querySelector('.agenda-shortcuts button:last-child').click()");
  await waitFor("document.querySelector('.cash-resume')?.textContent.includes('2 × Shampooing')");
  assert.equal(await evaluate("document.querySelector('.cash-mobile-nav').open"), false);
  await evaluate("document.querySelector('.cash-resume .auth-submit').click()");
  await waitFor("document.querySelector('.pro-panel input[type=number]')?.value === '2'");
  assert.match(await evaluate("document.querySelector('.pro-panel .auth-form').textContent"), /Total : 1.?500 DA/);
  await evaluate("Array.from(document.querySelectorAll('.pro-tabs button')).find(b => b.textContent === 'Agenda').click()");
  await waitFor("!!document.querySelector('.agenda-booking')");
  await evaluate("document.querySelector('.agenda-booking').click()");
  await waitFor("!!document.querySelector('.agenda-cash-button')");
  await evaluate("document.querySelector('.agenda-cash-button').click()");
  await waitFor("document.querySelector('.pro-tabs [aria-current=page]')?.textContent === 'Caisse'");
  await waitFor("document.querySelector('.cash-checkout h2')?.textContent === 'Encaisser le rendez-vous'");
  assert.match(await evaluate("document.querySelector('.cash-checkout').textContent"), /Test Client.*Coupe.*Total du rendez-vous1.?000 DA/);
  const openProducts = async () => {
    await evaluate("document.querySelector('.cash-products > button').click()");
    await waitFor("!!document.querySelector('.cash-product-picker[open] .service-row button')");
  };
  const productQuantity = ".cash-products input[type=number]";
  assert.equal(await evaluate("!!document.querySelector('.cash-checkout .cash-line-list :is(input,button)')"), false);
  assert.equal(await evaluate("!!document.querySelector('.cash-products input')"), false, "the standalone draft stays separate");
  await openProducts();
  assert.equal(await evaluate("document.activeElement.name"), "q");
  assert.equal(await evaluate("!!document.querySelector('.cash-product-picker select')"), false);
  assert.equal(await evaluate("document.querySelector('.cash-product-picker .service-row:last-child button').disabled"), true);
  await key("Escape");
  await waitFor("!document.querySelector('.cash-product-picker').open && document.activeElement.matches('.cash-products > button')");
  await openProducts();
  await setInput(".cash-product-picker input", "BA-1");
  await key("Enter");
  await waitFor("document.querySelectorAll('.cash-product-picker .service-row').length === 1");
  assert.deepEqual(await evaluate("window.cashCatalogQuery"), { view: "catalog", kind: "product", q: "BA-1" });
  await evaluate("document.querySelector('.cash-product-picker .service-row button').click(); document.querySelector('.cash-products > button').click()");
  await waitFor("document.querySelectorAll('.cash-product-picker[open] .service-row').length === 3");
  assert.equal(await evaluate("document.activeElement.matches('.cash-product-picker input') && document.activeElement.value === ''"), true);
  assert.equal(await evaluate("document.querySelectorAll('.cash-product-picker .service-row button')[1].disabled"), true);
  await evaluate("document.querySelector('.cash-product-picker .service-row button').click()");
  await waitFor("document.querySelectorAll('.cash-products input').length === 2");
  await evaluate("document.querySelector('.cash-products button[aria-label=\"Retirer Shampooing\"]').click()");
  await setInput(productQuantity, "4");
  await waitFor("document.querySelector('.cash-products [role=alert]')?.textContent.includes('1 à 3')");
  assert.equal(await evaluate("document.querySelector('.cash-payment-card button').disabled"), true);
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.cash-products .cash-amount strong, .cash-payment-card .cash-amount strong'), el => el.textContent)"), ["—", "—"]);
  await setInput(productQuantity, "3");
  await evaluate(`document.querySelector('${productQuantity}').focus()`);
  await key("Enter");
  assert.equal(await evaluate("window.cashRequests.length"), 0, "Enter while editing a quantity must not confirm payment");
  assert.match(await evaluate("document.querySelector('.cash-products').textContent"), /Total produits1.?200 DA/);
  assert.match(await evaluate("document.querySelector('.cash-payment-card').textContent"), /Total du ticket2.?200 DA/);
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  await mobileTab(0);
  await waitFor("!!document.querySelector('.agenda-booking')");
  await evaluate("document.querySelector('.agenda-booking').click()");
  await waitFor("!!document.querySelector('.agenda-cash-button')");
  await evaluate("document.querySelector('.agenda-cash-button').click()");
  await waitFor("document.querySelector('.cash-resume')?.textContent.includes('3 × Baume')");
  await evaluate("document.querySelector('.cash-resume .auth-submit').click()");
  await waitFor("document.querySelector('.cash-products input')?.value === '3'");
  assert.match(await evaluate("document.querySelector('.cash-checkout').textContent"), /Total du rendez-vous1.?000 DA.*Total du ticket2.?200 DA/);
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate(`(() => {
    const [summary, payment] = document.querySelectorAll('.cash-checkout-card');
    return summary.getBoundingClientRect().top === payment.getBoundingClientRect().top;
  })()`), true, "the desktop checkout shows the total next to the payment");
  assert.equal(await evaluate("window.cashRequests.length"), 0, "opening checkout must not record a sale");
  assert.equal(await evaluate("Array.from(document.querySelectorAll('.cash-desktop-nav button')).find(b => b.textContent === 'Tickets en attente').disabled"), true);
  assert.equal(await evaluate("document.querySelectorAll('.pro-sidebar .cash-menu-group').length"), 4);
  assert.equal(await evaluate("document.querySelector('.cash-desktop-nav').getBoundingClientRect().right <= document.querySelector('.pro-panel').getBoundingClientRect().left"), true);
  await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 640, deviceScaleFactor: 1, mobile: true });
  await evaluate(`(() => {
    const confirm = document.querySelector('.cash-payment-card button[type=submit]');
    const nav = document.querySelector('.pro-mobile-tabs').getBoundingClientRect();
    window.scrollBy({ top: confirm.getBoundingClientRect().bottom - nav.top + 6, behavior: "instant" });
    confirm.click();
  })()`);
  await waitFor("document.querySelector('.pro-panel [role=alert]')?.textContent.includes('temporairement indisponible')");
  await waitFor("document.querySelector('.cash-payment-card [role=alert]').getBoundingClientRect().bottom <= document.querySelector('.pro-mobile-tabs').getBoundingClientRect().top");
  assert.match(await evaluate("document.querySelector('.pro-panel .auth-form button[type=submit]').textContent"), /Réessayer la même vente/);
  assert.equal(await evaluate("!!document.querySelector('.cash-products :is(input,button):enabled')"), false, "never edit a sale awaiting retry");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await evaluate("document.querySelector('.pro-panel .auth-form button[type=submit]').click()");
  await waitFor("document.querySelector('.appointment-card h3')?.textContent === 'Détail de la vente n° 21'");
  await waitFor("!!document.querySelector('.cash-journal-selected')");
  await waitFor("document.querySelector('.cash-sale-detail')?.textContent.includes('3 × Baume')");
  assert.match(await evaluate("document.querySelector('.cash-sale-detail .cash-amount').textContent"), /2.?200 DA/);
  assert.equal(await evaluate("document.querySelector('.cash-recorded').textContent"), "Règlement enregistré · Vente n° 21");
  assert.equal(await evaluate(`(() => {
    const entries = document.querySelector('.cash-journal-entries').getBoundingClientRect();
    const detail = document.querySelector('.cash-sale-detail').getBoundingClientRect();
    return entries.top === detail.top && entries.right < detail.left;
  })()`), true, "on desktop the journal keeps the selected sale beside the operations");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate(`(() => {
    const entries = document.querySelector('.cash-journal-entries').getBoundingClientRect();
    const detail = document.querySelector('.cash-sale-detail').getBoundingClientRect();
    return detail.bottom < entries.top && document.documentElement.scrollWidth <= innerWidth;
  })()`), true, "on mobile the sale detail appears first without page overflow");
  assert.equal(await evaluate("document.querySelector('.cash-sale-void').open"), false);
  const cashRequests = await evaluate("window.cashRequests");
  assert.equal(cashRequests.length, 2);
  assert.deepEqual(cashRequests[0], cashRequests[1], "retrying an uncertain response must reuse the same request");
  assert.equal(cashRequests[0].appointmentId, 3);
  assert.equal(cashRequests[0].action, "record");
  assert.equal(cashRequests[0].paymentMethod, "cash");
  assert.ok(cashRequests[0].requestKey);
  assert.deepEqual(cashRequests[0].lines, [
    { kind: "service", id: 1, quantity: 1, expectedPrice: 1000 },
    { kind: "product", id: 1, quantity: 3, expectedPrice: 400 },
  ]);
  await evaluate("document.querySelector('.cash-result button').click()");
  await waitFor("!!document.querySelector('.agenda-booking')");
  await mobileTab(1);
  await waitFor("document.querySelector('.cash-resume')?.textContent.includes('2 × Shampooing')");
  await evaluate("document.querySelector('.cash-resume .auth-submit').click()");
  await waitFor("!!document.querySelector('.pro-panel .form-fieldset button')");
  await evaluate("document.querySelector('.pro-panel .form-fieldset button').click()");
  await mobileTab(0);
  await waitFor("!!document.querySelector('.agenda-booking')");
  await evaluate("document.querySelector('.agenda-booking').click()");
  await waitFor("!!document.querySelector('.agenda-detail')");
  assert.equal(await evaluate("!!document.querySelector('.agenda-cash-button')"), false);
  assert.match(await evaluate("document.querySelector('.agenda-detail').textContent"), /possède déjà une vente/);
  await evaluate("Array.from(document.querySelectorAll('.agenda-detail button')).find(b => b.textContent === 'Voir la vente n° 21').click()");
  await waitFor("document.querySelector('.appointment-card h3')?.textContent === 'Détail de la vente n° 21'");
  assert.equal(await evaluate("document.querySelector('.cash-desktop-nav [aria-current=page]').textContent"), "Journal de caisse");
  await waitFor("document.querySelector('.appointment-card')?.textContent.includes('Coupe')");
  assert.equal(await evaluate("!!document.querySelector('.cash-recorded')"), false, "consultation does not announce a new payment");
  assert.equal(await evaluate("window.cashRequests.length"), 2, "consulting a linked sale must not record a payment");
  await evaluate("Array.from(document.querySelectorAll('.pro-tabs button')).find(b => b.textContent === 'Agenda').click()");
  await waitFor("document.querySelectorAll('.agenda-booking').length === 2");
  await evaluate("document.querySelectorAll('.agenda-booking')[1].click()");
  await waitFor("!!document.querySelector('.agenda-detail')");
  assert.match(await evaluate("document.querySelector('.agenda-detail').textContent"), /journal \(annulée\)/);
  assert.equal(await evaluate("!!document.querySelector('.agenda-cash-button')"), false);
  await evaluate("Array.from(document.querySelectorAll('.agenda-detail button')).find(b => b.textContent === 'Voir la vente n° 20').click()");
  await waitFor("document.querySelector('.appointment-card')?.textContent.includes('Erreur de saisie')");
  assert.equal(await evaluate("document.querySelector('.appointment-card h3').textContent"), "Détail de la vente n° 20");
  assert.equal(await evaluate("!!document.querySelector('.appointment-card form')"), false, "a voided sale cannot be voided again");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= window.innerWidth"), true);
  await evaluate("Array.from(document.querySelectorAll('.pro-tabs button')).find(b => b.textContent === 'Agenda').click()");
  await waitFor("!!document.querySelector('.agenda-booking')");
  await evaluate("window.saleLookupFails = true; document.querySelector('.agenda-booking').click()");
  await waitFor("!!document.querySelector('.agenda-detail')");
  await evaluate("Array.from(document.querySelectorAll('.agenda-detail button')).find(b => b.textContent === 'Voir la vente n° 21').click()");
  await waitFor("document.querySelector('.appointment-card [role=alert]')?.textContent === 'Vente introuvable.'");
  assert.equal(await evaluate("!!document.querySelector('.appointment-card form')"), false);
  assert.equal(await evaluate("window.cashRequests.length"), 2);
  await evaluate("Array.from(document.querySelectorAll('.pro-tabs button')).find(b => b.textContent === 'Agenda').click()");
  await waitFor("!!document.querySelector('.agenda-booking')");
  await evaluate("Array.from(document.querySelectorAll('.pro-tabs button')).find(b => b.textContent === 'Caisse').click()");
  await waitFor("document.querySelector('.cash-desktop-nav [aria-current=page]')?.textContent === 'Nouveau ticket'");
  assert.equal(await evaluate("document.querySelector('.cash-resume')"), null);
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await waitFor("!!document.querySelector('.cash-mobile-nav[open] nav')?.getClientRects().length");
  assert.equal(await evaluate("Array.from(document.querySelectorAll('.cash-mobile-nav p')).filter(p => p.textContent.endsWith('(bientôt disponible)') && !p.querySelector('a,button')).length"), 4);
  await evaluate("Array.from(document.querySelectorAll('.cash-mobile-nav button')).find(b => b.textContent === 'Journal de caisse').click()");
  await waitFor("!!document.querySelector('.cash-journal') && !document.querySelector('.cash-mobile-nav').open");
  assert.equal(await evaluate("!!document.querySelector('.appointment-card')"), false, "normal cash navigation must not reopen an old sale");
  const openMobileCash = async (label) => {
    await evaluate("document.querySelector('.cash-mobile-nav summary').click()");
    await waitFor("document.querySelector('.cash-mobile-nav').open");
    await evaluate(`Array.from(document.querySelectorAll('.cash-mobile-nav button')).find(b => b.textContent === ${JSON.stringify(label)}).click()`);
  };
  await openMobileCash("Règlements");
  await waitFor("document.querySelector('.cash-payments tbody button')?.textContent === 'n° 21'");
  await evaluate(`(() => {
    const form = document.querySelector('.cash-payments form');
    form.elements.method.value = 'cash';
    form.requestSubmit();
  })()`);
  await waitFor("document.querySelector('.cash-payments a')?.href.includes('method=cash')");
  await openMobileCash("Cartes cadeaux en salon");
  await evaluate(`(() => {
    const select = Array.from(document.querySelectorAll('.pro-panel select')).find(e => e.querySelector('option[value="expired"]'));
    select.value = 'expired';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor("document.querySelector('.pro-panel a[href*=cards-csv]')?.href.includes('status=expired') && document.querySelector('.pro-panel > section .service-row')?.textContent.includes('Expirée')");
  await openMobileCash("Fond de caisse");
  await waitFor("document.querySelector('.cash-drawer form h3')?.textContent.includes('fond d’ouverture')");
  const submitDrawer = (amount, note) => evaluate(`(() => {
    const form = document.querySelector('.cash-drawer form');
    form.elements.amount.value = ${JSON.stringify(amount)};
    if (form.elements.note) form.elements.note.value = ${JSON.stringify(note)};
    form.requestSubmit();
  })()`);
  await submitDrawer(200, "");
  await waitFor("document.querySelector('.cash-drawer form h3')?.textContent === 'Enregistrer un mouvement'");
  await submitDrawer(50, "Appoint");
  await waitFor("document.querySelector('.cash-drawer tbody')?.textContent.includes('Appoint')");
  assert.match(await evaluate("document.querySelector('.cash-drawer .cash-kpis article:last-child').textContent"), /Espèces attendues1.?250 DA/);
  await evaluate(`(() => {
    const input = document.querySelector('.cash-drawer input[type=date]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '2026-11-18');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor("document.querySelector('.cash-drawer')?.textContent.includes('consultation uniquement') && !document.querySelector('.cash-drawer form')");
  await openMobileCash("Rapports de caisse");
  await waitFor("document.querySelector('.cash-reports tbody')?.textContent.includes('Coupe test')");
  const selectReport = (kind) => evaluate(`(() => {
    const select = document.querySelector('.cash-reports select');
    select.value = ${JSON.stringify(kind)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await selectReport("product");
  await waitFor("document.querySelector('.cash-reports tbody')?.textContent.includes('Shampooing test') && document.querySelector('.cash-reports a')?.href.includes('kind=product')");
  await selectReport("voids");
  await waitFor("document.querySelector('.cash-reports tbody')?.textContent.includes('Erreur de saisie') && document.querySelector('.cash-reports a')?.href.includes('view=voids-csv')");
  await selectReport("team");
  await waitFor("document.querySelector('.cash-reports tbody')?.textContent.includes('Équipe testInactif') && document.querySelector('.cash-reports a')?.href.includes('view=team-report-csv')");
  await selectReport("comparison");
  await waitFor("document.querySelector('.cash-reports table')?.textContent.includes('13/10/2026 – 31/10/2026') && document.querySelector('.cash-reports a')?.href.includes('view=comparison-csv')");
  assert.match(await evaluate("document.querySelector('.cash-reports tbody').textContent"), /\+300 DA/);
  await openMobileCash("État des stocks");
  await waitFor("document.querySelector('.pro-panel > section .service-row')?.textContent.includes('Maximum : 5')");
  await evaluate(`(() => {
    const input = document.querySelector('.pro-panel input[name=category]');
    input.value = 'Soins';
    input.form.requestSubmit();
    const stock = Array.from(input.form.querySelectorAll('select')).find(select => select.querySelector('option[value=over]'));
    stock.value = 'over';
    stock.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor("window.inventoryQuery?.category === 'Soins' && window.inventoryQuery?.stock === 'over'");
  assert.match(await evaluate("document.querySelector('.pro-panel a[href*=format]').href"), /category=Soins&stock=over/);
  await waitFor("document.querySelector('.pro-panel select option[value=\"7\"]')?.textContent === 'Fournisseur test'");
  await evaluate(`(() => {
    const select = document.querySelector('.pro-panel .booking-toolbar select:has(option[value="7"])');
    select.value = '7';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor("window.inventoryQuery?.supplier === '7' && document.querySelector('.pro-panel a[href*=format]')?.href.includes('supplier=7')");
  const orderSection = `document.querySelector('section[aria-label="Commandes fournisseurs"]')`;
  const orderButton = (text) => evaluate(`Array.from(${orderSection}.querySelectorAll('button')).find(button => button.textContent === ${JSON.stringify(text)}).click()`);
  await orderButton("Nouvelle commande");
  await waitFor(`!!${orderSection}.querySelector('option[value="1"]')`);
  await evaluate(`(() => {
    const section = ${orderSection};
    for (const value of ['7', '1']) {
      const select = section.querySelector('select:has(option[value="' + value + '"])');
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  })()`);
  const setOrderQuantity = (value) => evaluate(`(() => {
    const input = ${orderSection}.querySelector('input[type="number"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '${value}');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor(`!!${orderSection}.querySelector('input[type="number"]')`);
  await setOrderQuantity(4);
  await orderButton("Enregistrer la commande");
  await waitFor(`${orderSection}.textContent.includes('0 reçue(s) sur 4 commandée(s)')`);
  await setOrderQuantity(2);
  await orderButton("Enregistrer la réception");
  await waitFor(`${orderSection}.textContent.includes('2 reçue(s) sur 4 commandée(s)') && window.stockReceipt?.orderId === 3`);
  const batchSection = `document.querySelector('section[aria-label="Opérations de stock en masse"]')`;
  const batchButton = (text) => evaluate(`Array.from(${batchSection}.querySelectorAll('button')).find(button => button.textContent === ${JSON.stringify(text)}).click()`);
  await batchButton("Préparer une opération");
  await waitFor(`!!${batchSection}.querySelector('option[value="2"]')`);
  for (const value of ["count", "1", "2"]) {
    await evaluate(`(() => {
      const select = ${batchSection}.querySelector('select:has(option[value="${value}"])');
      select.value = '${value}';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
  }
  await evaluate(`(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    [...${batchSection}.querySelectorAll('form.auth-form input')].forEach((input, index) => {
      set.call(input, ['0', '3', 'Inventaire du soir'][index]);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  })()`);
  await batchButton("Vérifier le lot");
  await waitFor(`${batchSection}.textContent.includes('Lotion test : 8 → 0 unité(s)') && !window.stockBatch`);
  await batchButton("Confirmer l’opération");
  await waitFor(`${batchSection}.textContent.includes('Opération n° 42 enregistrée.')`);
  assert.deepEqual(await evaluate("window.stockBatch.items"), [
    { productId: 1, quantity: 0, stockVersion: "19" }, { productId: 2, quantity: 3, stockVersion: "20" },
  ]);
  await openMobileCash("Nouveau ticket");
  await evaluate("document.querySelector('.pro-panel .service-list button').click()");
  await waitFor("!!document.querySelector('.pro-panel .auth-form select')");
  await evaluate(`(() => {
    const method = document.querySelector('.pro-panel .auth-form select');
    method.value = 'card';
    method.dispatchEvent(new Event('change', { bubbles: true }));
    window.failNextCash = true;
  })()`);
  await evaluate("document.querySelector('.pro-panel .auth-form button[type=submit]').click()");
  await waitFor("document.querySelector('.pro-panel [role=alert]')?.textContent.includes('temporairement indisponible')");
  await mobileTab(0);
  await waitFor("!!document.querySelector('.agenda-booking')");
  await mobileTab(1);
  await waitFor("document.querySelector('.cash-resume [role=alert]')?.textContent.includes('incertain')");
  await evaluate("document.querySelector('.cash-resume .auth-submit').click()");
  await waitFor("document.querySelector('.pro-panel .auth-form select')?.value === 'card'");
  assert.equal(await evaluate("window.cashRequests.length"), 3, "resuming never submits a payment");
  await evaluate("document.querySelector('.pro-panel .auth-form button[type=submit]').click()");
  await waitFor("!!document.querySelector('.cash-recorded')");
  const [failedSale, retriedSale] = await evaluate("window.cashRequests.slice(2)");
  assert.deepEqual(failedSale, retriedSale);
  assert.equal(retriedSale.paymentMethod, "card");
  assert.equal(retriedSale.appointmentId, undefined);
  await mobileTab(0);
  await waitFor("!!document.querySelector('.agenda-booking')");
  await mobileTab(1);
  await waitFor("document.querySelector('.cash-mobile-nav').open && !!document.querySelector('.pro-panel .service-list button')");
  assert.equal(await evaluate("document.querySelector('.cash-resume')"), null, "a paid basket must not be offered again");
  console.log("Agenda keyboard, mobile, rescheduling and checkout checks passed.");

  await send("Page.navigate", { url: `${origin}/masalledereception/recherche?q=Coupe&ville=S%C3%A9tif&wilaya=19&categorie=coiffeur&page=2` });
  await waitFor("window.directoryQuery?.page === '2'");
  const filterValues = () => evaluate("Object.fromEntries(new FormData(document.querySelector('.results-filters')))");
  assert.deepEqual(await filterValues(), { q: "Coupe", ville: "Sétif", wilaya: "19", tri: "", note: "" });
  await evaluate(`(() => {
    const input = document.querySelector('.results-filters input[name=ville]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Set');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor("document.querySelector('.results-filters [role=option]')?.textContent.includes('Sétif')");
  assert.match(await evaluate("document.querySelector('.results-summary').textContent"), /Sétif · Wilaya : Sétif/);
  assert.equal(await evaluate("document.documentElement.scrollWidth <= window.innerWidth"), true);
  await evaluate(`(() => {
    const form = document.querySelector('.results-filters');
    form.elements.q.value = '  Brushing  ';
    form.elements.ville.value = ' ';
    form.elements.wilaya.value = '31';
    form.elements.tri.value = 'prix';
    form.elements.note.value = '4.5';
    form.requestSubmit();
  })()`);
  await waitFor("window.directoryQuery?.wilaya === '31'");
  assert.deepEqual(await evaluate("window.directoryQuery"), { q: "Brushing", wilaya: "31", categorie: "coiffeur", tri: "prix", note: "4.5" });
  assert.match(await evaluate("document.querySelector('.results-summary').textContent"), /Brushing.*Wilaya : Oran.*4,5 et plus.*Prix croissant/);
  const nextResults = await evaluate("document.querySelector('.results-page .pagination a').href");
  assert.equal(new URL(nextResults).searchParams.get("tri"), "prix");
  assert.equal(new URL(nextResults).searchParams.get("note"), "4.5");
  assert.equal(new URL(nextResults).searchParams.get("page"), "2");
  const allCategories = await evaluate("document.querySelector('#categories a').href");
  assert.equal(new URL(allCategories).searchParams.get("tri"), "prix");
  assert.equal(new URL(allCategories).searchParams.get("note"), "4.5");
  await evaluate("history.back()");
  await waitFor("window.directoryQuery?.page === '2' && document.querySelector('.results-summary')?.textContent.includes('Coupe')");
  assert.deepEqual(await evaluate("window.directoryQuery"), { q: "Coupe", ville: "Sétif", wilaya: "19", categorie: "coiffeur", page: "2" });
  assert.equal((await filterValues()).note, "");
  await setInput(".results-filters [name=tri]", "note");
  await setInput(".results-filters [name=note]", "3.5");
  await evaluate("document.querySelector('.results-filters').requestSubmit()");
  await waitFor("window.directoryQuery?.tri === 'note' && document.querySelectorAll('.empty-results a').length === 2");
  assert.equal(await evaluate("window.directoryQuery.note"), "3.5");
  await evaluate("document.querySelector('.empty-results a').click()");
  await waitFor("!window.directoryQuery.note && !!document.querySelector('.empty-results a')");
  assert.deepEqual(await evaluate("window.directoryQuery"), { q: "Coupe", ville: "Sétif", wilaya: "19", categorie: "coiffeur", tri: "note" });
  console.log("Public directory filters and rating reset passed.");

  await send("Page.navigate", { url: `${origin}/masalledereception/recherche?q=Coupe&ville=S%C3%A9tif&wilaya=19&categorie=coiffeur&tri=prix&page=2` });
  await waitFor("window.directoryQuery?.tri === 'prix' && document.querySelectorAll('.empty-results a').length === 1");
  assert.match(await evaluate("document.querySelector('.empty-results a').textContent.trim()"), /wilaya de Sétif/);
  await evaluate("document.querySelector('.empty-results a').click()");
  await waitFor("window.directoryQuery?.wilaya === '19' && !window.directoryQuery.ville && document.querySelector('.empty-results a')?.textContent.includes('Algérie')");
  assert.deepEqual(await evaluate("window.directoryQuery"), { q: "Coupe", wilaya: "19", categorie: "coiffeur", tri: "prix" });
  await evaluate("document.querySelector('.empty-results a').click()");
  await waitFor("!window.directoryQuery?.wilaya && !!document.querySelector('.empty-results h2')");
  assert.deepEqual(await evaluate("window.directoryQuery"), { q: "Coupe", categorie: "coiffeur", tri: "prix" });
  assert.equal(await evaluate("!!document.querySelector('.empty-results a')"), false);

  await send("Page.navigate", { url: `${origin}/masalledereception/` });
  await waitFor("!!document.querySelector('.search-panel .location-field input')");
  await evaluate(`(() => {
    const input = document.querySelector('.search-panel .location-field input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Gh');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor("document.querySelector('.search-panel input[role=combobox]')?.value === 'Gh'");
  assert.equal(await evaluate("document.querySelector('.search-panel [role=listbox]')"), null);
  await evaluate(`(() => {
    const input = document.querySelector('.search-panel .location-field input');
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'gha');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor("Array.from(document.querySelectorAll('.search-panel [role=option]')).some(option => option.textContent.includes('GhazaouetTlemcen (13)'))");
  assert.equal(await evaluate("document.querySelector('.search-panel input[role=combobox]').value"), "gha");
  await evaluate(`(() => {
    Array.from(document.querySelectorAll('.search-panel [role=option]')).find(option => option.textContent.startsWith('Ghazaouet')).click();
    const form = document.querySelector('.search-panel');
    const input = form.querySelector('.service-field input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'coiffure');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await evaluate("document.querySelector('.search-panel').requestSubmit()");
  await waitFor("document.querySelector('.salon-grid h2')?.textContent === 'Salon de Ghazaouet'");
  assert.match(await evaluate("document.querySelector('.salon-grid .review-score').textContent"), /4[,.]3\/5 · 2 avis/);
  assert.deepEqual(await evaluate("window.directoryQuery"), { ville: "Ghazaouet", wilaya: "13", q: "coiffure" });
  await evaluate("void (window.originalSearchForm = document.querySelector('.results-filters'))");
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const requests = await evaluate("window.directoryRequests");
    await evaluate("document.querySelector('.results-filters').requestSubmit()");
    await waitFor(`window.directoryRequests > ${requests} && document.querySelector('.salon-grid h2')?.textContent === 'Salon de Ghazaouet'`);
    assert.equal(await evaluate("document.querySelectorAll('.results-filters').length === 1 && document.querySelector('.results-filters') === window.originalSearchForm"), true);
  }
  console.log("Algerian city suggestions passed.");

  const directoryUrl = `${origin}/masalledereception/recherche?q=coiffure&ville=Ghazaouet&wilaya=13&tri=popularite&note=4&categorie=coiffeur&page=2#categories`;
  await send("Page.navigate", { url: directoryUrl });
  for (const [link, back] of [[".back-link", "document.querySelector('.booking-content .results-back').click()"], [".next-slot", "history.back()"]]) {
    await waitFor("document.querySelector('.salon-grid .next-slot')?.textContent.includes('Demain à 11:30')");
    const top = await evaluate("window.scrollTo({top: 320, behavior: 'instant'}); window.scrollY");
    assert.ok(top > 0);
    await evaluate(`document.querySelector('.salon-grid ${link}').click()`);
    await waitFor("!!document.querySelector('.booking-content h1')");
    if (link === ".next-slot") {
      await waitFor("document.querySelector('.booking-time-option input[value=\"11:30\"]')?.checked");
      assert.equal(await evaluate("document.querySelector('.booking-content select').value"), "1");
      assert.equal(await evaluate("document.querySelector('.booking-content input[type=date]').value"), "2026-11-20");
    } else assert.equal(await evaluate("document.querySelectorAll('.booking-content input:checked').length"), 0);
    assert.equal(await evaluate("window.appointmentMutations"), 0);
    await evaluate(back);
    await waitFor(`document.activeElement.matches('.salon-grid ${link}')`);
    assert.equal(await evaluate("location.href"), directoryUrl);
    assert.equal(await evaluate("window.scrollY"), top);
    assert.equal(await evaluate("document.querySelectorAll('.results-filters').length"), 1);
    assert.deepEqual(await filterValues(), { q: "coiffure", ville: "Ghazaouet", wilaya: "13", tri: "popularite", note: "4" });
  }
  await setInput(".results-filters [name=tri]", "disponibilite");
  await setInput(".results-filters [name=note]", "");
  await evaluate("window.clientBookingTest = true; document.querySelector('.results-filters').requestSubmit()");
  await waitFor("!!document.querySelector('.salon-grid button.favorite-toggle')");
  assert.deepEqual(await evaluate("window.directoryQuery"), { q: "coiffure", ville: "Ghazaouet", wilaya: "13", categorie: "coiffeur", tri: "disponibilite" });
  await evaluate("document.querySelector('.salon-grid button.favorite-toggle').click()");
  await waitFor("window.favoriteSalons[0]?.id === 2");

  await send("Page.navigate", { url: `${origin}/masalledereception/salons/1` });
  await waitFor("document.querySelector('.booking-content h1')?.textContent === 'Salon test'");
  assert.equal(await evaluate("document.querySelector('.booking-content .results-back').pathname"), "/masalledereception/recherche");
  assert.equal(await evaluate("!!window.reviewQuery"), false, "the review list loads on demand");
  await evaluate("document.querySelector('.salon-reviews-open').focus(); document.activeElement.click()");
  await waitFor("document.querySelector('.review-dialog:modal .review-entry')?.textContent.includes('Accueil agréable')");
  assert.equal(await evaluate("window.reviewQuery.salonId"), "1");
  assert.match(await evaluate("document.querySelector('.review-response').textContent"), /Merci !/);
  await evaluate("document.querySelector('.review-list .pagination button').click()");
  await waitFor("document.querySelector('.review-entry')?.textContent.includes('شكراً')");
  await key("Escape");
  await waitFor("!document.querySelector('.review-dialog') && document.activeElement.matches('.salon-reviews-open')");
  const stepLabel = () => evaluate("document.querySelector('.booking-steps [aria-current=step]').textContent");
  assert.equal(await stepLabel(), "1. Prestation");
  await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"1\"]').click()");
  await waitFor("document.querySelectorAll('.booking-time-option').length === 4");
  assert.equal(await stepLabel(), "2. Horaire");
  assert.equal(await evaluate("document.querySelector('.booking-time-picker legend').textContent"), "Horaire · 4 créneaux disponibles");
  assert.equal(await evaluate("document.querySelector('.booking-time-options').scrollWidth <= document.querySelector('.booking-time-options').clientWidth"), true);
  assert.equal(await evaluate("document.querySelector('.booking-content button[type=submit]').disabled"), true);
  await evaluate("Array.from(document.querySelectorAll('.booking-time-option input')).find(input => input.value === '10:30').click()");
  assert.equal(await evaluate("document.querySelector('.booking-time-option input[value=\"10:30\"]').checked"), true);
  assert.equal(await stepLabel(), "3. Confirmation");
  assert.equal(await evaluate("document.querySelector('.booking-content button[type=submit]').disabled"), false);
  assert.equal(await evaluate("document.querySelector('.booking-time-selected span').textContent"), "10:30");
  assert.match(await evaluate("document.querySelector('.booking-summary').textContent"), /1.?000 DA.*Paiement sur place/);
  assert.equal(await evaluate("!!document.querySelector('.booking-review')"), false);
  console.log("Mobile booking time selection passed.");

  await evaluate("window.teamBooking = true; document.querySelector('.booking-content input[name=bookingService]').click()");
  await waitFor("!document.querySelector('.booking-time-option')");
  await evaluate("document.querySelector('.booking-content input[name=bookingService]').click()");
  await waitFor("document.querySelector('.booking-content select')?.selectedOptions[0].textContent === 'Premier collaborateur disponible'");
  await evaluate("document.querySelector('.booking-time-option input[value=\"11:00\"]').click()");
  assert.match(await evaluate("document.querySelector('.booking-summary').textContent"), /Lina/);
  await evaluate(`(() => {
    const input = document.querySelector('.booking-content input[type=date]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '2026-11-20');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor("document.querySelector('.booking-content .next-slot')?.textContent.includes('Sonia')");
  assert.equal(await evaluate("document.querySelector('.booking-content button[type=submit]').disabled"), true);
  await evaluate("window.slotFreed = true; document.querySelector('.booking-content .waitlist-join button').click()");
  await waitFor("document.querySelectorAll('.booking-time-option').length === 3 && !document.querySelector('.waitlist-join')");
  assert.equal(await evaluate("window.waitlistEntries.length"), 0);
  assert.equal(await evaluate("document.querySelectorAll('.booking-time-option input:checked').length"), 0);
  await evaluate("window.slotFreed = false");
  await setInput(".booking-content input[type=date]", "2026-11-21");
  await waitFor("window.availabilityQuery.date === '2026-11-21'");
  await setInput(".booking-content input[type=date]", "2026-11-20");
  await waitFor("!!document.querySelector('.booking-content .waitlist-join button')");
  await evaluate("document.querySelector('.booking-content .waitlist-join button').click()");
  await waitFor("document.querySelector('.waitlist-join [role=status]')?.textContent.includes('Demande enregistrée')");
  assert.deepEqual(await evaluate("window.waitlistPayload"), { action: "join", date: "2026-11-20", serviceIds: [1], salonId: 1 });
  assert.equal(await evaluate("window.appointmentMutations"), 0);
  await evaluate("document.querySelector('.booking-content .next-slot').click()");
  await waitFor("document.querySelector('.booking-time-option input[value=\"11:00\"]')?.checked");
  assert.equal(await evaluate("window.availabilityQuery.date"), "2026-11-21");
  assert.equal(await evaluate("window.availabilityQuery.staffId"), "1");
  assert.equal(await evaluate("window.appointmentMutations"), 0);
  await evaluate(`(() => {
    const select = document.querySelector('.booking-content select');
    select.value = '';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor("document.querySelectorAll('.booking-time-option').length === 3");
  await evaluate("document.querySelector('.booking-time-option input[value=\"11:00\"]').click()");
  await evaluate("window.bookingConfirmationTest = true; document.querySelector('.booking-content button[type=submit]').click()");
  await waitFor("document.querySelector('.booking-confirmation')?.textContent.includes('Lina')");
  assert.equal(await evaluate("window.bookingPayload.staffId"), 2);
  await evaluate("document.querySelector('button.favorite-toggle').click()");
  await waitFor("document.querySelector('.favorite-toggle')?.getAttribute('aria-pressed') === 'true'");
  await evaluate("window.waitlistUnavailable = true; document.querySelector('.commercial-header a.admin-nav-link').click()");
  await waitFor("document.querySelector('.client-favorites a')?.textContent.includes('Salon test')");
  await evaluate("document.querySelector('.client-favorites button').click()");
  await waitFor("document.querySelector('.client-favorites')?.textContent.includes('Ajoutez vos établissements')");
  await waitFor("document.querySelector('.waitlist-panel [role=alert]')?.textContent.includes('Liste indisponible')");
  await evaluate("window.waitlistUnavailable = false; document.querySelector('.waitlist-panel .booking-toolbar button').click()");
  await waitFor("!!document.querySelector('.waitlist-request')");
  assert.equal(await evaluate("!!document.querySelector('.waitlist-offer')"), false);
  await evaluate("window.offerTime = '11:00'; document.querySelector('.waitlist-panel .booking-toolbar button').click()");
  await waitFor("!!document.querySelector('.waitlist-offer a')");
  await evaluate("document.querySelector('.waitlist-offer a').click()");
  await waitFor("document.querySelector('.booking-time-option input[value=\"11:00\"]')?.checked");
  assert.equal(await evaluate("window.availabilityQuery.staffId"), "1");
  assert.equal(await evaluate("window.availabilityQuery.date"), "2026-11-20");
  assert.equal(await evaluate("window.appointmentMutations"), 1, "a waitlist offer opens a selection without a second booking");
  await evaluate("document.querySelector('.commercial-header a.admin-nav-link').click()");
  await waitFor("!!document.querySelector('.waitlist-request > button')");
  await evaluate("window.confirm = () => true; document.querySelector('.waitlist-request > button').click()");
  await waitFor("document.querySelector('.waitlist-panel')?.textContent.includes('Aucune demande')");
  assert.deepEqual(await evaluate("window.waitlistPayload"), { action: "leave", entryId: 45 });
  assert.equal(await evaluate("window.appointmentMutations"), 1);
  console.log("First available collaborator, next free day, explicit confirmation and account favorites passed.");

  await send("Page.navigate", { url: `${origin}/masalledereception/salons/1?bookingTest=guest` });
  await waitFor("document.querySelector('.booking-content h1')?.textContent === 'Salon test' && document.querySelector('.booking-content a.inline-link')?.textContent.includes('Connexion')");
  await evaluate("window.teamBooking = true; document.querySelector('.booking-content input[name=bookingService][value=\"1\"]').click()");
  await waitFor("document.querySelector('.booking-content select')?.querySelector('option[value=\"1\"]')?.textContent === 'Sonia'");
  assert.equal(await evaluate("document.querySelector('.booking-content select').value"), "");
  await setInput(".booking-content input[type=date]", "2026-11-20");
  await waitFor("document.querySelector('.booking-actions a')?.textContent.includes('liste d’attente')");
  assert.equal(await evaluate("!!document.querySelector('.waitlist-join button')"), false);
  assert.equal(await evaluate("new URL(document.querySelector('.booking-actions a').href).searchParams.get('retour')"), "/salons/1?serviceId=1&date=2026-11-20");
  await setInput(".booking-content input[type=date]", "2026-11-19");
  await waitFor("!!document.querySelector('.booking-time-option input[value=\"10:30\"]')");
  console.log("Client waitlist signup, race recovery, offer selection, removal and guest sign-in link passed.");
  await evaluate("document.querySelector('.booking-time-option input[value=\"10:30\"]').click()");
  const loginUrl = await evaluate("document.querySelector('.booking-content a.inline-link').href");
  const returnTo = new URL(loginUrl).searchParams.get("retour");
  const returnParams = new URL(returnTo, origin).searchParams;
  assert.equal(new URL(returnTo, origin).pathname, "/salons/1");
  assert.equal(returnParams.get("serviceId"), "1");
  assert.equal(returnParams.get("date"), "2026-11-19");
  assert.equal(returnParams.get("time"), "10:30");
  assert.equal(returnParams.get("staffId"), "1");
  await evaluate("document.querySelector('.booking-content a.inline-link').click()");
  await waitFor("!!document.querySelector('.auth-form input[name=email]')");
  await evaluate(`(() => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const email = document.querySelector('.auth-form input[name=email]');
    const password = document.querySelector('.auth-form input[name=password]');
    setValue.call(email, 'client@example.test');
    email.dispatchEvent(new Event('input', { bubbles: true }));
    setValue.call(password, 'test-password');
    password.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor("!document.querySelector('.auth-form button[type=submit]').disabled");
  await evaluate("document.querySelector('.auth-form button[type=submit]').click()");
  await waitFor("window.location.pathname === '/masalledereception/salons/1' && !!document.querySelector('.booking-content h1')");
  await waitFor("document.querySelector('.booking-time-option input[value=\"10:30\"]')?.checked");
  await waitFor("!!document.querySelector('.booking-review')");
  const review = await evaluate("document.querySelector('.booking-review').textContent");
  assert.match(review, /Vos choix ont été retrouvés.*Coupe test.*19 novembre 2026.*10:30.*Sonia.*1.?000 DA.*Paiement sur place/);
  assert.equal(await evaluate("document.querySelector('.booking-choices').getClientRects().length"), 0);
  assert.equal(await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"1\"]').checked"), true);
  assert.equal(await evaluate("document.querySelector('.booking-content select').value"), "1");
  assert.equal(await evaluate("document.querySelector('.booking-content input[type=date]').value"), "2026-11-19");
  assert.equal(await evaluate("document.querySelector('.booking-content button[type=submit]').disabled"), false);
  assert.deepEqual(await evaluate("window.loginPayload"), { email: "client@example.test", password: "test-password" });
  await evaluate("document.querySelector('.booking-content button[type=button].admin-nav-link').click()");
  await waitFor("!document.querySelector('.booking-review') && document.activeElement.name === 'bookingService'");
  assert.equal(await evaluate("document.querySelector('.booking-time-option input[value=\"10:30\"]').checked"), true);
  await evaluate("window.bookingConfirmationTest = true; document.querySelector('.booking-content button[type=submit]').click()");
  await waitFor("!!document.querySelector('.booking-confirmation')");
  const confirmation = await evaluate("document.querySelector('.booking-confirmation').textContent");
  assert.match(confirmation, /Votre rendez-vous est confirmé/);
  assert.match(confirmation, /Salon test/);
  assert.match(confirmation, /Coupe test/);
  assert.match(confirmation, /19 novembre 2026.*10:30/);
  assert.match(confirmation, /Sonia/);
  assert.match(confirmation, /30 min/);
  assert.match(confirmation, /1.?000 DA/);
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.booking-confirmation .booking-actions > :is(a,button)')).map(action => action.textContent)"), ["Voir mes rendez-vous", "Ajouter au calendrier (.ics)"]);
  await evaluate("document.querySelector('.booking-confirmation .booking-actions button').click()");
  await waitFor("window.calendarFiles.length === 1");
  const calendarFile = await evaluate("window.calendarFiles[0]");
  assert.equal(calendarFile.type, "text/calendar;charset=utf-8");
  assert.match(calendarFile.text, /DTSTART:20261119T093000Z/);
  assert.match(calendarFile.text, /DTEND:20261119T100000Z/);
  assert.match(calendarFile.text, /LOCATION:10 rue de test\\, Sétif/);
  assert.deepEqual(await evaluate("window.bookingPayload"), {
    action: "book", salonId: "1", serviceId: "1", date: "2026-11-19", time: "10:30",
    expectedPrice: 1000, expectedDuration: 30, staffId: 1,
  });
  console.log("Booking choices preserved through client login.");

  await evaluate("Array.from(document.querySelectorAll('.booking-content a')).find(link => link.textContent === 'Voir mes rendez-vous').click()");
  await waitFor("document.querySelectorAll('.appointment-list .appointment-card').length === 2");
  assert.match(await evaluate("document.querySelector('.appointment-next .appointment-preview').textContent"), /Prochain rendez-vous.*Confirmé.*20 novembre 2026/);
  assert.equal(await evaluate("document.querySelectorAll('.appointment-detail:not([hidden])').length"), 0);
  await evaluate("document.querySelector('.appointment-next .appointment-open').click()");
  await waitFor("document.activeElement.matches('.appointment-detail h2') && document.querySelectorAll('.appointment-card:not([hidden])').length === 1");
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.appointment-detail:not([hidden]) .appointment-detail-actions > :is(a,button)')).map(action => action.textContent)"), [
    "Modifier le rendez-vous", "Ajouter au calendrier (.ics)", "Appeler le salon", "Annuler le rendez-vous",
  ]);
  assert.equal(await evaluate("document.documentElement.scrollWidth <= window.innerWidth"), true);
  await evaluate("document.querySelector('.appointment-return').click()");
  await waitFor("document.activeElement.matches('.appointment-next .appointment-open') && document.querySelectorAll('.appointment-card:not([hidden])').length === 2");
  await evaluate("document.querySelector('.appointment-next .appointment-open').click()");
  assert.equal(await evaluate("new URL(document.querySelector('.appointment-list a[href*=\"appointmentId=\"]').href).searchParams.get('version')"), "1");
  await evaluate("window.clientAppointments[0].version = null; document.querySelector('.booking-toolbar button').click()");
  await waitFor("Array.from(document.querySelectorAll('.appointment-list [role=alert]')).some(item => item.textContent.includes('version'))");
  assert.equal(await evaluate("document.querySelector('.appointment-list .review-reject').disabled"), true);
  assert.equal(await evaluate("!!document.querySelector('.appointment-list a[href*=\"appointmentId=\"]')"), false);
  await evaluate("window.clientAppointments[0].version = 1; document.querySelector('.booking-toolbar button').click()");
  await waitFor("!!document.querySelector('.appointment-list a[href*=\"appointmentId=\"]')");
  assert.match(await evaluate("document.querySelector('.appointment-list .appointment-card:nth-child(2)').textContent"), /Annulé.*Coupe annulée · 30 min.*Soin annulé · 45 min/);
  await evaluate("document.querySelector('.appointment-list .appointment-card a.admin-nav-link').click()");
  await waitFor("document.querySelectorAll('.booking-time-option').length === 4");
  assert.equal(await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"1\"]').checked"), true);
  assert.equal(await evaluate("document.querySelector('.booking-content select').value"), "1");
  assert.equal(await evaluate("document.querySelector('.booking-content input[type=date]').value"), "2026-11-20");
  assert.equal(await evaluate("document.querySelectorAll('.booking-time-option input:checked').length"), 0);
  assert.equal(await evaluate("document.querySelector('.booking-content button[type=submit]').disabled"), true);
  assert.deepEqual(await evaluate("window.availabilityQuery"), { salonId: "1", serviceIds: "1", date: "2026-11-20", staffId: "1", appointmentId: "55", suggestNext: "1" });
  await evaluate("document.querySelector('.commercial-header a.admin-nav-link').click()");
  await waitFor("document.querySelectorAll('.appointment-list .appointment-card').length === 2");
  await evaluate("window.clientAppointments[0].service_name = 'Résumé incorrect'; document.querySelector('.booking-toolbar button').click()");
  await waitFor("document.querySelector('.appointment-list .appointment-card:first-child a.admin-nav-link')?.href.includes('unknownServices=1')");
  assert.match(await evaluate("document.querySelector('.appointment-list .appointment-card:first-child [role=alert]').textContent"), /incohérent/);
  await evaluate("window.clientAppointments[0].service_name = 'Coupe test'; document.querySelector('.booking-toolbar button').click()");
  await waitFor("document.querySelector('.appointment-list .appointment-card:first-child a.admin-nav-link')?.href.includes('serviceId=1')");
  await evaluate("window.clientAppointments[0].price_dzd = null; window.clientAppointments[0].services[0].price_dzd = 0; document.querySelector('.booking-toolbar button').click()");
  await waitFor("document.querySelector('.appointment-list .appointment-card:first-child a.admin-nav-link')?.href.includes('unknownServices=1')");
  assert.match(await evaluate("document.querySelector('.appointment-list .appointment-card:first-child').textContent"), /Tarif indisponible/);
  await evaluate("window.clientAppointments[0].price_dzd = 2500; window.clientAppointments[0].services[0].price_dzd = 2500; document.querySelector('.booking-toolbar button').click()");
  await waitFor("document.querySelector('.appointment-list .appointment-card:first-child a.admin-nav-link')?.href.includes('serviceId=1')");
  await evaluate("window.staffUnavailable = 'inactive'; document.querySelector('.appointment-list .appointment-card a.admin-nav-link').click()");
  await waitFor("document.querySelector('.booking-content [role=status]')?.textContent.includes('collaborateur n’est plus disponible')");
  await waitFor("document.querySelectorAll('.booking-content select').length === 1");
  assert.equal(await evaluate("document.querySelector('.booking-content select').value"), "");
  await evaluate("document.querySelector('.commercial-header a.admin-nav-link').click()");
  await waitFor("document.querySelectorAll('.appointment-list .appointment-card').length === 2");
  await evaluate("window.noSkills = true; window.staffUnavailable = ''; document.querySelector('.appointment-list .appointment-card a.admin-nav-link').click()");
  await waitFor("document.querySelector('.booking-content')?.textContent.includes('Aucun collaborateur ne réalise')");
  assert.equal(await evaluate("document.querySelector('.booking-content select').value"), "");
  assert.equal(await evaluate("document.querySelectorAll('.booking-content option:disabled').length"), 2);
  assert.equal(await evaluate("document.querySelectorAll('.booking-time-option, .booking-content .next-slot').length"), 0);
  await evaluate("window.noSkills = false; document.querySelector('.commercial-header a.admin-nav-link').click()");
  await waitFor("document.querySelectorAll('.appointment-list .appointment-card').length === 2");
  await evaluate("window.staffUnavailable = 'absent'; document.querySelector('.appointment-list .appointment-card a.admin-nav-link').click()");
  await waitFor("document.querySelector('.booking-content [role=status]')?.textContent.includes('collaborateur n’est plus disponible')");
  assert.equal(await evaluate("document.querySelectorAll('.booking-time-option input:checked').length"), 0);
  await evaluate("document.querySelector('.commercial-header a.admin-nav-link').click()");
  await waitFor("document.querySelectorAll('.appointment-list .appointment-card').length === 2");
  await evaluate(`(() => {
    window.staffUnavailable = '';
    window.extraServices = [{ id: 2, name: 'Soin test', category: 'coiffeur', duration_minutes: 45, price_dzd: 1500 }];
    window.clientAppointments[0].service_count = 2;
    window.clientAppointments[0].service_name = 'Coupe test + Soin test';
    window.clientAppointments[0].ends_at = '2026-11-20 11:45:00';
    window.clientAppointments[0].services = [
      { id: 1, name: 'Coupe test', duration_minutes: 30, price_dzd: 1000 },
      { id: 2, name: 'Soin test', duration_minutes: 45, price_dzd: 1500 },
    ];
    document.querySelector('.booking-toolbar button').click();
  })()`);
  await waitFor("document.querySelector('.appointment-list .appointment-card a.admin-nav-link')?.href.includes('serviceIds=1%2C2')");
  const savedDetails = await evaluate("Array.from(document.querySelectorAll('.appointment-list .appointment-card:first-child .booking-service-breakdown li')).map(item => item.textContent)");
  assert.match(savedDetails[0], /Coupe test · 30 min · 1.?000 DA/);
  assert.match(savedDetails[1], /Soin test · 45 min · 1.?500 DA/);
  assert.match(await evaluate("document.querySelector('.appointment-list .appointment-card:first-child').textContent"), /75 min.*2.?500 DA/);
  await evaluate("window.clientAppointments[0].services[1].price_dzd = null; document.querySelector('.booking-toolbar button').click()");
  await waitFor("document.querySelector('.appointment-list .appointment-card [role=alert]')?.textContent.includes('détail des prestations est indisponible')");
  assert.equal(await evaluate("!!document.querySelector('.appointment-list .appointment-card:first-child .booking-service-breakdown')"), false);
  assert.match(await evaluate("document.querySelector('.appointment-list .appointment-card:first-child a.admin-nav-link').href"), /unknownServices=1/);
  await evaluate("Array.from(document.querySelectorAll('.appointment-list button')).find(button => button.textContent.includes('calendrier')).click()");
  await waitFor("window.calendarFiles.length === 2");
  const invalidDetailsCalendar = await evaluate("window.calendarFiles[1].text.replace(/\\r\\n[ \\t]/g, '')");
  assert.match(invalidDetailsCalendar, /détail des prestations est indisponible/);
  assert.doesNotMatch(invalidDetailsCalendar, /- Coupe test/);
  await evaluate("window.calendarFiles.pop()");
  await evaluate("document.querySelector('.appointment-list .appointment-card:first-child a.admin-nav-link').click()");
  await waitFor("document.querySelector('.booking-content [role=status]')?.textContent.includes('Vérifiez les prestations')");
  assert.equal(await evaluate("document.querySelectorAll('.booking-content input[name=bookingService]:checked').length"), 0);
  assert.equal(await evaluate("document.querySelector('.booking-content button[type=submit]').disabled"), true);
  await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"1\"]').click()");
  await waitFor("document.querySelectorAll('.booking-time-option').length === 4");
  assert.equal(await evaluate("document.querySelector('.booking-content button[type=submit]').disabled"), true);
  await evaluate("document.querySelector('.commercial-header a.admin-nav-link').click()");
  await waitFor("document.querySelectorAll('.appointment-list .appointment-card').length === 2");
  await evaluate("window.clientAppointments[0].services[1].price_dzd = 1500; document.querySelector('.booking-toolbar button').click()");
  await waitFor("document.querySelectorAll('.appointment-list .appointment-card:first-child .booking-service-breakdown li').length === 2");
  await evaluate("Array.from(document.querySelectorAll('.appointment-list button')).find(button => button.textContent.includes('calendrier')).click()");
  await waitFor("window.calendarFiles.length === 2");
  const savedDetailsCalendar = await evaluate("window.calendarFiles[1].text.replace(/\\r\\n[ \\t]/g, '')");
  assert.match(savedDetailsCalendar, /- Coupe test : 30 min\\, 1.?000 DA\\n- Soin test : 45 min\\, 1.?500 DA/);
  await evaluate("window.calendarFiles.pop()");
  await evaluate("window.clientAppointments[0].service_name = 'Résumé incohérent'; document.querySelector('.booking-toolbar button').click()");
  await waitFor("document.querySelector('.appointment-list .appointment-card:first-child [role=alert]')?.textContent.includes('détail des prestations est indisponible')");
  assert.match(await evaluate("document.querySelector('.appointment-list .appointment-card:first-child a.admin-nav-link').href"), /unknownServices=1/);
  await evaluate("window.clientAppointments[0].service_name = 'Coupe test + Soin test'; document.querySelector('.booking-toolbar button').click()");
  await waitFor("document.querySelectorAll('.appointment-list .appointment-card:first-child .booking-service-breakdown li').length === 2");
  await evaluate(`(() => {
    window.savedMultiServices = window.clientAppointments[0].services;
    window.clientAppointments[0].services = [window.savedMultiServices[0]];
    window.clientAppointments[0].service_count = 1;
    document.querySelector('.booking-toolbar button').click();
  })()`);
  await waitFor("document.querySelector('.appointment-list .appointment-card:first-child a.admin-nav-link')?.href.includes('unknownServices=1')");
  assert.match(await evaluate("document.querySelector('.appointment-list .appointment-card:first-child [role=alert]').textContent"), /incohérent/);
  await evaluate("document.querySelector('.appointment-list .appointment-card:first-child a.admin-nav-link').click()");
  await waitFor("document.querySelector('.booking-content [role=status]')?.textContent.includes('Vérifiez les prestations')");
  assert.equal(await evaluate("document.querySelectorAll('.booking-content input[name=bookingService]:checked').length"), 0);
  await evaluate("document.querySelector('.commercial-header a.admin-nav-link').click()");
  await waitFor("document.querySelectorAll('.appointment-list .appointment-card').length === 2");
  await evaluate("window.clientAppointments[0].services = window.savedMultiServices; window.clientAppointments[0].service_count = 2; window.clientAppointments[0].service_id = 2; document.querySelector('.booking-toolbar button').click()");
  await waitFor("document.querySelector('.appointment-list .appointment-card:first-child a.admin-nav-link')?.href.includes('unknownServices=1')");
  await evaluate("window.clientAppointments[0].service_id = 1; document.querySelector('.booking-toolbar button').click()");
  await waitFor("document.querySelector('.appointment-list .appointment-card:first-child a.admin-nav-link')?.href.includes('serviceIds=1%2C2')");
  await evaluate("document.querySelector('.appointment-list .appointment-card a.admin-nav-link').click()");
  await waitFor("document.querySelectorAll('.booking-time-option').length === 4");
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.booking-content input[name=bookingService]:checked')).map(input => input.value)"), ["1", "2"]);
  assert.equal(await evaluate("document.querySelector('.booking-content input[type=date]').value"), "2026-11-20");
  assert.match(await evaluate("document.querySelector('.booking-content form').textContent"), /Coupe test \+ Soin test · 75 minutes.*2.?500 DA/);
  assert.equal(await evaluate("window.availabilityQuery.serviceIds"), "1,2");
  await evaluate("document.querySelector('.booking-time-option input[value=\"10:30\"]').click()");
  await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"2\"]').click()");
  await waitFor("window.availabilityQuery.serviceIds === '1' && document.querySelectorAll('.booking-time-option').length === 4");
  assert.equal(await evaluate("document.querySelectorAll('.booking-time-option input:checked').length"), 0);
  await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"1\"]').click()");
  await waitFor("document.querySelectorAll('.booking-time-option').length === 0");
  assert.equal(await evaluate("document.querySelector('.booking-content button[type=submit]').disabled"), true);
  await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"1\"]').click()");
  await waitFor("window.availabilityQuery.serviceIds === '1' && document.querySelectorAll('.booking-time-option').length === 4");
  await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"2\"]').click()");
  await waitFor("window.availabilityQuery.serviceIds === '1,2' && document.querySelectorAll('.booking-time-option').length === 4");
  await evaluate("document.querySelector('.booking-time-option input[value=\"10:30\"]').click()");
  await evaluate("window.bookingConfirmationTest = false; document.querySelector('.booking-content button[type=submit]').click()");
  await waitFor("document.querySelector('.booking-content [role=alert]')?.textContent.includes('n’est plus disponible')");
  assert.equal(await evaluate("window.clientAppointments[0].service_count"), 2);
  await waitFor("document.querySelectorAll('.booking-time-option').length === 4");
  await evaluate("document.querySelector('.booking-time-option input[value=\"10:30\"]').click()");
  await evaluate("window.bookingConfirmationTest = true; document.querySelector('.booking-content button[type=submit]').click()");
  await waitFor("!!document.querySelector('.booking-confirmation')");
  assert.deepEqual(await evaluate("window.bookingPayload.serviceIds"), [1, 2]);
  assert.equal(await evaluate("window.bookingPayload.expectedDuration"), 75);
  assert.equal(await evaluate("window.bookingPayload.expectedPrice"), 2500);
  assert.match(await evaluate("document.querySelector('.booking-confirmation .booking-service-breakdown').textContent"), /Coupe test · 30 min.*Soin test · 45 min/);
  await evaluate("document.querySelector('.booking-confirmation .booking-actions button').click()");
  await waitFor("window.calendarFiles.length === 2");
  const multiCalendar = await evaluate("window.calendarFiles[1].text.replace(/\\r\\n[ \\t]/g, '')");
  assert.match(multiCalendar, /SUMMARY:Coupe test \+ Soin test - Salon test/);
  assert.match(multiCalendar, /DTSTART:20261120T093000Z/);
  assert.match(multiCalendar, /DTEND:20261120T104500Z/);
  assert.match(multiCalendar, /- Coupe test : 30 min\\, 1.?000 DA\\n- Soin test : 45 min\\, 1.?500 DA/);
  await evaluate("window.calendarFiles.pop()");
  await evaluate("document.querySelector('.commercial-header a.admin-nav-link').click()");
  await waitFor("document.querySelectorAll('.appointment-list .appointment-card').length === 2");
  await evaluate("window.extraServices = []; document.querySelector('.appointment-list .appointment-card a.admin-nav-link').click()");
  await waitFor("document.querySelector('.booking-content [role=status]')?.textContent.includes('Certaines prestations initiales')");
  assert.equal(await evaluate("document.querySelectorAll('.booking-content input[name=bookingService]:checked').length"), 0);
  assert.equal(await evaluate("document.querySelector('.booking-content button[type=submit]').disabled"), true);
  await evaluate("document.querySelector('.commercial-header a.admin-nav-link').click()");
  await waitFor("document.querySelectorAll('.appointment-list .appointment-card').length === 2");
  await evaluate("window.clientAppointments[0].service_count = 0; document.querySelector('.booking-toolbar button').click()");
  await waitFor("document.querySelector('.appointment-list .appointment-card a.admin-nav-link')?.href.includes('unknownServices=1')");
  assert.match(await evaluate("document.querySelector('.appointment-list .appointment-card:first-child [role=alert]').textContent"), /détail des prestations est indisponible/);
  await evaluate("document.querySelector('.appointment-list .appointment-card a.admin-nav-link').click()");
  await waitFor("document.querySelector('.booking-content [role=status]')?.textContent.includes('Vérifiez les prestations')");
  assert.equal(await evaluate("document.querySelectorAll('.booking-content input[name=bookingService]:checked').length"), 0);
  await evaluate("document.querySelector('.commercial-header a.admin-nav-link').click()");
  await waitFor("document.querySelectorAll('.appointment-list .appointment-card').length === 2");
  await evaluate("window.clientAppointments[0].service_count = 1; window.clientAppointments[0].service_name = 'Coupe test'; window.clientAppointments[0].services = [{ id: 1, name: 'Coupe test', duration_minutes: 45, price_dzd: 2500 }]; window.clientAppointments[0].ends_at = '2026-11-20 11:15:00'; window.hideService = true; document.querySelector('.booking-toolbar button').click()");
  await waitFor("document.querySelector('.appointment-list .appointment-card a.admin-nav-link')?.href.includes('serviceId=1')");
  await evaluate("document.querySelector('.appointment-list .appointment-card a.admin-nav-link').click()");
  await waitFor("document.querySelector('.booking-content [role=status]')?.textContent.includes('Certaines prestations initiales')");
  assert.equal(await evaluate("document.querySelectorAll('.booking-content input[name=bookingService]:checked').length"), 0);
  await evaluate("window.hideService = false; document.querySelector('.commercial-header a.admin-nav-link').click()");
  await waitFor("document.querySelectorAll('.appointment-list .appointment-card').length === 2");
  console.log("Client rescheduling defaults and unavailable selections passed.");
  assert.equal(await evaluate("document.querySelectorAll('.appointment-detail-actions button').length"), 2, "only the future confirmed appointment offers calendar and cancellation");
  await evaluate("document.querySelector('.appointment-next .appointment-open').click()");
  await evaluate("Array.from(document.querySelectorAll('.appointment-list button')).find(button => button.textContent.includes('calendrier')).click()");
  await waitFor("window.calendarFiles.length === 2");
  const accountCalendar = await evaluate("window.calendarFiles[1].text.replace(/\\r\\n[ \\t]/g, '')");
  assert.match(accountCalendar, /UID:appointment-55-salon-1@bookili\.com/);
  assert.match(accountCalendar, /DTSTART:20261120T093000Z/);
  assert.match(accountCalendar, /DTEND:20261120T101500Z/);
  assert.match(accountCalendar, /SUMMARY:Coupe test - Salon test/);
  assert.match(accountCalendar, /LOCATION:10 rue de test\\, Sétif/);
  assert.match(accountCalendar, /Collaborateur : Sonia/);
  assert.match(accountCalendar, /Tarif : 2.?500 DA/);
  await evaluate(`(() => {
    window.clientAppointments[0].starts_at = '2026-11-21 14:00:00';
    window.clientAppointments[0].ends_at = '2026-11-21 15:00:00';
    Array.from(document.querySelectorAll('.booking-toolbar button')).find(button => button.textContent === 'Actualiser').click();
  })()`);
  await waitFor("document.querySelector('.appointment-list .appointment-card')?.textContent.includes('21 novembre')");
  await evaluate("Array.from(document.querySelectorAll('.appointment-list button')).find(button => button.textContent.includes('calendrier')).click()");
  await waitFor("window.calendarFiles.length === 3");
  assert.match(await evaluate("window.calendarFiles[2].text"), /DTSTART:20261121T130000Z/);
  assert.match(await evaluate("window.calendarFiles[2].text"), /DTEND:20261121T140000Z/);
  await evaluate(`(() => {
    window.clientAppointments[0].starts_at = '2026-11-22 14:00:00';
    window.clientAppointments[0].ends_at = '2026-11-22 13:00:00';
    document.querySelector('.booking-toolbar button').click();
  })()`);
  await waitFor("document.querySelector('.appointment-list .appointment-card')?.textContent.includes('22 novembre')");
  await evaluate("document.querySelector('.appointment-detail-actions button').click()");
  await waitFor("Array.from(document.querySelectorAll('.appointment-list [role=alert]')).some(item => item.textContent.includes('Impossible de préparer'))");
  assert.equal(await evaluate("window.calendarFiles.length"), 3, "invalid appointment data must not create a calendar file");
  await evaluate(`(() => {
    document.querySelector('.appointment-return').click();
    document.querySelectorAll('.appointment-filters button')[1].click();
  })()`);
  await waitFor("document.querySelectorAll('.appointment-list .appointment-card').length === 1");
  assert.match(await evaluate("document.querySelector('.appointment-preview').textContent"), /Passé/);
  const repeat = new URL(await evaluate("document.querySelector('.appointment-preview .appointment-repeat').href"));
  assert.equal(repeat.pathname, "/masalledereception/salons/1");
  assert.deepEqual(Object.fromEntries(repeat.searchParams), { serviceIds: "1,2" });
  await evaluate("document.querySelector('.appointment-open').click()");
  await waitFor("!!document.querySelector('.appointment-detail:not([hidden])')");
  assert.equal(await evaluate("document.querySelectorAll('.appointment-detail-actions button').length"), 0, "past appointments do not offer calendar downloads");
  assert.equal(await evaluate("document.querySelectorAll('.appointment-list .booking-service-breakdown li').length"), 2);
  console.log("Client appointment calendar downloads passed.");

  await evaluate(`(() => {
    document.querySelector('.appointment-return').click();
    document.querySelectorAll('.appointment-filters button')[0].click();
    window.cancelTestMode = 'fail';
    window.confirmAnswer = false;
    window.confirm = message => { window.confirmMessage = message; return window.confirmAnswer; };
  })()`);
  await waitFor("document.querySelectorAll('.appointment-list .appointment-card').length === 2");
  await evaluate("document.querySelector('.appointment-next .appointment-open').click()");
  const mutationsBeforeCancellation = await evaluate("window.appointmentMutations");
  await evaluate("document.querySelector('.appointment-list .review-reject').click()");
  const cancelConfirmation = await evaluate("window.confirmMessage");
  assert.match(cancelConfirmation, /Coupe test · Salon test/);
  assert.match(cancelConfirmation, /22 novembre 2026.*(?:14:00|2:00 PM)/);
  assert.match(cancelConfirmation, /calendrier.*supprimer manuellement/);
  assert.equal(await evaluate("window.appointmentMutations"), mutationsBeforeCancellation);
  await evaluate("window.confirmAnswer = true; document.querySelector('.appointment-list .review-reject').click()");
  await waitFor("document.querySelector('.client-card [role=alert]')?.textContent.includes('ne peut plus être modifié')");
  assert.equal(await evaluate("window.clientAppointments[0].status"), "confirmed");
  assert.equal(await evaluate("document.querySelector('.client-card [role=status]')"), null);
  await evaluate("window.conflictMode = true; document.querySelector('.appointment-list .review-reject').click()");
  await waitFor("document.querySelector('.client-card [role=alert]')?.textContent.includes('a changé')");
  assert.equal(await evaluate("document.querySelector('.appointment-list .review-reject').disabled"), true);
  assert.equal(await evaluate("!!document.querySelector('.appointment-list a[href*=\"appointmentId=\"]')"), false);
  await evaluate("window.conflictMode = false; document.querySelector('.booking-toolbar button').click()");
  await waitFor("!!document.querySelector('.appointment-list a[href*=\"appointmentId=\"]')");
  await evaluate("window.cancelTestMode = 'success'; document.querySelector('.appointment-list .review-reject').click()");
  await waitFor("document.querySelector('.client-card [role=status]')?.textContent.includes('Rendez-vous annulé')");
  assert.deepEqual(await evaluate("window.cancelPayload"), { action: "cancel", appointmentId: 55, expectedVersion: 1 });
  assert.match(await evaluate("document.querySelector('.client-card [role=status]').textContent"), /e-mail d’annulation.*attente d’envoi.*calendrier.*supprimez-le manuellement/);
  await waitFor("document.querySelectorAll('.appointment-list .review-reject').length === 0");
  console.log("Client cancellation confirmation and error handling passed.");

  await send("Page.navigate", {
    url: `${origin}/masalledereception/salons/1?appointmentId=55&serviceId=1&date=2026-11-19&time=10%3A30`,
  });
  await waitFor("document.querySelector('.booking-content [role=alert]')?.textContent.includes('vos rendez-vous')");
  assert.equal(await evaluate("document.querySelector('.booking-content button[type=submit]').disabled"), true);
  await send("Page.navigate", {
    url: `${origin}/masalledereception/salons/1?appointmentId=55&version=1&serviceId=1&date=2026-11-19&time=10%3A30`,
  });
  await waitFor("document.querySelector('.booking-time-option input[value=\"10:30\"]')?.checked");
  await evaluate("window.conflictMode = true; document.querySelector('.booking-content button[type=submit]').click()");
  await waitFor("document.querySelector('.booking-content [role=alert]')?.textContent.includes('a changé')");
  assert.equal(await evaluate("window.lastAppointmentPayload.expectedVersion"), 1);
  assert.equal(await evaluate("document.querySelector('.booking-content button[type=submit]').disabled"), true);
  assert.equal(await evaluate("!!document.querySelector('.booking-confirmation')"), false);
  assert.equal(await evaluate("!!document.querySelector('.booking-content a[href$=\"/espace-client\"]')"), true);

  await send("Page.navigate", {
    url: `${origin}/masalledereception/salons/1?appointmentId=55&version=1&serviceId=1&date=2026-11-19&time=10%3A30`,
  });
  await waitFor("document.querySelector('.booking-time-option input[value=\"10:30\"]')?.checked");
  assert.match(await evaluate("document.querySelector('.booking-content .client-card').textContent"), /tarifs et durées affichés.*réservation actuelle reste inchangée/);
  await evaluate("document.querySelector('.booking-content button[type=submit]').click()");
  await waitFor("document.querySelector('.booking-content [role=alert]')?.textContent.includes('n’est plus disponible')");
  assert.equal(await evaluate("!!document.querySelector('.booking-confirmation')"), false);
  await waitFor("!!document.querySelector('.booking-time-option input[value=\"10:30\"]')");
  await evaluate("document.querySelector('.booking-time-option input[value=\"10:30\"]').click()");
  await evaluate("window.bookingConfirmationTest = true; document.querySelector('.booking-content button[type=submit]').click()");
  await waitFor("!!document.querySelector('.booking-confirmation')");
  const modification = await evaluate("document.querySelector('.booking-confirmation').textContent");
  assert.match(modification, /Votre rendez-vous a bien été modifié/);
  assert.match(modification, /e-mail de modification/);
  assert.match(modification, /calendrier.*mettez-le à jour manuellement.*pas synchronisé automatiquement/);
  assert.equal(await evaluate("window.bookingPayload.action"), "reschedule");
  assert.equal(await evaluate("window.bookingPayload.appointmentId"), "55");
  assert.equal(await evaluate("window.bookingPayload.expectedVersion"), 1);
  console.log("Client rescheduling guidance and confirmation passed.");

  await send("Page.navigate", {
    url: `${origin}/masalledereception/salons/1?appointmentId=55&version=7&serviceIds=1%2C2&date=2026-11-20&staffId=1&bookingTest=guest&multiTest=1`,
  });
  await waitFor("document.querySelectorAll('.booking-content input[name=bookingService]').length === 7");
  await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"2\"]').click()");
  for (const id of [3, 4, 5, 6, 7]) {
    await evaluate(`document.querySelector('.booking-content input[name=bookingService][value="${id}"]').click()`);
  }
  assert.equal(await evaluate("document.querySelectorAll('.booking-content input[name=bookingService]:checked').length"), 6);
  assert.equal(await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"2\"]').disabled"), true);
  const multiReturnUrl = await evaluate("document.querySelector('.booking-content a.inline-link').href");
  const multiReturn = new URL(new URL(multiReturnUrl).searchParams.get("retour"), origin);
  assert.equal(multiReturn.searchParams.get("serviceIds"), "1,3,4,5,6,7");
  assert.equal(multiReturn.searchParams.get("version"), "7");
  await evaluate("document.querySelector('.booking-content a.inline-link').click()");
  await waitFor("!!document.querySelector('.auth-form input[name=email]')");
  await evaluate(`(() => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const [name, value] of [['email', 'client@example.test'], ['password', 'test-password']]) {
      const input = document.querySelector('.auth-form input[name=' + name + ']');
      setValue.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  })()`);
  await waitFor("!document.querySelector('.auth-form button[type=submit]').disabled");
  await evaluate("document.querySelector('.auth-form button[type=submit]').click()");
  await waitFor("document.querySelectorAll('.booking-content input[name=bookingService]:checked').length === 6");
  assert.equal(await evaluate("new URL(location.href).searchParams.get('version')"), "7");
  assert.equal(await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"2\"]').disabled"), true);
  await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"3\"]').click()");
  assert.equal(await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"2\"]').disabled"), false);
  console.log("Multi-service selection limit and login restoration passed.");

  await send("Page.navigate", {
    url: `${origin}/masalledereception/salons/1?serviceId=1&bookingTest=guest&multiTest=booking`,
  });
  await waitFor("!!document.querySelector('.booking-content select')?.querySelector('option[value=\"1\"]')");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= window.innerWidth"), true);
  assert.equal(await evaluate("document.querySelector('.booking-service-picker .checkbox-label').getBoundingClientRect().height >= 44"), true);
  await evaluate(`(() => {
    const select = document.querySelector('.booking-content select');
    select.value = '1';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor("document.querySelectorAll('.booking-time-option').length === 4");
  await evaluate("document.querySelector('.booking-time-option input[value=\"10:30\"]').click()");
  await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"2\"]').click()");
  await waitFor("window.availabilityQuery.serviceIds === '1,2' && document.querySelectorAll('.booking-time-option').length === 4");
  assert.equal(await evaluate("document.querySelectorAll('.booking-time-option input:checked').length"), 0);
  assert.match(await evaluate("document.querySelector('.booking-content form').textContent"), /Coupe test \+ Prestation 2 · 45 minutes.*1.?500 DA/);
  for (const id of [3, 4, 5, 6]) {
    await evaluate(`document.querySelector('.booking-content input[name=bookingService][value="${id}"]').click()`);
  }
  assert.equal(await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"7\"]').disabled"), true);
  for (const id of [3, 4, 5, 6]) {
    await evaluate(`document.querySelector('.booking-content input[name=bookingService][value="${id}"]').click()`);
  }
  await waitFor("window.availabilityQuery.serviceIds === '1,2' && document.querySelectorAll('.booking-time-option').length === 4");
  await evaluate("document.querySelector('.booking-time-option input[value=\"10:30\"]').click()");
  const multiBookingReturn = new URL(new URL(await evaluate("document.querySelector('.booking-content a.inline-link').href")).searchParams.get("retour"), origin);
  assert.equal(multiBookingReturn.searchParams.get("serviceIds"), "1,2");
  assert.equal(multiBookingReturn.searchParams.get("time"), "10:30");
  assert.equal(multiBookingReturn.searchParams.get("staffId"), "1");
  await evaluate("document.querySelector('.booking-content a.inline-link').click()");
  await waitFor("!!document.querySelector('.auth-form input[name=email]')");
  await evaluate(`(() => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const [name, value] of [['email', 'client@example.test'], ['password', 'test-password']]) {
      const input = document.querySelector('.auth-form input[name=' + name + ']');
      setValue.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  })()`);
  await waitFor("!document.querySelector('.auth-form button[type=submit]').disabled");
  await evaluate("document.querySelector('.auth-form button[type=submit]').click()");
  await waitFor("document.querySelector('.booking-time-option input[value=\"10:30\"]')?.checked");
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.booking-content input[name=bookingService]:checked')).map(input => input.value)"), ["1", "2"]);
  await evaluate("document.querySelector('.booking-content button[type=submit]').click()");
  await waitFor("document.querySelector('.booking-content [role=alert]')?.textContent.includes('n’est plus disponible')");
  await waitFor("document.querySelectorAll('.booking-time-option').length === 4");
  assert.equal(await evaluate("document.querySelectorAll('.booking-time-option input:checked').length"), 0);
  await evaluate("document.querySelector('.booking-time-option input[value=\"10:30\"]').click()");
  await evaluate(`(() => {
    window.confirmedServicesOverride = [
      { id: 1, name: 'Coupe enregistrée', duration_minutes: 35, price_dzd: 800 },
      { id: 2, name: 'Soin enregistré', duration_minutes: 10, price_dzd: 700 },
    ];
    window.bookingConfirmationTest = true;
    document.querySelector('.booking-content button[type=submit]').click();
  })()`);
  await waitFor("!!document.querySelector('.booking-confirmation')");
  assert.deepEqual(await evaluate("window.bookingPayload"), {
    action: "book", salonId: "1", serviceIds: [1, 2], date: "2026-11-19", time: "10:30",
    expectedPrice: 1500, expectedDuration: 45, staffId: 1,
  });
  const confirmedDetails = await evaluate("Array.from(document.querySelectorAll('.booking-confirmation .booking-service-breakdown li')).map(item => item.textContent)");
  assert.match(confirmedDetails[0], /Coupe enregistrée · 35 min · 800 DA/);
  assert.match(confirmedDetails[1], /Soin enregistré · 10 min · 700 DA/);
  assert.match(await evaluate("document.querySelector('.booking-confirmation').textContent"), /45 min.*1.?500 DA/);
  await evaluate("document.querySelector('.booking-confirmation .booking-actions button').click()");
  await waitFor("window.calendarFiles.length === 1");
  const bookingMultiCalendar = await evaluate("window.calendarFiles[0].text.replace(/\\r\\n[ \\t]/g, '')");
  assert.match(bookingMultiCalendar, /SUMMARY:Coupe enregistrée \+ Soin enregistré - Salon test/);
  assert.match(bookingMultiCalendar, /DTSTART:20261119T093000Z/);
  assert.match(bookingMultiCalendar, /DTEND:20261119T101500Z/);
  assert.match(bookingMultiCalendar, /- Coupe enregistrée : 35 min\\, 800 DA\\n- Soin enregistré : 10 min\\, 700 DA/);
  console.log("Multi-service client booking and calendar passed.");

  await send("Page.navigate", {
    url: `${origin}/masalledereception/salons/1?serviceId=1&time=10%3A30`,
  });
  await waitFor("document.querySelector('.booking-time-option input[value=\"10:30\"]')?.checked");
  await evaluate("window.bookingConfirmationTest = true; window.missingConfirmationDetails = true; document.querySelector('.booking-content button[type=submit]').click()");
  await waitFor("document.querySelector('.booking-confirmation [role=alert]')?.textContent.includes('rendez-vous est confirmé')");
  assert.equal(await evaluate("!!document.querySelector('.booking-confirmation .booking-actions button')"), false);
  assert.equal(await evaluate("!!document.querySelector('.booking-confirmation .booking-service-breakdown')"), false);
  console.log("Missing confirmation details are reported without a misleading calendar.");

  await send("Page.navigate", {
    url: `${origin}/masalledereception/salons/1?appointmentId=55&version=1&unknownServices=1&date=2026-11-20&bookingTest=guest`,
  });
  await waitFor("document.querySelector('.booking-content [role=status]')?.textContent.includes('Vérifiez les prestations')");
  assert.equal(await evaluate("document.querySelectorAll('.booking-content input[name=bookingService]:checked').length"), 0);
  await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"1\"]').click()");
  await waitFor("!!document.querySelector('.booking-content select')");
  await evaluate("(() => { const select = document.querySelector('.booking-content select'); select.value = '1'; select.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await waitFor("!!document.querySelector('.booking-time-option input[value=\"10:30\"]')");
  await evaluate("document.querySelector('.booking-time-option input[value=\"10:30\"]').click()");
  const manualReturn = new URL(await evaluate("document.querySelector('.booking-content a.inline-link').href")).searchParams.get("retour");
  assert.equal(new URL(manualReturn, origin).searchParams.get("serviceIds"), "1");
  await evaluate("document.querySelector('.booking-content a.inline-link').click()");
  await waitFor("!!document.querySelector('.auth-form input[name=email]')");
  await evaluate(`(() => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const [name, value] of [['email', 'client@example.test'], ['password', 'test-password']]) {
      const input = document.querySelector('.auth-form input[name=' + name + ']');
      setValue.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  })()`);
  await waitFor("!document.querySelector('.auth-form button[type=submit]').disabled");
  await evaluate("document.querySelector('.auth-form button[type=submit]').click()");
  await waitFor("document.querySelector('.booking-time-option input[value=\"10:30\"]')?.checked");
  assert.equal(await evaluate("document.querySelector('.booking-content input[name=bookingService][value=\"1\"]').checked"), true);
  assert.equal(await evaluate("document.querySelector('.booking-content input[type=date]').value"), "2026-11-20");
  console.log("Explicit service choices remain available after client login.");

  await send("Page.navigate", {
    url: `${origin}/masalledereception/salons/1?serviceIds=1%2C2&bookingTest=guest&multiTest=booking`,
  });
  await waitFor("document.querySelectorAll('.booking-content input[name=bookingService]:checked').length === 2");
  await evaluate("window.hideService = true; document.querySelector('.booking-content a.inline-link').click()");
  await waitFor("!!document.querySelector('.auth-form input[name=email]')");
  await evaluate(`(() => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const [name, value] of [['email', 'client@example.test'], ['password', 'test-password']]) {
      const input = document.querySelector('.auth-form input[name=' + name + ']');
      setValue.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  })()`);
  await waitFor("!document.querySelector('.auth-form button[type=submit]').disabled");
  await evaluate("document.querySelector('.auth-form button[type=submit]').click()");
  await waitFor("document.querySelector('.booking-content [role=status]')?.textContent.includes('Certaines prestations choisies')");
  assert.equal(await evaluate("document.querySelectorAll('.booking-content input[name=bookingService]:checked').length"), 0);
  assert.equal(await evaluate("document.querySelector('.booking-content button[type=submit]').disabled"), true);
  console.log("Unavailable booking selections require an explicit choice.");

  await send("Page.navigate", {
    url: `${origin}/masalledereception/compte?retour=${encodeURIComponent("/salons/1?appointmentId=55&serviceIds=1%2C1")}`,
  });
  await waitFor("!!document.querySelector('.auth-form input[name=email]')");
  await evaluate(`(() => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const [name, value] of [['email', 'client@example.test'], ['password', 'test-password']]) {
      const input = document.querySelector('.auth-form input[name=' + name + ']');
      setValue.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  })()`);
  await waitFor("!document.querySelector('.auth-form button[type=submit]').disabled");
  await evaluate("document.querySelector('.auth-form button[type=submit]').click()");
  await waitFor("window.location.pathname === '/masalledereception/espace-client'");

  await send("Page.navigate", {
    url: `${origin}/masalledereception/compte?retour=${encodeURIComponent("/salons/1?serviceId=1&date=2026-11-19&time=17%3A00")}`,
  });
  await waitFor("!!document.querySelector('.auth-form input[name=email]')");
  await evaluate(`(() => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const [name, value] of [['email', 'client@example.test'], ['password', 'test-password']]) {
      const input = document.querySelector('.auth-form input[name=' + name + ']');
      setValue.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  })()`);
  await waitFor("!document.querySelector('.auth-form button[type=submit]').disabled");
  await evaluate("document.querySelector('.auth-form button[type=submit]').click()");
  await waitFor("document.querySelector('.booking-content .field-hint[role=status]')?.textContent.includes('n’est plus disponible')");
  assert.equal(await evaluate("document.querySelectorAll('.booking-time-option input:checked').length"), 0);
  assert.equal(await evaluate("document.querySelector('.booking-content button[type=submit]').disabled"), true);
  await evaluate("document.querySelector('.booking-time-option input').click()");
  assert.equal(await evaluate("!!document.querySelector('.booking-review')"), false);
  assert.equal(await evaluate("document.querySelector('.booking-content button[type=submit]').disabled"), false);

  await send("Page.navigate", {
    url: `${origin}/masalledereception/compte?retour=${encodeURIComponent("https://example.test/")}`,
  });
  await waitFor("!!document.querySelector('.auth-form input[name=email]')");
  await evaluate(`(() => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const email = document.querySelector('.auth-form input[name=email]');
    const password = document.querySelector('.auth-form input[name=password]');
    setValue.call(email, 'client@example.test');
    email.dispatchEvent(new Event('input', { bubbles: true }));
    setValue.call(password, 'test-password');
    password.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor("!document.querySelector('.auth-form button[type=submit]').disabled");
  await evaluate("document.querySelector('.auth-form button[type=submit]').click()");
  await waitFor("window.location.pathname === '/masalledereception/espace-client'");
  assert.equal(await evaluate("window.location.origin"), origin);

  await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 720, deviceScaleFactor: 1, mobile: true });
  await send("Page.navigate", { url: `${origin}/masalledereception/espace-client?avis=57&avis=58` });
  await waitFor("location.pathname.endsWith('/compte') && !!document.querySelector('.auth-form input[name=email]')");
  assert.equal(await evaluate("location.search"), "");
  await send("Page.navigate", { url: `${origin}/masalledereception/espace-client?avis=57` });
  await waitFor("location.pathname.endsWith('/compte') && !!document.querySelector('.auth-form input[name=email]') && !document.querySelector('.auth-form button[type=submit]').disabled");
  assert.equal(await evaluate("new URLSearchParams(location.search).get('retour')"), "/espace-client?avis=57");
  await setInput(".auth-form input[name=email]", "client@example.test");
  await setInput(".auth-form input[name=password]", "test-password");
  await evaluate("document.querySelector('.auth-form button[type=submit]').click()");
  await waitFor("document.querySelectorAll('.review-dialog:modal .review-stars').length === 4");
  assert.equal(await evaluate("document.querySelector('.appointment-filters [aria-pressed=true]').textContent"), "Historique");
  assert.equal(await evaluate("document.querySelector('.review-dialog').scrollWidth <= document.querySelector('.review-dialog').clientWidth"), true);
  await submitReview();
  assert.equal(await evaluate("window.reviewPosts.length"), 0);
  await evaluate("document.querySelector('.review-stars input').focus()");
  await key("ArrowDown");
  assert.equal(await evaluate("document.querySelector('.review-stars input:checked').value"), "2");
  for (const [name, value] of [["cleanliness", 4], ["atmosphere", 5], ["quality", 3]]) {
    await evaluate(`document.querySelector('.review-stars input[name=${name}][value="${value}"]').click()`);
  }
  await setInput(".review-dialog textarea", "Merci · شكراً");
  await evaluate("window.confirm = () => false; window.holdReview = true");
  await key("Escape");
  assert.equal(await evaluate("document.querySelector('.review-dialog:modal textarea').value"), "Merci · شكراً");
  await submitReview();
  await waitFor("!!window.releaseReview && document.querySelector('.review-dialog header button').disabled");
  await key("Escape");
  assert.equal(await evaluate("!!document.querySelector('.review-dialog:modal')"), true);
  await evaluate("window.releaseReview()");
  await waitFor("!document.querySelector('.review-dialog') && document.querySelector('.appointment-review')?.textContent === 'Modifier mon avis'");
  assert.deepEqual(await evaluate("window.reviewPosts"), [{ action: "submit", appointmentId: "57", expectedVersion: 0,
    ratings: { welcome: 2, cleanliness: 4, atmosphere: 5, quality: 3 }, comment: "Merci · شكراً" }]);
  assert.equal(await evaluate("location.search"), "");
  await evaluate("document.querySelector('.appointment-open').click()");
  await waitFor("!!document.querySelector('.appointment-detail:not([hidden])')");
  await evaluate("document.querySelector('.appointment-review').focus(); document.activeElement.click()");
  await waitFor("document.querySelector('.review-dialog textarea')?.value === 'Merci · شكراً'");
  assert.equal(await evaluate("document.querySelectorAll('.review-stars input:checked').length"), 4);
  await key("Escape");
  await waitFor("!document.querySelector('.review-dialog') && document.activeElement.matches('.appointment-review')");
  assert.equal(await evaluate("!!document.querySelector('.appointment-detail:not([hidden])')"), true);
  console.log("Public reviews, invitation login, rating keyboard input and review drafts passed.");

  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send("Page.navigate", { url: `${origin}/masalledereception/super-admin` });
  await waitFor("document.querySelector('#notification-settings-title')?.parentElement.textContent.includes('E-mail n° 11')");
  assert.match(await evaluate("document.querySelector('#notification-settings-title').parentElement.textContent"), /Erreur définitive.*Tentatives : 5\/5.*Reprise automatique.*Reprise possible à partir de/s);
  await evaluate("document.querySelector('[aria-label=\"Pages des e-mails en échec\"] button').click()");
  await waitFor("document.querySelector('#notification-settings-title').parentElement.textContent.includes('E-mail n° 13')");
  assert.match(await evaluate("document.querySelector('#notification-settings-title').parentElement.textContent"), /Message obsolète/);
  await evaluate("document.querySelector('[aria-label=\"Pages des e-mails en échec\"] button').click()");
  await waitFor("document.querySelector('#notification-settings-title').parentElement.textContent.includes('E-mail n° 11')");
  await evaluate("window.notificationFail = true; document.querySelector('#notification-settings-title').parentElement.querySelector('.service-row button').click()");
  await waitFor("document.querySelector('#notification-settings-title').parentElement.querySelector('[role=alert]')?.textContent.includes('plus en erreur')");
  assert.deepEqual(await evaluate("window.notificationPayload"), { action: "retry-one", notificationId: 11 });
  await evaluate("window.notificationFail = false; document.querySelector('#notification-settings-title').parentElement.querySelector('.service-row button').click()");
  await waitFor("document.querySelector('#notification-settings-title').parentElement.querySelector('[role=status]')?.textContent.includes('1 e-mail')");
  await waitFor("document.querySelector('#notification-settings-title').parentElement.textContent.includes('Tentatives : 0/5')");
  await evaluate("Array.from(document.querySelectorAll('#notification-settings-title ~ .review-buttons button')).find(b => b.textContent.includes('tous')).click()");
  await waitFor("window.notificationPayload?.action === 'retry-failed'");
  await waitFor("document.querySelector('#notification-settings-title').parentElement.textContent.includes('Tentatives : 0/5')");
  await evaluate("window.notificationLoadFails = true; Array.from(document.querySelectorAll('#notification-settings-title ~ button')).find(b => b.textContent.includes('Actualiser')).click()");
  await waitFor("document.querySelector('#notification-settings-title').parentElement.querySelector('[role=alert]')?.textContent.includes('indisponible')");
  await evaluate("window.notificationLoadFails = false; Array.from(document.querySelectorAll('#notification-settings-title ~ button')).find(b => b.textContent.includes('Actualiser')).click()");
  await waitFor("document.querySelector('#notification-settings-title').parentElement.textContent.includes('E-mail n° 11')");
  console.log("Super-admin notification tracking and retries passed.");
  await evaluate("Array.from(document.querySelectorAll('.admin-section-nav button')).find(b => b.textContent === 'Avis à modérer').click()");
  await waitFor("document.querySelector('.review-entry')?.textContent.includes('Salon test')");
  assert.equal(await evaluate("window.reviewQuery.view"), "escalated");
  await evaluate("document.querySelector('.review-entry .auth-submit').click()");
  await waitFor("!!document.querySelector('.review-dialog:modal')");
  assert.equal(await evaluate("!!document.querySelector('.review-dialog textarea')"), false);
  await key("Escape");
  await waitFor("!document.querySelector('.review-dialog')");
  await evaluate("document.querySelector('.review-entry .review-reject').click()");
  await waitFor("document.querySelectorAll('.review-reasons input').length === 4");
  await submitReview();
  assert.equal(await evaluate("window.reviewPosts.length"), 0);
  await evaluate("document.querySelector('.review-reasons input[value=unrelated]').click()");
  await submitReview();
  await waitFor("document.querySelector('.review-list')?.textContent.includes('Aucun commentaire')");
  assert.deepEqual(await evaluate("window.reviewPosts"), [{ action: "reject", appointmentId: 57, expectedVersion: 1, reason: "unrelated" }]);
  await evaluate("Array.from(document.querySelectorAll('.admin-section-nav button')).find(b => b.textContent === 'Contenus à valider').click()");
  await waitFor("document.querySelectorAll('.profile-review').length === 3");
  await evaluate("Array.from(document.querySelectorAll('.profile-review-queue .photo-tabs button')).find(b => b.textContent.includes('Descriptifs')).click()");
  assert.equal(await evaluate("document.querySelectorAll('.profile-review').length"), 1);
  assert.match(await evaluate("document.querySelector('.profile-description-public').textContent"), /Descriptif publié/);
  assert.match(await evaluate("document.querySelector('.profile-description-edit').textContent"), /Texte proposé/);
  await evaluate("document.querySelector('.profile-review .auth-submit').click()");
  await waitFor("document.querySelector('.profile-description-edit')?.textContent.includes('Nouvelle version pendant la lecture')");
  assert.deepEqual(await evaluate("window.reviewPayload"), { action: "approve-description", id: 1, expectedDescription: "Texte proposé." });
  assert.match(await evaluate("document.querySelector('.profile-review-queue [role=alert]').textContent"), /a changé/);
  await evaluate("Array.from(document.querySelectorAll('.profile-review-queue .photo-tabs button')).find(b => b.textContent.includes('Photos')).click()");
  await waitFor("!!document.querySelector('.profile-review-photo button')");
  await evaluate("document.querySelector('.profile-review-photo button').focus(); document.querySelector('.profile-review-photo button').click()");
  await waitFor("!!document.querySelector('.profile-review-dialog:modal')");
  await evaluate("document.querySelector('.profile-review-dialog button').click()");
  await waitFor("!document.querySelector('.profile-review-dialog') && document.activeElement.matches('.profile-review-photo button')");
  await evaluate("document.querySelector('.profile-review-photo button').click()");
  await waitFor("!!document.querySelector('.profile-review-dialog:modal')");
  await evaluate("document.querySelector('.profile-review-dialog .auth-submit').click()");
  await waitFor("!document.querySelector('.profile-review-dialog') && document.querySelector('.profile-review-queue')?.textContent.includes('Aucun contenu de ce type')");
  assert.deepEqual(await evaluate("window.reviewPayload"), { action: "approve-photo", id: 3 });
  await evaluate("Array.from(document.querySelectorAll('.admin-section-nav button')).find(b => b.textContent === 'Campagnes').click()");
  await waitFor("document.querySelector('.service-list')?.textContent.includes('Actualités')");
  assert.match(await evaluate("document.querySelector('.service-list').textContent"), /Terminée.*2\/4 envois acceptés.*1 en échec définitif.*En cours.*1 en reprise.*Reprise possible/s);
  await evaluate("document.querySelector('[aria-label=\"Pages des campagnes\"] button').click()");
  await waitFor("document.querySelector('.service-list')?.textContent.includes('Ancienne campagne')");
  await evaluate("document.querySelector('[aria-label=\"Pages des campagnes\"] button').click()");
  await waitFor("document.querySelector('.service-list')?.textContent.includes('Actualités')");
  await evaluate("window.confirm = () => true; window.campaignFail = true; document.querySelector('.service-list button').click()");
  await waitFor("document.querySelector('.client-card [role=alert]')?.textContent.includes('plus d’e-mails')");
  assert.deepEqual(await evaluate("window.campaignPayload"), { action: "retry-failed", campaignId: 21 });
  await evaluate("window.campaignFail = false; document.querySelector('.service-list button').click()");
  await waitFor("document.querySelector('.client-card [role=status]')?.textContent.includes('consentement')");
  await waitFor("document.querySelector('.service-list')?.textContent.includes('Actualités') && !document.querySelector('.service-list button')");
  await evaluate("window.campaignLoadFails = true; Array.from(document.querySelectorAll('.client-card button')).find(b => b.textContent === 'Actualiser les campagnes').click()");
  await waitFor("document.querySelector('.client-card [role=alert]')?.textContent.includes('indisponibles')");
  await evaluate("window.campaignLoadFails = false; Array.from(document.querySelectorAll('.client-card button')).find(b => b.textContent === 'Actualiser les campagnes').click()");
  await waitFor("document.querySelector('.service-list')?.textContent.includes('Actualités')");
  console.log("Super-admin campaign tracking and retries passed.");
  await evaluate("document.querySelector('[aria-label=\"Pages des campagnes\"] button').click()");
  await waitFor("document.querySelector('.service-list')?.textContent.includes('Ancienne campagne')");
  await evaluate(`(() => {
    const form = document.querySelector('[aria-label="Filtrer l’historique des campagnes"]');
    const query = form.querySelector('input[name=q]');
    const status = form.querySelector('select[name=status]');
    const from = form.querySelector('input[name=from]');
    const to = form.querySelector('input[name=to]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(query, ' OFF ');
    query.dispatchEvent(new Event('input', { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(status, 'sending');
    status.dispatchEvent(new Event('change', { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(from, '2026-11-19');
    from.dispatchEvent(new Event('input', { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(to, '2026-11-19');
    to.dispatchEvent(new Event('input', { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(from, '2026-11-20');
    from.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Filtrer l’historique des campagnes\"] button[type=submit]').disabled"), true);
  assert.match(await evaluate("document.querySelector('.client-card [role=alert]').textContent"), /date de fin doit être égale ou postérieure/);
  await evaluate(`(() => {
    const form = document.querySelector('[aria-label="Filtrer l’historique des campagnes"]');
    const from = form.querySelector('input[name=from]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(from, '2026-11-19');
    from.dispatchEvent(new Event('input', { bubbles: true }));
    form.querySelector('button[type=submit]').click();
  })()`);
  await waitFor("document.querySelector('.service-list')?.textContent.includes('Offres')");
  assert.deepEqual(await evaluate("window.campaignQuery"), { q: "off", status: "sending", page: 1, from: "2026-11-19", to: "2026-11-19" });
  assert.equal(await evaluate("document.querySelectorAll('.service-list .service-row').length"), 1);
  assert.match(await evaluate("document.querySelector('.client-card').textContent"), /Clients actuellement consentants : 4/);
  assert.match(await evaluate("document.querySelector('.client-card').textContent"), /L’historique est filtré/);
  await evaluate("Array.from(document.querySelectorAll('.client-card button')).find(b => b.textContent === 'Actualiser les campagnes').click()");
  await waitFor("document.querySelector('.service-list')?.textContent.includes('Offres')");
  assert.deepEqual(await evaluate("window.campaignQuery"), { q: "off", status: "sending", page: 1, from: "2026-11-19", to: "2026-11-19" });
  await evaluate(`(() => {
    const form = document.querySelector('[aria-label="Filtrer l’historique des campagnes"]');
    const query = form.querySelector('input[name=q]');
    const from = form.querySelector('input[name=from]');
    const to = form.querySelector('input[name=to]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(query, 'introuvable');
    query.dispatchEvent(new Event('input', { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(from, '');
    from.dispatchEvent(new Event('input', { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(to, '');
    to.dispatchEvent(new Event('input', { bubbles: true }));
    form.querySelector('button[type=submit]').click();
  })()`);
  await waitFor("document.querySelector('.client-card')?.textContent.includes('Aucune campagne ne correspond')");
  assert.equal(await evaluate("document.querySelectorAll('.service-list .service-row').length"), 0);
  await evaluate("Array.from(document.querySelectorAll('.client-card button')).find(b => b.textContent === 'Effacer les filtres').click()");
  await waitFor("document.querySelector('.service-list')?.textContent.includes('Actualités')");
  assert.deepEqual(await evaluate("window.campaignQuery"), { q: "", status: "all", page: 1, from: "", to: "" });
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Filtrer l’historique des campagnes\"] input').value"), "");
  await evaluate(`(() => {
    window.campaignItems[0].status = 'completed';
    window.campaignItems[0].failed = 1;
    const form = document.querySelector('[aria-label="Filtrer l’historique des campagnes"]');
    const query = form.querySelector('input[name=q]');
    const status = form.querySelector('select[name=status]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(query, 'Actualités');
    query.dispatchEvent(new Event('input', { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(status, 'completed');
    status.dispatchEvent(new Event('change', { bubbles: true }));
    form.querySelector('button[type=submit]').click();
  })()`);
  await waitFor("!!document.querySelector('.service-list button')");
  await evaluate("document.querySelector('.service-list button').click()");
  await waitFor("document.querySelector('.client-card')?.textContent.includes('Aucune campagne ne correspond')");
  assert.deepEqual(await evaluate("window.campaignQuery"), { q: "actualités", status: "completed", page: 1, from: "", to: "" });
  await evaluate("Array.from(document.querySelectorAll('.client-card button')).find(b => b.textContent === 'Effacer les filtres').click()");
  await waitFor("document.querySelector('.service-list')?.textContent.includes('Actualités')");
  await evaluate(`(() => {
    const form = document.querySelector('.client-card .auth-form');
    const subject = form.querySelector('input[name=subject]');
    const body = form.querySelector('textarea[name=body]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(subject, '  Offre spéciale  ');
    subject.dispatchEvent(new Event('input', { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(body, '  Bonjour <b>client</b>  ');
    body.dispatchEvent(new Event('input', { bubbles: true }));
    window.previewRecipients = 0;
    form.querySelector('button[type=submit]').click();
  })()`);
  await waitFor("!!document.querySelector('.campaign-preview')");
  assert.equal(await evaluate("document.querySelector('.campaign-preview button').disabled"), true);
  assert.equal(await evaluate("window.createdCampaigns || 0"), 0);
  await evaluate("window.previewRecipients = 5001; document.querySelector('.auth-form button[type=submit]').click()");
  await waitFor("document.querySelector('.campaign-preview')?.textContent.includes('5 000')");
  assert.equal(await evaluate("document.querySelector('.campaign-preview button').disabled"), true);
  await evaluate("window.previewRecipients = 5000; document.querySelector('.auth-form button[type=submit]').click()");
  await waitFor("document.querySelector('.campaign-preview')?.textContent.includes('5000')");
  assert.equal(await evaluate("document.querySelector('.campaign-preview button').disabled"), false);
  assert.match(await evaluate("document.querySelector('.campaign-preview').textContent"), /Offre spéciale.*Bonjour <b>client<\/b>.*lien-personnel/s);
  assert.equal(await evaluate("!!document.querySelector('.campaign-preview pre b')"), false);
  await evaluate(`(() => {
    const body = document.querySelector('.auth-form textarea[name=body]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(body, 'Message corrigé');
    body.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  assert.equal(await evaluate("!!document.querySelector('.campaign-preview')"), false);
  await evaluate("window.previewRecipients = 4; document.querySelector('.auth-form button[type=submit]').click()");
  await waitFor("document.querySelector('.campaign-preview')?.textContent.includes('Message corrigé')");
  await evaluate(`(() => {
    window.realStorageRemove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function(key) {
      if (key.startsWith('bookili:campaign-recovery:')) throw new Error('Storage unavailable');
      return window.realStorageRemove.call(this, key);
    };
    window.campaignAudienceChanged = true;
    document.querySelector('.campaign-preview button').click();
  })()`);
  await waitFor("document.querySelector('.client-card [role=alert]')?.textContent.includes('Impossible d’effacer')");
  assert.equal(await evaluate("JSON.parse(sessionStorage.getItem('bookili:campaign-recovery:v1:1')).resolution.outcome"), "changed");
  await evaluate("Storage.prototype.removeItem = window.realStorageRemove");
  await send("Page.reload");
  await waitFor("!!document.querySelector('.admin-section-nav')");
  await evaluate("Array.from(document.querySelectorAll('.admin-section-nav button')).find(b => b.textContent === 'Campagnes').click()");
  await waitFor("document.querySelector('.campaign-preview button')?.textContent.includes('effacement local')");
  await evaluate("document.querySelector('.campaign-preview button').click()");
  await waitFor("document.querySelector('.client-card [role=alert]')?.textContent.includes('destinataires a changé')");
  assert.equal(await evaluate("!!document.querySelector('.campaign-preview')"), false);
  assert.equal(await evaluate("window.createdCampaigns || 0"), 0);
  assert.equal(await evaluate("sessionStorage.getItem('bookili:campaign-recovery:v1:1')"), null);
  await evaluate("window.campaignAudienceChanged = false; document.querySelector('.auth-form button[type=submit]').click()");
  await waitFor("!!document.querySelector('.campaign-preview')");
  await evaluate(`(() => {
    window.realStorageSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith('bookili:campaign-recovery:')) throw new Error('Storage unavailable');
      return window.realStorageSet.call(this, key, value);
    };
    document.querySelector('.campaign-preview button').click();
  })()`);
  await waitFor("document.querySelector('.client-card [role=alert]')?.textContent.includes('campagne n’a pas été envoyée')");
  assert.equal(await evaluate("window.createdCampaigns || 0"), 0);
  assert.equal(await evaluate("document.querySelector('.auth-form input[name=subject]').disabled"), false);
  await evaluate("Storage.prototype.setItem = window.realStorageSet");
  await evaluate("window.loseCampaignResponse = true; document.querySelector('.campaign-preview button').click()");
  await waitFor("document.querySelector('.client-card [role=alert]')?.textContent.includes('Réessayez la même demande')");
  const firstRequest = await evaluate("window.campaignPayload");
  assert.match(firstRequest.requestKey, /^[0-9a-f-]{36}$/);
  assert.deepEqual({ ...firstRequest, requestKey: undefined }, { action: "create", subject: "Offre spéciale", body: "Message corrigé", expectedRecipients: 4, requestKey: undefined });
  assert.equal(await evaluate("document.querySelector('.auth-form input[name=subject]').matches(':disabled')"), true);
  assert.equal(await evaluate("document.querySelector('.auth-form button[type=submit]').disabled"), true);
  assert.match(await evaluate("document.querySelector('.campaign-preview button').textContent"), /Réessayer/);
  const saved = await evaluate("JSON.parse(sessionStorage.getItem('bookili:campaign-recovery:v1:1'))");
  assert.deepEqual(saved.request, firstRequest);
  assert.equal(JSON.stringify(saved).includes("csrfToken"), false);
  await evaluate("Array.from(document.querySelectorAll('.admin-section-nav button')).find(b => b.textContent === 'Comptes').click()");
  await evaluate("Array.from(document.querySelectorAll('.admin-section-nav button')).find(b => b.textContent === 'Campagnes').click()");
  await waitFor("document.querySelector('.campaign-preview button')?.textContent.includes('Réessayer')");
  assert.equal(await evaluate("document.querySelector('.auth-form input[name=subject]').value"), "Offre spéciale");
  await evaluate("sessionStorage.setItem('mock-admin-id', '2')");
  await send("Page.reload");
  await waitFor("!!document.querySelector('.admin-section-nav')");
  await evaluate("Array.from(document.querySelectorAll('.admin-section-nav button')).find(b => b.textContent === 'Campagnes').click()");
  await waitFor("!!document.querySelector('.auth-form input[name=subject]')");
  assert.equal(await evaluate("!!document.querySelector('.campaign-preview')"), false);
  assert.equal(await evaluate("document.querySelector('.auth-form input[name=subject]').value"), "");
  assert.equal(await evaluate("sessionStorage.getItem('bookili:campaign-recovery:v1:1') !== null"), true);
  await evaluate("sessionStorage.setItem('mock-admin-id', '1')");
  await send("Page.reload");
  await waitFor("!!document.querySelector('.admin-section-nav')");
  await evaluate("Array.from(document.querySelectorAll('.admin-section-nav button')).find(b => b.textContent === 'Campagnes').click()");
  await waitFor("document.querySelector('.campaign-preview button')?.textContent.includes('Réessayer')");
  assert.equal(await evaluate("document.querySelector('.auth-form textarea').value"), "Message corrigé");
  await evaluate(`(() => {
    window.realStorageRemove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function(key) {
      if (key.startsWith('bookili:campaign-recovery:')) throw new Error('Storage unavailable');
      return window.realStorageRemove.call(this, key);
    };
    document.querySelector('.campaign-preview button').click();
  })()`);
  await waitFor("document.querySelector('.client-card [role=alert]')?.textContent.includes('Impossible d’effacer')");
  assert.deepEqual(await evaluate("window.campaignPayload"), firstRequest);
  assert.equal(await evaluate("window.createdCampaigns"), 1);
  assert.equal(await evaluate("JSON.parse(sessionStorage.getItem('bookili:campaign-recovery:v1:1')).resolution.outcome"), "created");
  await evaluate("Storage.prototype.removeItem = window.realStorageRemove");
  await send("Page.reload");
  await waitFor("!!document.querySelector('.admin-section-nav')");
  await evaluate("Array.from(document.querySelectorAll('.admin-section-nav button')).find(b => b.textContent === 'Campagnes').click()");
  await waitFor("document.querySelector('.campaign-preview button')?.textContent.includes('effacement local')");
  assert.equal(await evaluate("window.campaignPayload"), undefined);
  await evaluate("document.querySelector('.campaign-preview button').click()");
  await waitFor("document.querySelector('.client-card [role=status]')?.textContent.includes('déjà enregistrée')");
  assert.equal(await evaluate("document.querySelector('.auth-form input[name=subject]').value"), "");
  assert.equal(await evaluate("!!document.querySelector('.campaign-preview')"), false);
  assert.equal(await evaluate("sessionStorage.getItem('bookili:campaign-recovery:v1:1')"), null);

  await evaluate(`(() => {
    sessionStorage.setItem('bookili:campaign-recovery:v1:1', 'invalid');
    Array.from(document.querySelectorAll('.admin-section-nav button')).find(b => b.textContent === 'Comptes').click();
  })()`);
  await evaluate("Array.from(document.querySelectorAll('.admin-section-nav button')).find(b => b.textContent === 'Campagnes').click()");
  await waitFor("document.querySelector('.client-card [role=alert]')?.textContent.includes('illisible')");
  assert.equal(await evaluate("document.querySelector('.auth-form input[name=subject]').matches(':disabled')"), true);
  await evaluate("window.confirm = () => false; Array.from(document.querySelectorAll('.client-card button')).find(b => b.textContent.includes('illisible')).click()");
  assert.equal(await evaluate("sessionStorage.getItem('bookili:campaign-recovery:v1:1')"), "invalid");
  await evaluate("window.confirm = () => true; Array.from(document.querySelectorAll('.client-card button')).find(b => b.textContent.includes('illisible')).click()");
  await waitFor("!document.querySelector('.client-card [role=alert]')");
  assert.equal(await evaluate("sessionStorage.getItem('bookili:campaign-recovery:v1:1')"), null);

  await evaluate(`(() => {
    window.realStorageGet = Storage.prototype.getItem;
    Storage.prototype.getItem = function(key) {
      if (key.startsWith('bookili:campaign-recovery:')) throw new Error('Storage unavailable');
      return window.realStorageGet.call(this, key);
    };
    Array.from(document.querySelectorAll('.admin-section-nav button')).find(b => b.textContent === 'Comptes').click();
  })()`);
  await evaluate("Array.from(document.querySelectorAll('.admin-section-nav button')).find(b => b.textContent === 'Campagnes').click()");
  await waitFor("document.querySelector('.client-card [role=alert]')?.textContent.includes('stockage de cet onglet est inaccessible')");
  assert.equal(await evaluate("document.querySelector('.auth-form input[name=subject]').matches(':disabled')"), true);
  await evaluate(`(() => {
    Storage.prototype.getItem = window.realStorageGet;
    Array.from(document.querySelectorAll('.admin-section-nav button')).find(b => b.textContent === 'Comptes').click();
  })()`);
  await evaluate("Array.from(document.querySelectorAll('.admin-section-nav button')).find(b => b.textContent === 'Campagnes').click()");
  await waitFor("!document.querySelector('.auth-form input[name=subject]').matches(':disabled')");
  await evaluate(`(() => {
    const subject = document.querySelector('.auth-form input[name=subject]');
    const body = document.querySelector('.auth-form textarea');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(subject, 'À abandonner');
    subject.dispatchEvent(new Event('input', { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(body, 'Message de test');
    body.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('.auth-form button[type=submit]').click();
  })()`);
  await waitFor("!!document.querySelector('.campaign-preview')");
  await evaluate("window.loseCampaignResponse = true; document.querySelector('.campaign-preview button').click()");
  await waitFor("document.querySelector('.campaign-preview')?.textContent.includes('Abandonner la reprise')");
  await evaluate("window.confirm = () => false; Array.from(document.querySelectorAll('.campaign-preview button')).find(b => b.textContent.includes('Abandonner')).click()");
  assert.equal(await evaluate("sessionStorage.getItem('bookili:campaign-recovery:v1:1') !== null"), true);
  await evaluate("window.confirm = () => true; Array.from(document.querySelectorAll('.campaign-preview button')).find(b => b.textContent.includes('Abandonner')).click()");
  await waitFor("document.querySelector('.client-card [role=alert]')?.textContent.includes('Reprise locale abandonnée')");
  assert.equal(await evaluate("sessionStorage.getItem('bookili:campaign-recovery:v1:1')"), null);
  assert.equal(await evaluate("!!document.querySelector('.campaign-preview')"), false);
  console.log("Campaign preview and audience confirmation passed.");
} finally {
  const closed = once(chrome, "exit");
  chrome.kill("SIGTERM");
  await closed;
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await new Promise((resolve) => server.httpServer.close(resolve));
}
