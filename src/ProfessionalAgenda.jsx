import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { algerianDate, apiRequest, appointmentDate, priceLabel } from "./api-client.js";
import { currentTimePosition } from "./lib/agenda-time.js";
import { validAppointmentPrice, validAppointmentServiceDetails, validAppointmentVersion } from "./lib/appointment-services.js";
import { ClientFields, ClientProfile, emptyClient } from "./ProfessionalClients.jsx";
import { useClientDraft, useClientFields } from "./ClientCustomFields.jsx";
import { ColorMark } from "./AgendaCatalogControls.jsx";
import { AgendaBlockFields } from "./AgendaDisplaySettings.jsx";
import { JoinWaitlist } from "./Waitlist.jsx";

function StaffOptions({ members }) {
  return members.map((item) => <option key={item.id} value={item.id} disabled={item.is_absent || item.is_qualified === false}>
    {item.name}{item.is_qualified === false ? " — Prestations non proposées" : item.is_absent ? " — Absent" : ""}
  </option>);
}

const minutes = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
const timeLabel = (value) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
const startsInFuture = (item, now = new Date()) => new Date(item.starts_at.replace(" ", "T") + "+01:00") > now;
const dayOffset = (date, offset) => {
  const value = new Date(`${date}T12:00:00+01:00`);
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
};
const localClock = new Intl.DateTimeFormat("fr-DZ", { timeZone: "Africa/Algiers", hourCycle: "h23", hour: "2-digit", minute: "2-digit" });
const shortDay = new Intl.DateTimeFormat("fr-DZ", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const utcDate = (date) => new Date(`${date}T12:00:00Z`);
function weekStart(date) {
  return dayOffset(date, -((utcDate(date).getUTCDay() + 6) % 7));
}
function weekNumber(monday) {
  const thursday = utcDate(dayOffset(monday, 3));
  return Math.ceil(((thursday - Date.UTC(thursday.getUTCFullYear(), 0, 1, 12)) / 86400000 + 1) / 7);
}
function bounds(item, date) {
  return [
    item.starts_at.slice(0, 10) < date ? 0 : minutes(item.starts_at.slice(11, 16)),
    item.ends_at.slice(0, 10) > date ? 1440 : minutes(item.ends_at.slice(11, 16)),
  ];
}

function TimeSlotPicker({ slots, time, onChange, disabled }) {
  if (slots.length === 0) return null;
  return <fieldset className="booking-time-picker" disabled={disabled}>
    <legend>Horaire · {slots.length} créneaux disponibles</legend>
    <div className="booking-time-options">
      {slots.map((slot, index) => <label className={`booking-time-option${time === slot ? " booking-time-selected" : ""}`} key={slot}>
        <input type="radio" name="agendaTime" value={slot} checked={time === slot} required={index === 0} onChange={() => onChange(slot)} />
        <span>{slot}</span>
      </label>)}
    </div>
  </fieldset>;
}

function AppointmentDetail({ appointment, agenda, csrfToken, clientEditor, onClose, onChanged, onCheckout, onViewSale, destination }) {
  const duration = (new Date(appointment.ends_at.replace(" ", "T") + "+01:00") - new Date(appointment.starts_at.replace(" ", "T") + "+01:00")) / 60000;
  const hasDetails = validAppointmentServiceDetails(appointment, duration, appointment.services?.length);
  const appointmentPrice = validAppointmentPrice(appointment.price_dzd) ? priceLabel(appointment.price_dzd) : "Tarif indisponible";
  const hasVersion = validAppointmentVersion(appointment.version);
  const servicesAvailable = hasDetails && appointment.services.every((item) => agenda.services.some((service) => String(service.id) === String(item.id)));
  const [note, setNote] = useState(appointment.private_note);
  const [showClient, setShowClient] = useState(false);
  const [history, setHistory] = useState(null);
  const [editing, setEditing] = useState(!!destination);
  const [serviceIds, setServiceIds] = useState(servicesAvailable ? appointment.services.map((item) => String(item.id)) : []);
  const [staffId, setStaffId] = useState(destination?.staffId ?? (agenda.staff.some((item) => Number(item.is_active) && String(item.id) === String(appointment.staff_id)) ? String(appointment.staff_id) : ""));
  const [staffOptions, setStaffOptions] = useState([]);
  const [date, setDate] = useState(destination?.date ?? appointment.starts_at.slice(0, 10));
  const [suggestedTime, setSuggestedTime] = useState(destination?.time || "");
  const [time, setTime] = useState("");
  const [slots, setSlots] = useState([]);
  const [slotError, setSlotError] = useState("");
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [notice, setNotice] = useState(null);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const closeRef = useRef(null);
  const clientBackRef = useRef(null);
  const clientLinkRef = useRef(null);
  const returningFromClient = useRef(false);
  const selectedServices = serviceIds.map((id) => agenda.services.find((item) => String(item.id) === id)).filter(Boolean);
  const service = selectedServices.length === serviceIds.length && selectedServices.length > 0 ? {
    id: selectedServices[0].id,
    name: selectedServices.map((item) => item.name).join(" + "),
    duration_minutes: selectedServices.reduce((total, item) => total + Number(item.duration_minutes), 0),
    price_dzd: selectedServices.reduce((total, item) => total + Number(item.price_dzd), 0),
  } : null;
  const activeStaff = agenda.staff.filter((item) => Number(item.is_active));
  const canEdit = startsInFuture(appointment) && !appointment.cash_sale_id;
  const canCancel = startsInFuture(appointment) && (!appointment.cash_sale_id || appointment.voided_at);
  const noShow = appointment.status === "no_show";
  const canMarkAttendance = new Date(appointment.ends_at.replace(" ", "T") + "+01:00") <= new Date()
    && (!appointment.cash_sale_id || appointment.voided_at);
  useEffect(() => {
    const controller = new AbortController();
    apiRequest(`professional-agenda.php?${new URLSearchParams({ historyFor: appointment.id })}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setHistory(result); })
      .catch((cause) => { if (!controller.signal.aborted) setHistory({ error: cause.message }); });
    return () => controller.abort();
  }, [appointment.id]);
  useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    const handleKey = (event) => {
      if (event.key === "Escape") {
        if (clientBackRef.current) clientBackRef.current.click();
        else onClose();
      }
      if (event.key !== "Tab") return;
      const dialog = (clientBackRef.current || closeRef.current)?.closest("[role=dialog]");
      const focusable = dialog && [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], summary')]
        .filter((item) => item.getClientRects().length && !item.closest("details:not([open]) :not(summary)"));
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", handleKey);
    return () => { document.removeEventListener("keydown", handleKey); previous?.focus(); };
  }, [onClose]);
  useEffect(() => {
    if (showClient) clientBackRef.current?.focus();
    else if (returningFromClient.current) {
      returningFromClient.current = false;
      clientLinkRef.current?.focus();
    }
  }, [showClient]);
  useEffect(() => {
    setTime("");
    setSlots([]);
    setSlotError("");
    setLoadingSlots(false);
    if (!editing || !service || !date) return undefined;
    const controller = new AbortController();
    setLoadingSlots(true);
    const query = new URLSearchParams({ salonId: agenda.salonId, serviceIds: serviceIds.join(","), date, appointmentId: appointment.id });
    if (staffId) query.set("staffId", staffId);
    apiRequest(`availability.php?${query}`, { signal: controller.signal })
      .then((response) => {
        if (controller.signal.aborted) return;
        setSlots(response.slots);
        setStaffOptions(response.staff || []);
        if (staffId && !response.staff?.some((member) => String(member.id) === staffId && !member.is_absent && member.is_qualified !== false)) {
          setStaffId("");
          setSuggestedTime("");
        }
        if (response.slots.includes(suggestedTime)) setTime(suggestedTime);
      })
      .catch((error) => { if (!controller.signal.aborted) setSlotError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoadingSlots(false); });
    return () => controller.abort();
  }, [editing, serviceIds.join(","), staffId, date, agenda.salonId, appointment.id, activeStaff.length, suggestedTime]);

  useEffect(() => {
    if (destination) closeRef.current?.closest("[role=dialog]")?.querySelector(".agenda-edit")?.scrollIntoView({ block: "nearest" });
  }, [destination]);

  async function saveNote(event) {
    event.preventDefault();
    if (new TextEncoder().encode(note).length > 4000) {
      setNotice({ error: true, text: "La note ne doit pas dépasser 4 000 octets." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const response = await apiRequest("professional-agenda.php", {
        csrfToken, body: { appointmentId: Number(appointment.id), note },
      });
      onChanged(true, response.message);
    } catch (error) { setNotice({ error: true, text: error.message }); }
    finally { setBusy(false); }
  }
  async function reschedule(event) {
    event.preventDefault();
    if (!service || loadingSlots || !slots.includes(time) || busy || !hasVersion || stale) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await apiRequest("appointments.php", {
        csrfToken, body: {
          action: "reschedule", appointmentId: Number(appointment.id), serviceIds: serviceIds.map(Number),
          expectedVersion: Number(appointment.version),
          ...(staffId ? { staffId: Number(staffId) } : {}), date, time,
          expectedPrice: Number(service.price_dzd), expectedDuration: Number(service.duration_minutes),
        },
      });
      onChanged(true, response.message, date);
    } catch (error) { setNotice({ error: true, text: error.message }); if (error.code === "appointment_changed") setStale(true); }
    finally { setBusy(false); }
  }
  async function cancel() {
    if (!hasVersion || stale) return;
    if (!window.confirm("Confirmer l’annulation de ce rendez-vous ?")) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await apiRequest("appointments.php", { csrfToken, body: { action: "cancel", appointmentId: Number(appointment.id), expectedVersion: Number(appointment.version) } });
      onChanged(true, response.message);
    } catch (error) { setNotice({ error: true, text: error.message }); if (error.code === "appointment_changed") setStale(true); }
    finally { setBusy(false); }
  }
  async function changeAttendance() {
    if (busy || !hasVersion || stale || !canMarkAttendance) return;
    if (!window.confirm(noShow ? "Retirer le marquage de non-présentation ?" : "Marquer ce rendez-vous comme non présenté ? Aucun e-mail ne sera envoyé.")) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await apiRequest("appointments.php", { csrfToken, body: {
        action: noShow ? "undo_no_show" : "no_show", appointmentId: Number(appointment.id), expectedVersion: Number(appointment.version),
      } });
      onChanged(true, response.message);
    } catch (error) { setNotice({ error: true, text: error.message }); if (error.code === "appointment_changed") setStale(true); }
    finally { setBusy(false); }
  }
  return <div className="agenda-backdrop">
    <section className="agenda-detail" role="dialog" aria-modal="true" aria-labelledby="agenda-detail-title">
      <header className="agenda-detail-header">
        <h2 id="agenda-detail-title" className={showClient ? "visually-hidden" : undefined}>{showClient ? "Fiche client" : "Fiche rendez-vous"}</h2>
        {showClient
          ? <button key="back" ref={clientBackRef} type="button" className="admin-nav-link" onClick={() => {
              if (!clientEditor.canLeave()) return;
              returningFromClient.current = true;
              setShowClient(false);
            }}>‹ Retour au rendez-vous</button>
          : <button key="close" ref={closeRef} type="button" className="admin-nav-link" onClick={onClose}>Fermer</button>}
      </header>
      {showClient && <div className="agenda-client-info">
        <ClientProfile key={appointment.client_id} clientId={appointment.client_id} csrfToken={csrfToken} clientEditor={clientEditor} />
      </div>}
      <div hidden={showClient}>
      <p><strong>{appointment.service_name}</strong><br />{appointmentDate(appointment.starts_at)} · {appointmentPrice}<br />
        Durée : {duration} min<br />
        Collaborateur : {agenda.staff.find((member) => String(member.id) === String(appointment.staff_id))?.name || "Non attribué"}
      </p>
      {noShow && <p><strong>Non présenté</strong></p>}
      {hasDetails ? <ul className="agenda-service-lines">{appointment.services.map((item) =>
        <li key={item.id}>{item.name} · {item.duration_minutes} min · {priceLabel(item.price_dzd)}</li>)}</ul>
        : <p className="form-message form-error" role="alert">Le détail enregistré des prestations est indisponible ou incohérent. L’encaissement est impossible tant que le détail ne peut pas être vérifié. Vérifiez le rendez-vous ou contactez l’assistance.</p>}
      <button ref={clientLinkRef} type="button" className="agenda-client-link" onClick={() => setShowClient(true)}>
        {appointment.first_name} {appointment.last_name}
      </button>
      {notice && <p className={`form-message ${notice.error ? "form-error" : "form-success"}`} role={notice.error ? "alert" : "status"}>{notice.text}</p>}
      {(!hasVersion || stale) && <div>
        {!hasVersion && <p className="form-message form-error" role="alert">Impossible de vérifier la version du rendez-vous. Actualisez l’agenda avant de continuer.</p>}
        <button className="admin-nav-link" type="button" onClick={() => onChanged(true)}>Actualiser l’agenda</button>
      </div>}
      <form className="auth-form" onSubmit={saveNote}>
        <label>Note privée du rendez-vous<textarea value={note} maxLength={4000} rows={3} onChange={(event) => setNote(event.target.value)} />
          <span className="field-hint">Visible uniquement par le professionnel du salon, jamais dans les e-mails au client.</span>
        </label>
        <button type="submit" className="admin-nav-link" disabled={busy}>Enregistrer la note</button>
      </form>
      <details className="agenda-history">
        <summary>Notes des précédents rendez-vous</summary>
        {!history && <p role="status">Chargement des notes…</p>}
        {history?.error && <p role="alert">{history.error}</p>}
        {history?.history?.length === 0 && <p>Aucune note sur les rendez-vous passés de ce client dans votre salon.</p>}
        {history?.history?.map((item) => <article key={item.id}>
          <strong>{appointmentDate(item.starts_at)} · {item.service_name}</strong>
          <p>{item.note}</p>
        </article>)}
      </details>
      {(canEdit || canCancel || canMarkAttendance) && <div className="review-buttons">
        {canEdit && <button className="admin-nav-link" type="button" disabled={busy || !hasVersion || stale} onClick={() => setEditing(!editing)}>{editing ? "Fermer la modification" : "Modifier le rendez-vous"}</button>}
        {canCancel && <button className="review-reject" type="button" disabled={busy || !hasVersion || stale} onClick={cancel}>Annuler le rendez-vous</button>}
        {canMarkAttendance && <button className="admin-nav-link" type="button" disabled={busy || !hasVersion || stale} onClick={changeAttendance}>
          {noShow ? "Retirer le marquage de non-présentation" : "Marquer non présenté"}
        </button>}
      </div>}
      {appointment.cash_sale_id
        ? <>
          <p className="field-hint">Ce rendez-vous possède déjà une vente dans le journal{appointment.voided_at ? " (annulée)" : ""}.</p>
          <button className="admin-nav-link" type="button" disabled={busy} onClick={() => onViewSale(appointment.cash_sale_id)}>Voir la vente n° {appointment.cash_sale_id}</button>
        </>
        : !noShow && <button className="auth-submit agenda-cash-button" type="button" disabled={busy || !hasDetails || stale} onClick={() => onCheckout(appointment)}>Encaisser · {appointmentPrice}</button>}
      {editing && <form className="auth-form agenda-edit" onSubmit={reschedule}>
        {suggestedTime && <p className="field-hint">Déplacement proposé à {suggestedTime}. {loadingSlots ? "" : slots.includes(suggestedTime) ? "Confirmez pour enregistrer." : "Ce créneau ne convient pas à la prestation. Choisissez un autre horaire."}</p>}
        <p className="field-hint">La prestation sera enregistrée au tarif et à la durée affichés ci-dessous. Le rendez-vous initial reste inchangé si le créneau est indisponible.</p>
        {!servicesAvailable && <p className="form-message" role="status">Les prestations initiales sont indisponibles ou ne peuvent pas être vérifiées. Sélectionnez à nouveau les prestations à conserver.</p>}
        <fieldset className="agenda-service-picker"><legend>Prestations</legend>
          {agenda.services.map((item) => <label key={item.id}><input type="checkbox" checked={serviceIds.includes(String(item.id))}
            onChange={(event) => { setSuggestedTime(""); setServiceIds((ids) => event.target.checked ? [...ids, String(item.id)] : ids.filter((id) => id !== String(item.id))); }} />
            <span><ColorMark color={item.agenda_color} />{item.name} · {item.duration_minutes} min · {priceLabel(item.price_dzd)}</span></label>)}
        </fieldset>
        {service && <p><strong>Total : {service.duration_minutes} min · {priceLabel(service.price_dzd)}</strong></p>}
        {activeStaff.length > 0 && <label>Collaborateur<select value={staffId} required onChange={(event) => { setSuggestedTime(""); setStaffId(event.target.value); }}>
          <option value="">Choisir un collaborateur</option>
          <StaffOptions members={staffOptions.length ? staffOptions : activeStaff} />
        </select></label>}
        {service && staffOptions.length > 0 && staffOptions.every((item) => item.is_qualified === false) && <p role="status">Aucun collaborateur ne réalise toutes ces prestations.</p>}
        <label>Date<input type="date" min={algerianDate()} max={algerianDate(60)} required value={date} onChange={(event) => { setSuggestedTime(""); setDate(event.target.value); }} /></label>
        {loadingSlots && <p role="status">Recherche des créneaux…</p>}
        {slotError && <p className="form-message form-error" role="alert">{slotError}</p>}
        {!loadingSlots && !slotError && slots.length === 0 && (activeStaff.length === 0 || staffId) && <p>Aucun créneau disponible pour cette sélection.</p>}
        <TimeSlotPicker slots={slots} time={time} onChange={setTime} disabled={loadingSlots || busy} />
        <button className="auth-submit" type="submit" disabled={busy || !service || !time || !!slotError || !hasVersion || stale}>Enregistrer la modification</button>
      </form>}
      </div>
    </section>
  </div>;
}

function AppointmentCreate({ agenda, csrfToken, clientEditor, initial, onClose, onCreated }) {
  const [query, setQuery] = useState("");
  const [clients, setClients] = useState(null);
  const [client, setClient] = useState(initial?.client ?? null);
  const [newClient, setNewClient] = useState(!!initial?.newClient);
  const [clientForm, setClientForm] = useState(emptyClient);
  const config = useClientFields(newClient);
  const activeStaff = agenda.staff.filter((item) => Number(item.is_active));
  const initialStaff = initial?.staffId && activeStaff.some((item) => String(item.id) === String(initial.staffId)) ? String(initial.staffId) : "";
  const initialServices = initial?.serviceIds?.map(String) ?? [];
  const cancellation = initial?.cancellation;
  const missingService = initialServices.some((id) => !agenda.services.some((item) => String(item.id) === id));
  const proposalError = cancellation && !initialServices.length ? "Détail de l’ancien rendez-vous incomplet. Sélectionnez les prestations avec le client."
    : missingService ? "La prestation demandée n’est plus disponible. Vérifiez la sélection avec le client."
    : initialServices.length && initial.staffId && !initialStaff ? "Le collaborateur proposé n’est plus disponible. Vérifiez les horaires avec le client." : "";
  const [serviceIds, setServiceIds] = useState(missingService ? [] : initialServices);
  const [staffId, setStaffId] = useState(initialStaff);
  const [staffOptions, setStaffOptions] = useState([]);
  const [date, setDate] = useState(initial?.date || agenda.date);
  const [time, setTime] = useState(proposalError || (cancellation && activeStaff.length && !initialStaff) ? "" : initial?.time || "");
  const [slots, setSlots] = useState([]);
  const [waitlistAvailable, setWaitlistAvailable] = useState(false);
  const [revision, setRevision] = useState(0);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [error, setError] = useState(proposalError);
  const [slotNotice, setSlotNotice] = useState("");
  const proposedTime = useRef(initialServices.length && time);
  const [busy, setBusy] = useState(false);
  const closeRef = useRef(null);
  useClientDraft(clientEditor, newClient && Object.values(clientForm).some(Boolean), busy);
  const selectedServices = serviceIds.map((id) => agenda.services.find((item) => String(item.id) === id)).filter(Boolean);
  const total = {
    duration: selectedServices.reduce((sum, item) => sum + Number(item.duration_minutes), 0),
    price: selectedServices.reduce((sum, item) => sum + Number(item.price_dzd), 0),
  };
  const queryKey = query.trim();
  const availabilityKey = serviceIds.join(",");

  useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    const onKey = (event) => {
      if (event.key === "Escape") closeRef.current?.click();
      if (event.key !== "Tab") return;
      const dialog = closeRef.current?.closest("[role=dialog]");
      const focusable = dialog?.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]');
      if (!focusable?.length) return;
      if (event.shiftKey && document.activeElement === focusable[0]) { event.preventDefault(); focusable[focusable.length - 1].focus(); }
      if (!event.shiftKey && document.activeElement === focusable[focusable.length - 1]) { event.preventDefault(); focusable[0].focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [onClose]);

  useEffect(() => {
    if (newClient || client || queryKey.length < 2) { setClients(null); return undefined; }
    const controller = new AbortController();
    setClients(null);
    const timer = setTimeout(() => {
      apiRequest(`professional-agenda.php?${new URLSearchParams({ clients: queryKey })}`, { signal: controller.signal })
        .then((response) => { if (!controller.signal.aborted) setClients(response.clients); })
        .catch((cause) => { if (!controller.signal.aborted) setClients({ error: cause.message }); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [queryKey, newClient, client]);

  useEffect(() => { setSlotNotice(""); }, [availabilityKey, staffId, date, client, time]);

  useEffect(() => {
    setSlots([]);
    setWaitlistAvailable(false);
    setLoadingSlots(false);
    setStaffOptions(activeStaff);
    if (serviceIds.length === 0) return undefined;
    const controller = new AbortController();
    setLoadingSlots(true);
    const params = new URLSearchParams({
      salonId: agenda.salonId, serviceIds: availabilityKey, date, professional: "1",
      ...(staffId ? { staffId } : {}),
    });
    apiRequest(`availability.php?${params}`, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setSlots(result.slots);
        setWaitlistAvailable(result.waitlistAvailable === true);
        setStaffOptions(result.staff || []);
        const unavailable = staffId && !result.staff?.some((member) => String(member.id) === staffId && !member.is_absent && member.is_qualified !== false);
        if (unavailable) setStaffId("");
        if (unavailable && cancellation) {
          setError("Ce collaborateur n’est pas disponible pour cette sélection. Choisissez un autre collaborateur ou une autre date.");
        } else if (proposedTime.current && !result.slots.includes(proposedTime.current)) {
          setError("Le créneau proposé n’est plus disponible. Vérifiez les horaires avec le client.");
        }
        proposedTime.current = null;
        setTime((current) => result.slots.includes(current) ? current : "");
      })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); })
      .finally(() => { if (!controller.signal.aborted) setLoadingSlots(false); });
    return () => controller.abort();
  }, [serviceIds.length, availabilityKey, staffId, date, agenda.salonId, activeStaff.length, revision, cancellation]);

  async function submit(event) {
    event.preventDefault();
    if (busy || (newClient && !config.fields)) return;
    if (!client && !newClient) { setError("Recherchez et sélectionnez un client, ou créez sa fiche."); return; }
    if (serviceIds.length === 0 || selectedServices.length !== serviceIds.length) { setError("Choisissez au moins une prestation."); return; }
    if (!time || !slots.includes(time)) { setError("Choisissez un créneau disponible."); return; }
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest("appointments.php", {
        csrfToken,
        body: {
          action: "book",
          ...(cancellation ? { rebookFrom: cancellation.id } : {}),
          ...(client ? { clientId: Number(client.id) } : { newClient: clientForm }),
          serviceIds: serviceIds.map(Number), ...(staffId ? { staffId: Number(staffId) } : {}),
          date, time, expectedPrice: total.price, expectedDuration: total.duration,
        },
      });
      onCreated(result.message, date);
    } catch (cause) {
      setError(cause.message);
      if (cause.status === 409) {
        setTime("");
        setRevision((value) => value + 1);
      }
    }
    finally { setBusy(false); }
  }

  return <div className="agenda-backdrop">
    <section className="agenda-detail agenda-create" role="dialog" aria-modal="true" aria-labelledby="agenda-create-title">
      <header className="agenda-detail-header">
        <h2 id="agenda-create-title">Nouveau rendez-vous</h2>
        <button ref={closeRef} type="button" className="admin-nav-link" disabled={busy} onClick={() => { if (clientEditor.canLeave()) onClose(); }}>Fermer</button>
      </header>
      {cancellation && <div className="booking-summary">
        <strong>Reprise du rendez-vous annulé du {appointmentDate(cancellation.starts_at)}</strong>
        <p>{cancellation.service_name} · {cancellation.duration} min · {priceLabel(cancellation.price_dzd)}</p>
        <p>{!cancellation.future && "Choisissez un nouveau créneau. "}Vérifiez les tarifs et horaires actuels. L’ancien rendez-vous restera annulé.</p>
        {cancellation.merged && <p>Fiches fusionnées : la confirmation sera envoyée à la fiche principale ci-dessous.</p>}
      </div>}
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {!client && !newClient && <>
        <label className="agenda-client-search">Rechercher un client par nom, téléphone ou e-mail
          <input value={query} autoComplete="off" onChange={(event) => { setQuery(event.target.value); setError(""); }}
            placeholder="Nom, téléphone ou e-mail" maxLength={100} />
        </label>
        {clients?.error && <p className="form-message form-error" role="alert">{clients.error}</p>}
        {!clients && queryKey.length >= 2 && <p role="status">Recherche du fichier client…</p>}
        {clients && !clients.error && clients.length === 0 && <p>Aucune fiche dans ce salon pour cette recherche.</p>}
        {clients && !clients.error && <div className="agenda-client-results">{clients.map((item) =>
          <button key={item.id} type="button" onClick={() => { setClient(item); setError(""); }}>
            <strong>{item.first_name} {item.last_name}</strong><span>{item.phone_number} · {item.email}</span>
          </button>)}</div>}
        <button className="admin-nav-link" type="button" onClick={() => { setNewClient(true); setQuery(""); }}>Créer la fiche d’un nouveau client</button>
      </>}
      <form className="auth-form agenda-create-form" onSubmit={submit}>
      {newClient && <section className="agenda-new-client">
        <h3>Inscription d’un nouveau client</h3>
        <p className="field-hint">La fiche sera créée à la confirmation du rendez-vous. Le client pourra définir son mot de passe via « Mot de passe oublié ».</p>
        <ClientFields value={clientForm} onChange={setClientForm} config={config} />
        <button className="admin-nav-link" type="button" disabled={busy} onClick={() => {
          if (!clientEditor.canLeave()) return;
          setClientForm(emptyClient);
          setNewClient(false);
          setError("");
        }}>Retour à la recherche</button>
      </section>}
      {client && <div className="agenda-client-selected">
        <strong>{client.first_name} {client.last_name}</strong><span>{client.phone_number}{client.email && ` · ${client.email}`}</span>
        {!cancellation && <button type="button" className="admin-nav-link" disabled={busy} onClick={() => setClient(null)}>Changer de client</button>}
      </div>}
      {(client || newClient) && <>
        <fieldset className="agenda-service-picker" disabled={busy}><legend>Choisir une ou plusieurs prestations</legend>
          {agenda.services.map((item) => <label key={item.id}><input type="checkbox" checked={serviceIds.includes(String(item.id))}
            onChange={(event) => {
              setError("");
              if (event.target.checked && serviceIds.length >= 6) { setError("Vous pouvez ajouter jusqu’à 6 prestations."); return; }
              setServiceIds((ids) => event.target.checked ? [...ids, String(item.id)] : ids.filter((id) => id !== String(item.id)));
            }} />
            <span><ColorMark color={item.agenda_color} />{item.name} · {item.duration_minutes} min · {priceLabel(item.price_dzd)}</span></label>)}
        </fieldset>
        {serviceIds.length > 0 && <p><strong>Total : {total.duration} min · {priceLabel(total.price)}</strong></p>}
        {activeStaff.length > 0 && <label>Collaborateur<select required disabled={busy} value={staffId} onChange={(event) => { setStaffId(event.target.value); setError(""); }}>
          <option value="">Choisir un collaborateur</option>
          <StaffOptions members={staffOptions.length ? staffOptions : activeStaff} />
        </select></label>}
        <label>Date<input type="date" min={algerianDate()} max={algerianDate(60)} required disabled={busy} value={date} onChange={(event) => { setDate(event.target.value); setTime(""); setError(""); }} /></label>
        {loadingSlots && <p role="status">Recherche des créneaux…</p>}
        {serviceIds.length > 0 && activeStaff.length > 0 && !staffId && <p className="field-hint">
          {staffOptions.length > 0 && staffOptions.every((item) => item.is_qualified === false)
            ? "Aucun collaborateur ne réalise toutes ces prestations." : "Choisissez un collaborateur pour afficher ses disponibilités."}
        </p>}
        {!loadingSlots && serviceIds.length > 0 && slots.length === 0 && (activeStaff.length === 0 || staffId) && <p>Aucun créneau disponible pour cette sélection.</p>}
        {!loadingSlots && waitlistAvailable && newClient && <p className="field-hint">Pour inscrire ce client sur la liste d’attente, créez d’abord sa fiche sans rendez-vous dans Clients.</p>}
        {!loadingSlots && waitlistAvailable && client && <JoinWaitlist key={`${date}:${availabilityKey}:${staffId}:${client.id}`}
          csrfToken={csrfToken} clientId={client.id} serviceIds={serviceIds} date={date} staffId={staffId}
          busy={busy} setBusy={setBusy} onAdded={onCreated} onAvailable={(text) => {
            setError("");
            setSlotNotice(text);
            setRevision((value) => value + 1);
          }} />}
        {slotNotice && slots.length > 0 && <p role="status">{slotNotice}</p>}
        <TimeSlotPicker
          slots={slots}
          time={time}
          onChange={(slot) => { setTime(slot); setError(""); }}
          disabled={busy || loadingSlots || serviceIds.length === 0 || (activeStaff.length > 0 && !staffId)}
        />
        <button className="auth-submit" type="submit" disabled={busy || loadingSlots || (newClient && !config.fields) || !slots.includes(time)}>
          {busy && time ? "Création en cours…" : "Confirmer le rendez-vous"}
        </button>
      </>}
      </form>
    </section>
  </div>;
}

export default function ProfessionalAgenda({ csrfToken, clientEditor, date, setDate, createSlot, setCreateSlot, preferences, onPreferences, filtersTarget, onCheckout, onViewSale, onWaitlist }) {
  const [response, setResponse] = useState(null);
  const { view, scale, fullDay, hiddenStaff, mobileStaff } = preferences;
  const [now, setNow] = useState(() => new Date());
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState(null);
  const [dropTarget, setDropTarget] = useState("");
  const [dragged, setDragged] = useState(null);
  const [focusedSlots, setFocusedSlots] = useState({});
  const [mobile, setMobile] = useState(() => window.matchMedia("(max-width: 760px)").matches);
  const teamDialog = useRef(null);
  const teamTrigger = useRef(null);
  const [mobileOptions, setMobileOptions] = useState(false);
  const effectiveView = mobile ? "day" : view;
  const monday = weekStart(date);
  const firstDay = effectiveView === "week" ? monday : date;
  const dayCount = effectiveView === "week" ? 7 : 1;
  const current = response?.firstDay === firstDay && response.dayCount === dayCount && response.revision === revision ? response : null;
  const days = current?.days;
  const displaySettings = days?.[0]?.displaySettings || {
    showTime: true, showClient: true, showServices: true, showNote: true, showAddButton: true,
  };
  const closeDetail = useCallback(() => setSelected(null), []);
  const closeCreate = useCallback(() => setCreateSlot(null), [setCreateSlot]);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 760px)");
    const update = () => setMobile(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    setSelected(null);
    setDragged(null);
    setDropTarget("");
  }, [date]);
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const fetchDay = (index) => apiRequest(`professional-agenda.php?${new URLSearchParams({ date: dayOffset(firstDay, index) })}`, { signal: controller.signal });
    Promise.all(Array.from({ length: dayCount }, (_, index) => fetchDay(index)))
      .then((days) => { if (!controller.signal.aborted) setResponse({ firstDay, dayCount, revision, days }); })
      .catch((cause) => { if (!controller.signal.aborted) setResponse({ firstDay, dayCount, revision, error: cause.message }); });
    return () => controller.abort();
  }, [firstDay, dayCount, revision]);

  const appointments = days?.flatMap((day) => day.appointments) ?? [];
  const waiting = days?.reduce((count, day) => count + (day.waitlistCount ?? 0), 0);
  const assigned = new Set(appointments.map((item) => String(item.staff_id || "")));
  const team = days?.[0].staff.filter((member) => Number(member.is_active) || assigned.has(String(member.id))) ?? [];
  const hasActiveStaff = team.some((member) => Number(member.is_active));
  const people = [...team, ...(!hasActiveStaff || assigned.has("") ? [{ id: "", name: hasActiveStaff ? "Non attribués" : "Agenda du salon" }] : [])];
  const mobileStaffIds = mobileStaff ?? people.slice(0, 1).map((member) => String(member.id));
  const visible = people.filter((member) => mobile
    ? mobileStaffIds === "all" || mobileStaffIds.includes(String(member.id))
    : !hiddenStaff.includes(String(member.id)));
  const visibleStaffIds = new Set(visible.map((member) => String(member.id)));
  const multipleMobileColumns = mobile && visible.length > 1;
  const columns = days?.flatMap((day) => visible.map((member) => ({ day, member }))) ?? [];
  const ranges = days?.flatMap((day) => [
    ...(!day.closed && day.hours ? [[minutes(day.hours.opens_at), minutes(day.hours.closes_at)]] : []),
    ...day.appointments.map((item) => bounds(item, day.date)),
  ]) ?? [];
  const start = fullDay ? 0 : ranges.length ? Math.floor(Math.min(...ranges.map(([from]) => from)) / 15) * 15 : 8 * 60;
  const end = fullDay ? 1440 : ranges.length ? Math.ceil(Math.max(...ranges.map(([, to]) => to)) / 15) * 15 : 18 * 60;
  const unit = (mobile ? 40 : 24) / scale;
  const rows = Array.from({ length: (end - start) / 15 }, (_, index) => start + index * 15);
  const maxBookingDate = algerianDate(60);
  const selectedDay = days?.find((day) => day.date === selected?.sourceDate);
  const filters = days && <fieldset className="agenda-filters"><legend>Collaborateurs</legend>
    <label><input type="checkbox" checked={visible.length === people.length} ref={(input) => { if (input) input.indeterminate = visible.length > 0 && visible.length < people.length; }}
      onChange={(event) => {
        if (mobile) onPreferences({ mobileStaff: event.target.checked ? "all" : [] });
        else onPreferences({ hiddenStaff: event.target.checked ? [] : people.map((member) => String(member.id)) });
      }} /> Toute l’équipe</label>
    {people.map((member) => <label key={member.id}>
      <input type="checkbox" checked={visibleStaffIds.has(String(member.id))} onChange={(event) => {
        const id = String(member.id);
        const checked = event.target.checked;
        if (mobile) {
          const ids = mobileStaffIds === "all" ? people.map((person) => String(person.id)) : mobileStaffIds;
          onPreferences({ mobileStaff: checked ? [...ids, id] : ids.filter((value) => value !== id) });
        } else onPreferences({ hiddenStaff: checked ? hiddenStaff.filter((value) => value !== id) : [...hiddenStaff, id] });
      }} /> <span><ColorMark color={member.agenda_color} />{member.name}{member.id && !Number(member.is_active) ? " (inactif)" : ""}</span>
    </label>)}
  </fieldset>;
  function navigateDate(value) {
    setSelected(null);
    setDate(value);
  }
  function changed(close, message, nextDate) {
    if (close) setSelected(null);
    if (message) setNotice(message);
    if (nextDate && nextDate !== date) setDate(nextDate);
    setRevision((value) => value + 1);
  }
  const fullDayOption = <label className="agenda-full-day"><input type="checkbox" checked={fullDay} onChange={(event) => onPreferences({ fullDay: event.target.checked })} /> Afficher de 0 h à 24 h</label>;
  const canAdd = days && displaySettings.showAddButton;
  function startBooking(newClient) {
    const bookingDate = date >= algerianDate() && date <= maxBookingDate ? date : algerianDate();
    const staffId = mobile && visible.length === 1 && Number(visible[0].is_active) ? String(visible[0].id) : "";
    setCreateSlot({ date: bookingDate, staffId, newClient });
  }
  const shortcuts = days && <div className="agenda-shortcuts" role="group" aria-label="Actions rapides">
    {canAdd && <>
      <button className={`admin-nav-link ${mobile ? "agenda-add-button" : "agenda-toolbar-add"}`} type="button" aria-label="Créer un rendez-vous"
        onClick={() => startBooking(false)}>{mobile ? "+ RDV" : "+ Rendez-vous"}</button>
      <button className="admin-nav-link" type="button" onClick={() => startBooking(true)}>Nouveau client + RDV</button>
    </>}
    <button className="admin-nav-link" type="button" onClick={() => onCheckout()}>Encaisser</button>
  </div>;
  return <div className={`pro-agenda${dragged ? " agenda-dragging" : ""}`}>
    <div className="agenda-mobile-heading">
      <button type="button" className="admin-nav-link" aria-label="Jour précédent" onClick={() => navigateDate(dayOffset(date, -1))}>‹</button>
      <div>
        <label>Date de l’agenda<input aria-label="Date de l’agenda" type="date" value={date} onChange={(event) => { if (event.target.value) navigateDate(event.target.value); }} /></label>
        {mobile && days && <button ref={teamTrigger} type="button" className="admin-nav-link agenda-team-trigger" aria-haspopup="dialog"
          aria-label="Filtrer les collaborateurs" onClick={() => teamDialog.current.showModal()}>
          {visible.length === 1 && <ColorMark color={visible[0].agenda_color} />}
          {visible.length === 1 ? visible[0].name : visible.length === people.length ? "Toute l’équipe"
            : visible.length ? `${visible.length} collaborateurs` : "Aucun collaborateur"}
        </button>}
      </div>
      <button type="button" className="admin-nav-link" aria-label="Jour suivant" onClick={() => navigateDate(dayOffset(date, 1))}>›</button>
      <button type="button" className="admin-nav-link" aria-expanded={mobileOptions} aria-controls="agenda-options" onClick={() => setMobileOptions(!mobileOptions)}>Options</button>
    </div>
    <div id="agenda-options" className={`agenda-toolbar${mobileOptions ? " agenda-options-open" : ""}`}>
      <button className="admin-nav-link" type="button" onClick={() => navigateDate(algerianDate())}>Aujourd’hui</button>
      <button className="admin-nav-link" type="button" aria-label={effectiveView === "day" ? "Jour précédent" : "Semaine précédente"} onClick={() => navigateDate(dayOffset(date, -dayCount))}>‹</button>
      <button className="admin-nav-link" type="button" aria-label={effectiveView === "day" ? "Jour suivant" : "Semaine suivante"} onClick={() => navigateDate(dayOffset(date, dayCount))}>›</button>
      {!mobile && <>
        <span className="agenda-toolbar-date">{view === "day" ? shortDay.format(utcDate(date)) : `Semaine ${weekNumber(monday)}`}</span>
        <div className="agenda-views" role="group" aria-label="Vue du planning">
          <button className="admin-nav-link agenda-view" type="button" aria-pressed={view === "day"} onClick={() => { setSelected(null); onPreferences({ view: "day" }); }}>Jour</button>
          <button className="admin-nav-link agenda-view" type="button" aria-pressed={view === "week"} onClick={() => { setSelected(null); onPreferences({ view: "week" }); }}>Semaine</button>
        </div>
      </>}
      <label><span className={mobile ? undefined : "visually-hidden"}>Échelle</span><select value={scale} onChange={(event) => onPreferences({ scale: Number(event.target.value) })}>
        <option value={15}>15 min</option><option value={30}>30 min</option><option value={60}>1 h</option><option value={120}>2 h</option>
      </select></label>
      {!mobile && <details className="agenda-desktop-options">
        <summary className="admin-nav-link">Options <span aria-hidden="true">▾</span></summary>
        <div className="agenda-options-panel">
          {fullDayOption}
          <p className="field-hint">Ouvrez un rendez-vous pour le modifier, ou faites-le glisser puis confirmez. Au clavier, utilisez les flèches haut et bas pour parcourir les créneaux libres d’une colonne, puis Entrée pour en choisir un.</p>
        </div>
      </details>}
      <div className="agenda-toolbar-clock">{!mobile && <span>Heure d’Algérie</span>} <time className="agenda-clock" aria-label="Heure actuelle en Algérie">{localClock.format(now)}</time></div>
      <button className="admin-nav-link" type="button" onClick={() => { setSelected(null); setRevision((value) => value + 1); }}>Actualiser</button>
      {!mobile && shortcuts}
    </div>
    {mobile && <div className="agenda-planning-options">{fullDayOption}</div>}
    {mobile ? <dialog ref={teamDialog} className="agenda-team-dialog" aria-labelledby="agenda-team-title"
      onClose={() => teamTrigger.current?.focus()}>
      <header>
        <h2 id="agenda-team-title">Équipe affichée</h2>
        <button type="button" className="admin-nav-link" aria-label="Fermer le filtre équipe" onClick={() => teamDialog.current.close()}>×</button>
      </header>
      {filters}
    </dialog> : filtersTarget ? createPortal(filters, filtersTarget) : filters}
    {notice && <p className="form-message form-success" role="status">{notice}</p>}
    {current?.error && <p className="form-message form-error" role="alert">{current.error}</p>}
    {!current && <p role="status">Chargement de l’agenda…</p>}
    {waiting > 0 && <button type="button" className="agenda-waitlist" onClick={() => onWaitlist(dayCount === 1 ? date : "")}>
      Liste d’attente · {waiting} {waiting === 1 ? "demande" : "demandes"} {dayCount === 1 ? "ce jour" : "cette semaine"} →
    </button>}
    {days && !columns.length && <p role="status">Cochez un collaborateur pour afficher sa colonne.</p>}
    {columns.length > 0 && <div className="agenda-scroll" tabIndex={0} aria-label="Grille des rendez-vous, défilement horizontal et vertical">
      <div className={`agenda-grid${multipleMobileColumns ? " agenda-grid-team" : ""}`} style={{ "--agenda-row": `${15 * unit}px`,
        gridTemplateColumns: multipleMobileColumns ? `44px repeat(${columns.length}, minmax(150px, 1fr))`
          : mobile ? "44px minmax(0, 1fr)" : `64px repeat(${columns.length}, minmax(${view === "day" ? 180 : 142}px, 1fr))` }}>
        <div className="agenda-corner">Heure</div>
        {columns.map(({ day, member }) => <div className="agenda-column-title" key={`${day.date}:${member.id}`}>
          {effectiveView === "week" && <button type="button" onClick={() => { navigateDate(day.date); onPreferences({ view: "day" }); }}>{shortDay.format(utcDate(day.date))}</button>}
          <ColorMark color={member.agenda_color} />{member.name}{day.closed && <small> · Fermé</small>}
          {member.id && day.staffAbsences?.find((absence) => Number(absence.staff_id) === Number(member.id)) && <small> · Absent</small>}
        </div>)}
        <div className="agenda-times">{rows.map((row) => <div key={row}>{(row - start) % scale === 0 && <span className="agenda-time-label">{timeLabel(row)}</span>}</div>)}</div>
        {columns.map(({ day, member }) => {
          const bookings = day.appointments.filter((item) => String(item.staff_id || "") === String(member.id));
          const blocked = day.appointments.filter((item) => member.id ? !item.staff_id : !hasActiveStaff && item.staff_id);
          const hours = member.id ? day.staff.find((item) => item.id === member.id) : day.hours;
          const pauseRanges = [
            ...(day.hours?.pause_starts_at && day.hours?.pause_ends_at
              ? [[minutes(day.hours.pause_starts_at.slice(0, 5)), minutes(day.hours.pause_ends_at.slice(0, 5))]] : []),
            ...(member.id && hours?.pause_starts_at && hours?.pause_ends_at
              ? [[minutes(hours.pause_starts_at.slice(0, 5)), minutes(hours.pause_ends_at.slice(0, 5))]] : []),
          ];
          const busyRanges = [...[...bookings, ...blocked].map((item) => bounds(item, day.date)), ...pauseRanges];
          const moveBusyRanges = [...bookings, ...blocked]
            .filter((item) => String(item.id) !== String(dragged?.id))
            .map((item) => bounds(item, day.date)).concat(pauseRanges);
          const moveDuration = dragged
            ? (new Date(dragged.ends_at.replace(" ", "T") + "+01:00") - new Date(dragged.starts_at.replace(" ", "T") + "+01:00")) / 60000
            : 0;
          const absent = member.id && day.staffAbsences?.some((absence) => Number(absence.staff_id) === Number(member.id));
          const qualified = !hours?.serviceIds || (dragged?.services?.length && dragged.services.every((service) => hours.serviceIds.includes(Number(service.id))));
          const open = !day.closed && !absent && day.hours && hours?.opens_at && (member.id ? Number(hours.is_active) : !hasActiveStaff);
          const opens = open ? Math.max(minutes(day.hours.opens_at), minutes(hours.opens_at)) : 0;
          const closes = open ? Math.min(minutes(day.hours.closes_at), minutes(hours.closes_at)) : 0;
          const currentPosition = currentTimePosition(now, day.date, start, end, unit);
          const columnKey = `${day.date}:${member.id}`;
          const rowInfo = rows.map((row) => {
            const targetTime = opens + Math.ceil((row - opens) / 15) * 15;
            const canDrop = open && day.date <= maxBookingDate && targetTime >= opens && targetTime + 15 <= closes
              && new Date(`${day.date}T${timeLabel(targetTime)}:00+01:00`) > now;
            const busy = busyRanges.some(([from, to]) => targetTime < to && targetTime + 15 > from);
            const pause = pauseRanges.some(([from, to]) => targetTime < to && targetTime + 15 > from);
            const movable = canDrop && dragged && qualified && moveDuration > 0 && targetTime + moveDuration <= closes
              && !moveBusyRanges.some(([from, to]) => targetTime < to && targetTime + moveDuration > from);
            return { row, targetTime, free: canDrop && !busy, movable, pause };
          });
          const freeRows = rowInfo.filter((item) => item.free);
          const focusedRow = freeRows.some((item) => item.row === focusedSlots[columnKey])
            ? focusedSlots[columnKey] : freeRows[0]?.row;
          return <div className={`agenda-day-column${absent ? " agenda-day-column-absent" : ""}`} key={`${day.date}:${member.id}`}>
            {rowInfo.map(({ row, targetTime, free, movable, pause }) => {
              const targetKey = `${day.date}:${member.id}:${row}`;
              const Slot = free ? "button" : "div";
              return <Slot key={row} type={free ? "button" : undefined}
                className={`agenda-slot ${free ? "agenda-slot-free" : "agenda-slot-unavailable"}${pause ? " agenda-slot-pause" : ""}${dropTarget === targetKey ? " agenda-drop-target" : ""}`}
                title={pause ? "Pause : aucun rendez-vous sur cette période" : undefined}
                aria-label={free ? `Créer un rendez-vous : ${member.name}, ${shortDay.format(utcDate(day.date))}, ${timeLabel(targetTime)}` : undefined}
                aria-hidden={free ? undefined : true}
                tabIndex={free ? (row === focusedRow ? 0 : -1) : undefined}
                onFocus={free ? () => setFocusedSlots((current) => ({ ...current, [columnKey]: row })) : undefined}
                onKeyDown={free ? (event) => {
                  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                  event.preventDefault();
                  const buttons = [...event.currentTarget.parentElement.querySelectorAll("button.agenda-slot-free")];
                  const index = buttons.indexOf(event.currentTarget);
                  buttons[index + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
                } : undefined}
                onClick={free ? () => setCreateSlot({ date: day.date, time: timeLabel(targetTime), staffId: String(member.id) }) : undefined}
                onDragOver={movable ? (event) => {
                  if (!event.dataTransfer.types.includes("application/x-bookili-appointment")) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setDropTarget(targetKey);
                } : undefined}
                onDragLeave={movable ? () => setDropTarget("") : undefined}
                onDrop={movable ? (event) => {
                  event.preventDefault();
                  setDropTarget("");
                  const id = event.dataTransfer.getData("application/x-bookili-appointment");
                  const source = days.find((entry) => entry.appointments.some((item) => String(item.id) === id));
                  const appointment = source?.appointments.find((item) => String(item.id) === id
                    && String(item.id) === String(dragged.id) && startsInFuture(item) && !item.cash_sale_id);
                  setDragged(null);
                  if (appointment) setSelected({ appointment, sourceDate: source.date, destination: { date: day.date, staffId: String(member.id), time: timeLabel(targetTime) } });
                } : undefined}
              />;
            })}
            {!mobile && absent && <span className="agenda-absence-label">Absence toute la journée</span>}
            {bookings.map((item) => {
              const [from, to] = bounds(item, day.date);
              const draggable = startsInFuture(item, now) && !item.cash_sale_id;
              const color = displaySettings.showColors === false ? null : item.service_color ?? member.agenda_color;
              const time = `${item.starts_at.slice(11, 16)}–${item.ends_at.slice(11, 16)}`;
              const client = `${item.first_name} ${item.last_name}`;
              const label = [
                displaySettings.showTime && time, displaySettings.showClient && client,
                displaySettings.showServices && item.service_name,
              ].filter(Boolean).join(" · ") || "Rendez-vous";
              return <button type="button" key={item.id} className={`agenda-booking${!mobile && item.cash_sale_id ? " agenda-booking-paid" : ""}${color ? " agenda-booking-colored" : ""}`}
                title={`${label}${item.cash_sale_id ? " · Encaissé" : ""}`} draggable={draggable}
                style={{ "--agenda-color": color, top: `${(from - start) * unit}px`, height: `${(to - from) * unit}px`, paddingBlock: (to - from) * unit < 17 ? 0 : undefined }}
                onDragStart={draggable ? (event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("application/x-bookili-appointment", String(item.id));
                  setDragged(item);
                } : undefined}
                onDragEnd={() => { setDropTarget(""); setDragged(null); }}
                onClick={() => setSelected({ appointment: item, sourceDate: day.date })}>
                <AgendaBlockFields settings={displaySettings} time={time} client={client} services={item.service_name} note={item.private_note} />
                {!mobile && item.cash_sale_id && <small className="agenda-paid-badge">Encaissé</small>}
                {item.status === "no_show" && <small>Non présenté</small>}
              </button>;
            })}
            {currentPosition !== null && <div className="agenda-current-time" aria-hidden="true" style={{ top: `${currentPosition}px` }} />}
          </div>;
        })}
      </div>
    </div>}
    {mobile && shortcuts}
    {createSlot && days && <AppointmentCreate key={`${createSlot.date}:${createSlot.time || "new"}:${createSlot.staffId || ""}`} agenda={days.find((day) => day.date === createSlot.date) || days[0]} csrfToken={csrfToken} clientEditor={clientEditor} initial={createSlot} onClose={closeCreate} onCreated={(message, nextDate) => {
      setCreateSlot(null);
      changed(false, message, nextDate);
    }} />}
    {selected && selectedDay && <AppointmentDetail key={selected.appointment.id} {...selected} agenda={selectedDay} csrfToken={csrfToken} clientEditor={clientEditor} onClose={closeDetail} onChanged={changed} onCheckout={onCheckout} onViewSale={onViewSale} />}
  </div>;
}
