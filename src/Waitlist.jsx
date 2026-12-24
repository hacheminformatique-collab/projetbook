import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { algerianDate, apiRequest, appointmentDate, priceLabel } from "./api-client.js";

const dateLabel = (date) => date.split("-").reverse().join("/");

export function JoinWaitlist({ csrfToken, salonId, clientId, serviceIds, date, staffId, busy, setBusy, onAdded, onAvailable }) {
  const [success, setSuccess] = useState("");
  const [error, setError] = useState(null);
  async function join() {
    setError(null);
    setBusy(true);
    try {
      const result = await apiRequest("waitlist.php", {
        csrfToken,
        body: {
          action: "join", date, serviceIds: serviceIds.map(Number),
          ...(clientId ? { clientId: Number(clientId) } : { salonId: Number(salonId) }),
          ...(staffId ? { staffId: Number(staffId) } : {}),
        },
      });
      if (onAdded) onAdded(result.message, date);
      else setSuccess(result.message);
    } catch (cause) {
      if (cause.code === "slot_available") onAvailable(cause.message);
      else setError(cause);
    } finally { setBusy(false); }
  }
  return <div className="waitlist-join">
    {success ? <p role="status" className="form-message form-success">{success}</p> : <>
      <strong>Liste d’attente du {dateLabel(date)}</strong>
      <p className="field-hint">{clientId
        ? "Avec l’accord du client, notez sa demande pour la journée. Vous le rappellerez si une place se libère. Aucun e-mail automatique."
        : "Recevez une seule alerte par e-mail si une place se libère pour cette sélection. Le salon verra votre nom et votre téléphone. Aucun créneau ne sera réservé automatiquement."}</p>
      <button type="button" className="admin-nav-link" disabled={busy} onClick={join}>
        {busy ? "Inscription…" : clientId ? "Inscrire ce client sur la liste" : "Rejoindre la liste d’attente"}
      </button>
      {error && <p role="alert" className="form-message form-error">{error.message}</p>}
    </>}
    {!clientId && (success || error?.code === "already_waiting") && <Link className="inline-link" to="/espace-client">Voir mes listes d’attente</Link>}
    {!clientId && error?.code === "already_booked" && <Link className="inline-link" to="/espace-client">Voir mes rendez-vous</Link>}
  </div>;
}

function offerLink(entry) {
  const query = new URLSearchParams({ serviceIds: entry.serviceIds.join(","), date: entry.date, time: entry.slot.time });
  if (entry.slot.staffId) query.set("staffId", entry.slot.staffId);
  return `/salons/${entry.salonId}?${query}`;
}

function RequestCard({ entry, busy, onBook, onRemove }) {
  const { client, slot } = entry;
  const clientName = client && `${client.first_name} ${client.last_name}`;
  const status = entry.paused ? "Demande en pause : liste ou sélection indisponible."
    : entry.joinedBySalon ? "Demande prise au salon · pas d’alerte e-mail."
    : entry.mailFailed ? "Échec de l’alerte par e-mail. Consultez les disponibilités ici."
    : entry.notifiedAt ? `Alerte envoyée le ${appointmentDate(entry.notifiedAt)}.`
    : "Une alerte par e-mail dès qu’un créneau est disponible.";
  return <article className="waitlist-request">
    <h3>{dateLabel(entry.date)} · {clientName || entry.salonName || "Établissement indisponible"}</h3>
    <p>{entry.serviceName || "Prestation indisponible"}{entry.staffName && ` · Avec ${entry.staffName}`}</p>
    {client && <a className="inline-link" href={`tel:${client.phone_number}`}>Appeler le client · {client.phone_number}</a>}
    {!slot && !entry.paused && <p>Pas de créneau libre pour le moment.</p>}
    {slot && <div className="waitlist-offer">
      <strong>Libre à {slot.time}{slot.staffName && ` avec ${slot.staffName}`}</strong>
      <span>{slot.duration} min · {priceLabel(slot.price)} · À confirmer</span>
      {client ? entry.canBook
        ? <button type="button" className="admin-nav-link" disabled={busy} onClick={() => onBook(entry)}>Préparer le rendez-vous</button>
        : <span>Le client peut confirmer depuis son compte.</span>
        : <Link className="admin-nav-link" to={offerLink(entry)}>Vérifier ce créneau →</Link>}
    </div>}
    <p className="field-hint">{status}</p>
    <button type="button" className="admin-nav-link" disabled={busy} onClick={() => onRemove(entry)}>
      {client ? "Retirer la demande" : "Quitter la liste"}
    </button>
  </article>;
}

export default function Waitlist({ csrfToken, initialDate = "", onBook, onReturn }) {
  const professional = !!onBook;
  const [date, setDate] = useState(initialDate);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ page });
    if (date) query.set("date", date);
    setData(null);
    setError("");
    apiRequest(`waitlist.php?${query}`, { signal: controller.signal })
      .then((result) => {
        if (!Array.isArray(result?.entries)) throw new Error("Liste d’attente indisponible. Vérifiez la mise à jour de l’API.");
        if (!controller.signal.aborted) setData(result);
      })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [date, page, revision]);

  async function save(body) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest("waitlist.php", { csrfToken, body });
      setNotice(result.message);
      if (body.action === "leave" && data.entries.length === 1 && page > 1) setPage(page - 1);
      setRevision((current) => current + 1);
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }

  function remove(entry) {
    const who = entry.client ? `${entry.client.first_name} ${entry.client.last_name}` : entry.salonName;
    if (window.confirm(`Retirer cette demande du ${dateLabel(entry.date)}${who ? ` · ${who}` : ""} ?\nAucun rendez-vous ne sera annulé.`)) {
      save({ action: "leave", entryId: entry.id });
    }
  }

  if (!professional && !data?.entries.length && !error && !revision && page === 1) return null;
  return <section className="client-card waitlist-panel" aria-labelledby="waitlist-title">
    <div className="pro-settings-header">
      <h2 id="waitlist-title">{professional ? "Demandes en cours" : "Mes listes d’attente"}</h2>
      {professional && <button type="button" className="admin-nav-link" disabled={busy} onClick={onReturn}>Retour à l’agenda</button>}
    </div>
    {professional && data && <div className="waitlist-settings">
      <p>{data.enabled
        ? "Liste active. Quand une journée est complète, les clients peuvent s’inscrire sur votre page publique. Pour une demande par téléphone, ouvrez un nouveau RDV avec un client du fichier."
        : "Liste désactivée. Les inscriptions, propositions et alertes sont suspendues. Les demandes existantes restent accessibles jusqu’à la fin du jour demandé."}</p>
      <button type="button" className="admin-nav-link" disabled={busy} onClick={() => {
        if (!data.enabled || window.confirm("Suspendre les inscriptions, les propositions et les alertes de la liste d’attente ?")) {
          save({ action: "settings", enabled: !data.enabled });
        }
      }}>{data.enabled ? "Mettre en pause" : "Activer la liste d’attente"}</button>
    </div>}
    <div className="booking-toolbar">
      {professional && <label>Jour demandé
        <input type="date" value={date} disabled={busy} min={algerianDate()} max={algerianDate(60)}
          onChange={(event) => { setDate(event.target.value); setPage(1); }} />
      </label>}
      {date && <button type="button" className="admin-nav-link" disabled={busy} onClick={() => { setDate(""); setPage(1); }}>Toutes les dates</button>}
      <button type="button" className="admin-nav-link" disabled={busy} onClick={() => {
        setNotice("");
        setRevision((current) => current + 1);
      }}>Actualiser</button>
    </div>
    {notice && <p role="status" className="form-message form-success">{notice}</p>}
    {error && <p role="alert" className="form-message form-error">{error}</p>}
    {!data && !error && <p role="status">Chargement des demandes…</p>}
    {data?.entries.length === 0 && <p>Aucune demande en attente{date ? " ce jour" : ""}.</p>}
    {!!data?.entries.length && <p className="field-hint">Horaires d’Algérie. Une proposition ne bloque pas le créneau. La réservation nécessite une confirmation.</p>}
    {data?.entries.map((entry) => <RequestCard key={entry.id} entry={entry} busy={busy} onBook={onBook} onRemove={remove} />)}
    {(page > 1 || data?.hasMore) && <nav className="pagination" aria-label="Pages de la liste d’attente">
      {page > 1 && <button type="button" className="admin-nav-link" disabled={busy} onClick={() => setPage(page - 1)}>Précédent</button>}
      {data?.hasMore && <button type="button" className="admin-nav-link" disabled={busy} onClick={() => setPage(page + 1)}>Suivant</button>}
    </nav>}
  </section>;
}
