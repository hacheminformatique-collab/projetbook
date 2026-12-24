import { useState } from "react";
import { algerianDate, appointmentDate, priceLabel, useApiData } from "./api-client.js";
import { validAppointmentServiceDetails } from "./lib/appointment-services.js";

function proposal(item) {
  const start = new Date(item.starts_at.replace(" ", "T") + "+01:00");
  const end = new Date(item.ends_at.replace(" ", "T") + "+01:00");
  const duration = (end - start) / 60000;
  const complete = validAppointmentServiceDetails(item, duration, item.services.length);
  const future = start > new Date() && item.starts_at.slice(0, 10) <= algerianDate(60);
  return {
    client: item.client, date: future ? item.starts_at.slice(0, 10) : algerianDate(),
    serviceIds: complete ? item.services.map(({ id }) => id) : [],
    slot: { time: future && complete ? item.starts_at.slice(11, 16) : "", staffId: item.staff_id },
    cancellation: { ...item, duration, future },
  };
}

export default function CancelledAppointments({ onBook, onReturn }) {
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ page: 1, q: "", by: "" });
  const [revision, setRevision] = useState(0);
  const { data, error } = useApiData(`professional-cancellations.php?${new URLSearchParams(filters)}`, revision);
  const { page, q, by } = filters;
  return <section className="client-card cancellations">
    <header className="client-directory-header">
      <div>
        <h2>Annulations des 30 derniers jours</h2>
        <p>Reprenez un rendez-vous avec l’accord du client. Le créneau sera vérifié avant confirmation.</p>
      </div>
      <button type="button" className="admin-nav-link" onClick={onReturn}>Retour au planning</button>
    </header>
    <form className="booking-toolbar" onSubmit={(event) => {
      event.preventDefault();
      setFilters({ page: 1, q: search.trim(), by });
      setRevision(revision + 1);
    }}>
      <label>Client, prestation ou collaborateur
        <input type="search" maxLength={120} value={search} onChange={(event) => setSearch(event.target.value)} />
      </label>
      <label>Annulé par
        <select value={by} onChange={(event) => setFilters({ page: 1, q: search.trim(), by: event.target.value })}>
          <option value="">Tous</option><option value="client">Le client</option><option value="salon">Le salon</option>
        </select>
      </label>
      <button className="admin-nav-link" type="submit">Rechercher</button>
      {(by || q) && <button className="admin-nav-link" type="button" onClick={() => {
        setSearch("");
        setFilters({ page: 1, q: "", by: "" });
      }}>Effacer les filtres</button>}
    </form>
    {error && <p role="alert" className="form-message form-error">{error} <button className="admin-nav-link" type="button"
      onClick={() => setRevision(revision + 1)}>Réessayer</button></p>}
    {!data && !error && <p role="status">Chargement des annulations…</p>}
    {data?.appointments.length === 0 && <p role="status">{q || by ? "Aucune annulation pour ces filtres." : "Aucune annulation sur cette période."}</p>}
    {data?.appointments.map((item) => <article className="cancellation" key={item.id}>
      <div>
        <h3>{item.first_name} {item.last_name}</h3>
        <strong>{appointmentDate(item.starts_at)}–{item.ends_at.slice(11, 16)}</strong>
        <span>{item.service_name} · {priceLabel(item.price_dzd)}</span>
        <span>{item.staff_name ? `Avec ${item.staff_name}` : "Agenda du salon"}</span>
      </div>
      <div>
        <strong>Annulé le {appointmentDate(item.cancelled_at)}</strong>
        <span>{item.cancelled_by === "client" ? "Par le client" : item.cancelled_by === "salon" ? "Par le salon" : "Auteur non renseigné"}</span>
        <span>Créé le {appointmentDate(item.created_at)} · {item.booking_source === "online" ? "En ligne" : item.booking_source === "salon" ? "En salon" : "Origine inconnue"}</span>
      </div>
      <div>
        {item.replacement_start ? <strong>Repris pour le {appointmentDate(item.replacement_start)}{item.replacement_status === "cancelled" && " (annulé à son tour)"}</strong>
          : item.client ? <>
            {item.merged && <span>Fiche principale : {item.client.first_name} {item.client.last_name}</span>}
            <a className="inline-link" href={`tel:${item.client.phone_number}`}>Appeler · {item.client.phone_number}</a>
            <button className="admin-nav-link" type="button" onClick={() => onBook(proposal(item))}>Reprendre le RDV</button>
          </> : <span>{item.archived ? "Restaurez d’abord la fiche dans Clients → Fiches supprimées." : "Compte client indisponible."}</span>}
      </div>
    </article>)}
    {(page > 1 || data?.hasMore) && <nav className="pagination" aria-label="Pages des annulations">
      {page > 1 && <button type="button" className="admin-nav-link" onClick={() => setFilters({ ...filters, page: page - 1 })}>Précédent</button>}
      {data?.hasMore && <button type="button" className="admin-nav-link" onClick={() => setFilters({ ...filters, page: page + 1 })}>Suivant</button>}
    </nav>}
  </section>;
}
